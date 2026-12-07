import pdf from 'pdf-parse/lib/pdf-parse.js';

/**
 * Clean extracted PDF text while preserving page markers and paragraph breaks.
 */
export function normalizeExtractedText(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Check whether extracted document text contains meaningful readable words
 * (helps detect empty or scanned image-only PDFs).
 */
export function isReadableDocumentText(text) {
  const cleaned = (text || '').trim();
  if (cleaned.length < 30) return false;
  const words = cleaned.match(/[A-Za-z0-9\u00C0-\u024F]{2,}/g) || [];
  return words.length >= 6;
}

/**
 * Extract readable text and page-structured metadata from a PDF buffer.
 */
export async function parsePdfBuffer(dataBuffer) {
  if (!dataBuffer || dataBuffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  let pageNumber = 0;

  const renderPageWithBoundary = async (pageData) => {
    pageNumber += 1;
    const textContent = await pageData.getTextContent({
      normalizeWhitespace: false,
      disableCombineTextItems: false
    });

    let lastY = null;
    let pageText = '';
    for (const item of textContent.items) {
      const str = item.str || '';
      if (!str) continue;
      const currentY = item.transform ? item.transform[5] : null;
      if (lastY !== null && currentY !== null && Math.abs(currentY - lastY) > 4) {
        pageText += '\n';
      } else if (pageText && !pageText.endsWith(' ') && !pageText.endsWith('\n') && !str.startsWith(' ')) {
        pageText += ' ';
      }
      pageText += str;
      lastY = currentY;
    }

    const trimmedPage = pageText.trim();
    return trimmedPage ? `[Page ${pageNumber}]\n${trimmedPage}` : '';
  };

  try {
    const data = await pdf(dataBuffer, { pagerender: renderPageWithBoundary });
    const cleanText = normalizeExtractedText(data.text);

    return {
      success: true,
      numPages: data.numpages || Math.max(pageNumber, 1),
      numRender: data.numrender,
      info: data.info,
      text: cleanText,
      charCount: cleanText.length,
      readable: isReadableDocumentText(cleanText)
    };
  } catch (error) {
    console.error('PDF parsing error:', error);
    throw new Error(`Failed to extract text from PDF: ${error.message}`);
  }
}

/**
 * Split large document text into overlapping chunks along page and paragraph boundaries.
 */
export function chunkDocument(text, { chunkSize = 3500, overlap = 350 } = {}) {
  const normalized = normalizeExtractedText(text);
  if (!normalized) return [];

  if (normalized.length <= chunkSize) {
    return [{ index: 0, text: normalized }];
  }

  const paragraphs = normalized.split(/\n{2,}/).filter(p => p.trim().length > 0);
  const chunks = [];
  let current = '';

  for (const para of paragraphs) {
    // Handle single huge paragraph with no double newlines
    if (para.length > chunkSize) {
      if (current.trim()) {
        chunks.push({ index: chunks.length, text: current.trim() });
        current = '';
      }
      let start = 0;
      while (start < para.length) {
        const end = Math.min(start + chunkSize, para.length);
        chunks.push({ index: chunks.length, text: para.slice(start, end).trim() });
        if (end >= para.length) break;
        start = Math.max(0, end - overlap);
      }
      continue;
    }

    if ((current.length + para.length + 2) > chunkSize && current.trim()) {
      chunks.push({ index: chunks.length, text: current.trim() });
      const tail = current.slice(-overlap);
      current = `${tail}\n\n${para}`;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }

  if (current.trim()) {
    chunks.push({ index: chunks.length, text: current.trim() });
  }

  return chunks;
}

const QUERY_STOP_WORDS = new Set([
  'what', 'which', 'that', 'with', 'from', 'have', 'this', 'their', 'they',
  'about', 'where', 'when', 'into', 'your', 'explain', 'please', 'tell',
  'does', 'how', 'why', 'the', 'and', 'for', 'are', 'was', 'were', 'can',
  'could', 'would', 'should', 'mein', 'kya', 'hai', 'hain', 'kaise', 'karo',
  'samjhayein', 'document', 'notes', 'pdf', 'topic', 'section'
]);

/**
 * Select the most relevant context window for a Gemini request so large PDFs
 * never silently drop middle/late pages or miss topic-specific sections.
 */
export function selectRelevantContext(text, { topic = '', query = '', maxChars = 14000 } = {}) {
  const normalized = normalizeExtractedText(text);
  if (!normalized) return '';
  if (normalized.length <= maxChars) return normalized;

  const chunks = chunkDocument(normalized, { chunkSize: 3200, overlap: 300 });
  if (chunks.length <= 1) return normalized.slice(0, maxChars);

  const searchTarget = `${topic || ''} ${query || ''}`.trim().toLowerCase();

  // If a specific topic or question is provided, rank chunks by semantic keyword + phrase relevance
  if (searchTarget.length >= 2) {
    const terms = (searchTarget.match(/[a-z0-9\u00C0-\u024F]{3,}/gi) || [])
      .map(t => t.toLowerCase())
      .filter(t => !QUERY_STOP_WORDS.has(t));

    const scored = chunks.map((chunk) => {
      const lower = chunk.text.toLowerCase();
      let score = 0;

      // Exact topic/phrase bonus
      if (topic && topic.trim().length >= 3 && lower.includes(topic.trim().toLowerCase())) {
        score += 12;
      }

      // Keyword frequency & uniqueness bonus
      for (const term of terms) {
        const matches = lower.split(term).length - 1;
        if (matches > 0) {
          score += 3 + Math.min(matches, 5);
        }
      }

      // Slight preference for opening overview chunk so context stays grounded
      if (chunk.index === 0) score += 1.5;

      return { ...chunk, score };
    });

    // Pick highest-scoring chunks within budget, then sort back into reading order
    const chosen = [];
    let usedChars = 0;
    const byScore = [...scored].sort((a, b) => b.score - a.score || a.index - b.index);

    for (const c of byScore) {
      if (usedChars + c.text.length + 20 <= maxChars) {
        chosen.push(c);
        usedChars += c.text.length + 20;
      }
    }

    if (chosen.length === 0) {
      return chunks[0].text.slice(0, maxChars);
    }

    chosen.sort((a, b) => a.index - b.index);
    return chosen.map(c => c.text).join('\n\n---\n\n');
  }

  // Full-document coverage (flashcards, quiz, full summary):
  // Stratified sampling evenly across beginning, middle sections, and end
  const maxChunks = Math.max(2, Math.floor(maxChars / 3200));
  if (chunks.length <= maxChunks) {
    return chunks.map(c => c.text).join('\n\n');
  }

  const pickedIndices = new Set([0, chunks.length - 1]);
  const step = (chunks.length - 1) / (maxChunks - 1);
  for (let i = 1; i < maxChunks - 1; i++) {
    pickedIndices.add(Math.round(i * step));
  }

  const ordered = [...pickedIndices].sort((a, b) => a - b);
  let combined = '';
  for (const idx of ordered) {
    const addition = (combined ? '\n\n---\n\n' : '') + chunks[idx].text;
    if (combined.length + addition.length > maxChars) break;
    combined += addition;
  }
  return combined;
}

export default {
  normalizeExtractedText,
  isReadableDocumentText,
  parsePdfBuffer,
  chunkDocument,
  selectRelevantContext
};
