import crypto from 'crypto';
import { callGemini } from '../config/gemini.js';
import { isReadableDocumentText, normalizeExtractedText, selectRelevantContext } from './pdfService.js';

// ===================================================================
// IN-MEMORY RESPONSE CACHE (Cost & Latency Optimization)
// ===================================================================
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CACHE_MAX_ENTRIES = 200;
const aiResponseCache = new Map();

function makeCacheKey(operation, payload) {
  const hash = crypto
    .createHash('sha256')
    .update(`${operation}:${JSON.stringify(payload)}`)
    .digest('hex');
  return hash;
}

function getCached(key) {
  const entry = aiResponseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > CACHE_TTL_MS) {
    aiResponseCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  if (aiResponseCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey) aiResponseCache.delete(oldestKey);
  }
  aiResponseCache.set(key, { value, createdAt: Date.now() });
}

// ===================================================================
// TEXT & RESPONSE VALIDATION HELPERS
// ===================================================================
function normalizeForComparison(str) {
  return (str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function jaccardSimilarity(a, b) {
  const setA = new Set(normalizeForComparison(a).split(' ').filter(w => w.length > 2));
  const setB = new Set(normalizeForComparison(b).split(' ').filter(w => w.length > 2));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  return intersection / (setA.size + setB.size - intersection);
}

/**
 * Detect whether a generated answer was copied almost verbatim from the PDF text.
 */
function isCopiedFromSource(answerText, sourceText) {
  const cleanAns = normalizeForComparison(answerText);
  const cleanSrc = normalizeForComparison(sourceText);
  if (cleanAns.length < 30 || !cleanSrc) return false;

  // Direct long substring match (ignoring short phrases)
  if (cleanAns.length >= 45 && cleanSrc.includes(cleanAns)) {
    return true;
  }

  // Sliding 8-word window match ratio
  const ansWords = cleanAns.split(' ');
  if (ansWords.length >= 10) {
    let matchedWindows = 0;
    const totalWindows = ansWords.length - 7;
    for (let i = 0; i <= ansWords.length - 8; i++) {
      const phrase = ansWords.slice(i, i + 8).join(' ');
      if (cleanSrc.includes(phrase)) matchedWindows++;
    }
    if (totalWindows > 0 && matchedWindows / totalWindows >= 0.45) {
      return true;
    }
  }

  return false;
}

function assertReadableInput(text, contextLabel = 'document') {
  if (!isReadableDocumentText(text)) {
    throw new Error(`The ${contextLabel} does not contain enough readable text to analyze. Please upload a text-based PDF or study notes.`);
  }
}

// ===================================================================
// SUPERMEMO SM-2 INTERVAL ENGINE
// ===================================================================
function formatLocalYmd(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatSM2IntervalText(days, score) {
  if (score < 3) return '< 10m (today)';
  if (days === 1) return '1 day';
  if (days < 30) return `${days} days`;
  const months = Math.round(days / 30);
  return `${months} mo`;
}

export function calculateSM2({ easinessFactor = 2.5, repetitions = 0, intervalDays = 0, qualityScore }) {
  const q = Math.max(0, Math.min(5, Number(qualityScore) ?? 4));
  const currentEf = Number(easinessFactor) || 2.5;
  const n = Math.max(0, Number(repetitions) || 0);
  const prevInterval = Math.max(0, Number(intervalDays) || 0);

  let newEF = currentEf + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (newEF < 1.3) newEF = 1.3;
  newEF = parseFloat(newEF.toFixed(2));

  let newRepetitions = 0;
  let newInterval = 0;

  if (q < 3) {
    newRepetitions = 0;
    newInterval = 0;
  } else {
    const goodEF = Math.max(1.3, currentEf);
    let goodInt;
    if (n === 0) {
      goodInt = 2;
    } else if (n === 1) {
      goodInt = Math.max(prevInterval + 2, 6);
    } else {
      goodInt = Math.max(prevInterval + 1, Math.round(prevInterval * goodEF));
    }

    if (q === 3) {
      if (n === 0) {
        newInterval = 1;
      } else if (n === 1) {
        newInterval = Math.min(goodInt - 1, Math.max(prevInterval + 1, Math.round(goodInt * 0.65)));
      } else {
        const hardFactor = Math.max(1.2, Math.min(1.5, newEF * 0.6));
        newInterval = Math.min(goodInt - 1, Math.max(prevInterval + 1, Math.round(prevInterval * hardFactor)));
      }
    } else if (q >= 5) {
      if (n === 0) {
        newInterval = 4;
      } else if (n === 1) {
        newInterval = Math.max(goodInt + 2, Math.round(goodInt * 1.45));
      } else {
        newInterval = Math.max(goodInt + 1, Math.round(prevInterval * newEF * 1.3));
      }
    } else {
      newInterval = goodInt;
    }

    newInterval = Math.max(1, newInterval);
    newRepetitions = n + 1;
  }

  const nextReviewDate = new Date();
  nextReviewDate.setDate(nextReviewDate.getDate() + newInterval);

  return {
    easinessFactor: newEF,
    repetitions: newRepetitions,
    intervalDays: newInterval,
    nextReviewDate: formatLocalYmd(nextReviewDate),
    text: formatSM2IntervalText(newInterval, q),
    isReset: q < 3,
    qualityScore: q
  };
}

export function getSM2Previews({ easinessFactor = 2.5, repetitions = 0, intervalDays = 0 }) {
  return {
    1: calculateSM2({ easinessFactor, repetitions, intervalDays, qualityScore: 1 }),
    3: calculateSM2({ easinessFactor, repetitions, intervalDays, qualityScore: 3 }),
    4: calculateSM2({ easinessFactor, repetitions, intervalDays, qualityScore: 4 }),
    5: calculateSM2({ easinessFactor, repetitions, intervalDays, qualityScore: 5 })
  };
}

// ===================================================================
// 1. AI FLASHCARD GENERATION (Conceptual Synthesis + Validation)
// ===================================================================
const FLASHCARD_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      question: { type: 'STRING' },
      expected_answer: { type: 'STRING' },
      hint: { type: 'STRING' },
      question_type: { type: 'STRING' }
    },
    required: ['question', 'expected_answer', 'hint']
  }
};

function sanitizeFlashcards(rawCards, count, existingQuestions = []) {
  if (!Array.isArray(rawCards)) return [];
  const valid = [];
  const existingClean = Array.isArray(existingQuestions) ? existingQuestions.filter(Boolean) : [];

  for (const item of rawCards) {
    if (!item || typeof item !== 'object') continue;
    const question = String(item.question || '').trim();
    const expectedAnswer = String(item.expected_answer || item.expectedAnswer || item.answer || '').trim();
    const hint = String(item.hint || '').trim() || 'Think about the core concept and how it works.';
    const questionType = String(item.question_type || 'conceptual').trim();

    if (question.length < 8 || expectedAnswer.length < 12) continue;

    // Deduplicate against already stored deck questions and this batch
    const dupExisting = existingClean.some(q => jaccardSimilarity(q, question) >= 0.65);
    const isDuplicate = dupExisting || valid.some(existing => jaccardSimilarity(existing.question, question) >= 0.68);
    if (isDuplicate) continue;

    valid.push({
      question,
      expected_answer: expectedAnswer,
      hint,
      question_type: questionType
    });

    if (valid.length >= count) break;
  }

  return valid;
}

export async function generateFlashcards({ text, title = 'Study Notes', count = 6, existingQuestions = [] }) {
  assertReadableInput(text, 'uploaded document');
  const requestedCount = Math.max(1, Math.min(20, parseInt(count, 10) || 6));
  const cleanExisting = Array.isArray(existingQuestions)
    ? existingQuestions.map(q => String(q || '').trim()).filter(Boolean).slice(0, 30)
    : [];
  const contextText = selectRelevantContext(text, { maxChars: 14000 });

  const cacheKey = makeCacheKey('flashcards', { title, count: requestedCount, existingCount: cleanExisting.length, contextText });
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const systemInstruction = `You are an expert cognitive science tutor creating active-recall flashcards from a student's study material.

Your core job is PEDAGOGICAL SYNTHESIS — not text extraction:
1. Read and deeply understand the source material, identifying key concepts, mechanisms, relationships, causes/effects, and applications.
2. Write each "question" and "expected_answer" completely in your OWN clear, natural educational phrasing so a student truly learns the concept.
3. NEVER copy or lightly rearrange complete sentences verbatim from the source document into expected_answer. Rephrase, explain what it means, and clarify relationships or examples based strictly on the document.
4. Distribute questions across four cognitive styles:
   - conceptual ("What is the underlying idea behind..." / "Why does...")
   - definition ("In simple terms, what does X mean and what role does it play?")
   - understanding ("How does X affect Y?" / "What happens if...")
   - application ("In what practical situation would you apply X?")
5. Stay 100% factually faithful to the source material. Never invent external facts unsupported by the document.
6. Ensure every flashcard covers a distinct concept — zero duplicates or repetitive phrasing.
7. Keep answers concise (1 to 3 clear sentences) and include a short, helpful memory hint.`;

  const avoidBlock = cleanExisting.length > 0
    ? `\n\nIMPORTANT — Do NOT repeat or paraphrase any of these already-existing questions:\n${cleanExisting.map((q, i) => `${i + 1}. ${q}`).join('\n')}\nFocus on DIFFERENT angles, subtopics, examples, or application questions from the material.`
    : '';

  const prompt = `Document Title: ${title}
Required Flashcard Count: ${requestedCount}

Source Study Material:
"""
${contextText}
"""

Synthesize ${requestedCount} high-quality, non-duplicate active-recall flashcards covering the key concepts across this material.${avoidBlock}
Remember: demonstrate true understanding by explaining expected_answer in fresh, clear educational language grounded in the material — never copy PDF sentences directly.`;

  const rawResult = await callGemini({
    systemInstruction,
    prompt,
    responseSchema: FLASHCARD_SCHEMA,
    temperature: 0.45,
    maxOutputTokens: 4096
  });

  let cards = sanitizeFlashcards(rawResult, requestedCount, cleanExisting);

  if (cards.length === 0) {
    throw new Error('Gemini did not return valid flashcards for this document. Please try again.');
  }

  // Quality Gate: Check if too many answers appear copied verbatim from the source PDF
  const copiedIndices = [];
  cards.forEach((c, idx) => {
    if (isCopiedFromSource(c.expected_answer, contextText)) {
      copiedIndices.push(idx);
    }
  });

  if (copiedIndices.length > 0 && copiedIndices.length >= Math.ceil(cards.length / 2)) {
    const rewritePrompt = `The following flashcards have answers that mirror the source text too closely. Rewrite ONLY their "expected_answer" and improve "question" where helpful so every card clearly explains the concept in fresh, student-friendly words while staying 100% accurate to the source facts. Keep the exact same count (${cards.length}).

Flashcards to refine:
${JSON.stringify(cards)}

Source reference for factual accuracy:
"""
${contextText.slice(0, 7000)}
"""`;

    try {
      const refined = await callGemini({
        systemInstruction: 'You rewrite study flashcard answers into clear, conceptual explanations in your own words without copying source sentences verbatim.',
        prompt: rewritePrompt,
        responseSchema: FLASHCARD_SCHEMA,
        temperature: 0.5,
        maxOutputTokens: 4096
      });
      const refinedCards = sanitizeFlashcards(refined, requestedCount, cleanExisting);
      if (refinedCards.length >= Math.min(cards.length, 2)) {
        cards = refinedCards;
      }
    } catch (rewriteErr) {
      console.warn('Flashcard conceptual rewrite pass skipped:', rewriteErr.message);
    }
  }

  setCached(cacheKey, cards);
  return cards;
}

// ===================================================================
// 2. IMPORTANT TOPIC IDENTIFICATION & CONCEPT SUMMARIZATION
// ===================================================================
const TOPICS_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      topic: { type: 'STRING' },
      summary: { type: 'STRING' }
    },
    required: ['topic', 'summary']
  }
};

export async function identifyImportantTopics({ text, title = 'Study Notes' }) {
  assertReadableInput(text, 'uploaded document');
  const contextText = selectRelevantContext(text, { maxChars: 14000 });

  const cacheKey = makeCacheKey('topics', { title, contextText });
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const systemInstruction = `You are a curriculum analyst. Read the uploaded study document and identify 4 to 8 distinct, high-priority topics or core concepts taught in it. For each topic, provide a concise 1-sentence conceptual summary in your own words.`;

  const prompt = `Document Title: ${title}

Study Material:
"""
${contextText}
"""

Identify the most important distinct topics covered in this document so a student can choose any topic for a focused explanation.`;

  const rawTopics = await callGemini({
    systemInstruction,
    prompt,
    responseSchema: TOPICS_SCHEMA,
    temperature: 0.3,
    maxOutputTokens: 2048
  });

  if (!Array.isArray(rawTopics)) {
    throw new Error('Gemini returned an invalid topic list.');
  }

  const topics = [];
  for (const t of rawTopics) {
    if (!t || typeof t !== 'object') continue;
    const topic = String(t.topic || '').trim();
    const summary = String(t.summary || '').trim();
    if (topic.length < 3 || summary.length < 10) continue;
    if (topics.some(existing => normalizeForComparison(existing.topic) === normalizeForComparison(topic))) {
      continue;
    }
    topics.push({ topic, summary });
    if (topics.length >= 8) break;
  }

  if (topics.length === 0) {
    throw new Error('Could not identify key topics from this document.');
  }

  setCached(cacheKey, topics);
  return topics;
}

// ===================================================================
// 3. TOPIC & DOCUMENT EXPLANATION GENERATION
// ===================================================================
const STYLE_GUIDES = {
  eli5: 'Explain Like I am 5 (ELI5): break complex mechanisms into simple everyday analogies, plain conversational language, and intuitive cause-and-effect steps.',
  summary: 'Executive Concept Summary: synthesize the core thesis, main pillars, and conceptual relationships into crisp structured takeaways.',
  cheat: 'Exam Revision Cheat Sheet: highlight high-yield definitions (in clear own words), key distinctions, common exam traps, and memorable mental rules.',
  detailed: 'Detailed Teacher Breakdown: walk systematically through sub-concepts, mechanisms, technical terminology definitions, and practical examples.'
};

export async function generateExplanation({ text, title = 'Study Notes', language = 'en', style = 'eli5', topic = '' }) {
  assertReadableInput(text, 'uploaded document');

  const cleanTopic = (topic || '').trim();
  const isUrdu = (language === 'ur');
  const styleGuide = STYLE_GUIDES[style] || STYLE_GUIDES.eli5;
  const contextText = selectRelevantContext(text, { topic: cleanTopic, maxChars: 14000 });

  const cacheKey = makeCacheKey('explain', { title, language, style, topic: cleanTopic, contextText });
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const langDirective = isUrdu
    ? 'Roman Urdu (Urdu written strictly in the English Latin alphabet, e.g., "Cloud computing ka matlab yeh hai ke aap internet ke zariye servers aur storage use karte hain..."). STRICT RULE: Never use Arabic, Persian, or Nastaliq script. Keep all technical and scientific terms in standard English spellings.'
    : 'clear, student-friendly English';

  const topicDirective = cleanTopic
    ? `FOCUSED TOPIC: "${cleanTopic}". Adapt your entire explanation specifically to this topic using the relevant parts of the study material. Do NOT summarize unrelated parts of the document.`
    : `SCOPE: Synthesize and explain the core concepts of "${title}" cohesively.`;

  const systemInstruction = `You are a patient, insightful teacher helping a student genuinely understand their study notes.

Teaching Requirements:
1. Language: Write strictly in ${langDirective}, formatted Left-to-Right (LTR).
2. Style: ${styleGuide}
3. ${topicDirective}
4. Understand the source material deeply and explain ideas in fresh, approachable, teacher-like language — NEVER paste raw paragraphs copied from the PDF.
5. Break complicated ideas into small, logical parts with headings.
6. Clearly explain technical terminology when it appears, and include simple, concrete examples grounded in the material.
7. Maintain 100% factual accuracy to the PDF without inventing unsupported claims or repeating points needlessly.
8. Output ONLY clean semantic HTML using <h2>, <h3>, <p>, <ul>, <li>, and <strong> tags (no markdown fences, no <html>/<body> wrapper).`;

  const prompt = `Document Title: ${title}
${cleanTopic ? `Selected Topic to Explain: ${cleanTopic}` : 'Request: Full Conceptual Explanation'}
Teaching Style: ${style}

Relevant Source Material:
"""
${contextText}
"""

Write a clear, structured, student-friendly HTML explanation now.`;

  const rawAi = await callGemini({
    systemInstruction,
    prompt,
    expectJson: false,
    temperature: 0.45,
    maxOutputTokens: 4096
  });

  const cleanHtml = rawAi
    .replace(/```html/gi, '')
    .replace(/```/g, '')
    .trim();

  // Strip HTML tags to validate meaningful prose content
  const plainText = cleanHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (plainText.length < 80) {
    throw new Error('Gemini returned an incomplete explanation. Please try again.');
  }

  if (isUrdu && /[\u0600-\u06FF]/.test(plainText)) {
    throw new Error('AI returned Arabic/Urdu script instead of Roman Urdu. Please retry.');
  }

  if (isCopiedFromSource(plainText.slice(0, 350), contextText)) {
    throw new Error('AI response closely mirrored raw source text instead of synthesizing an explanation. Please retry.');
  }

  setCached(cacheKey, cleanHtml);
  return cleanHtml;
}

// ===================================================================
// 4. TOPIC-RELEVANT DOCUMENT Q&A
// ===================================================================
function wantsRomanUrdu(language, questionText) {
  if (language === 'ur') return true;
  return /\b(roman\s*urdu|urdu\s*mein|samjha(?:yein|o|en)|batayein|batao|asaan\s*alfaaz|kya\s*hai|kaise\s*hota|ka\s*matlab)\b/i.test(questionText || '');
}

function isWholeDocSummaryPrompt(questionText) {
  return /\b(main\s*points|summarize|overview|is\s*document\s*ko|poora\s*document|asam?\s*alfaaz|roman\s*urdu\s*mein\s*is\s*document)\b/i.test(questionText || '');
}

export async function answerDocumentQuestion({ question, documentText, language = 'en' }) {
  assertReadableInput(documentText, 'uploaded document');
  const cleanQuestion = (question || '').trim();
  if (!cleanQuestion) {
    throw new Error('Please enter a question about your document.');
  }

  const isUrdu = wantsRomanUrdu(language, cleanQuestion);
  const effectiveLang = isUrdu ? 'ur' : 'en';
  const contextText = isWholeDocSummaryPrompt(cleanQuestion)
    ? selectRelevantContext(documentText, { maxChars: 13000 })
    : selectRelevantContext(documentText, { query: cleanQuestion, maxChars: 12000 });

  const cacheKey = makeCacheKey('ask', { question: cleanQuestion, language: effectiveLang, contextText });
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const langDirective = isUrdu
    ? 'natural Roman Urdu written STRICTLY in English (Latin) alphabets (for example: "Is document mein bataya gaya hai ke..."). STRICT RULES: (a) NEVER use Urdu/Arabic/Persian script. (b) Do NOT write full English explanatory sentences — keep the grammar and explanation purely in natural Roman Urdu, preserving only necessary technical terms (like Class, Object, ATP, Array, Compiler) inside Roman Urdu sentences.'
    : 'clear, student-friendly English';

  const systemInstruction = `You are a knowledgeable, supportive tutor answering a student's question from their uploaded study material.
Rules:
1. Answer strictly in ${langDirective}.
2. Explain the concept clearly in your own words (with a short example if helpful) instead of quoting raw lines verbatim.
3. Base your answer strictly on the provided source material. If the material does not cover the asked topic, state that clearly and honestly instead of guessing.
4. Keep your answer well-structured, accurate, and easy for a student to understand (under 240 words).`;

  const prompt = `Relevant Study Material:
"""
${contextText}
"""

Student Question: "${cleanQuestion}"

Write a clear, helpful educational response in ${langDirective}:`;

  let answer = (await callGemini({
    systemInstruction,
    prompt,
    expectJson: false,
    temperature: 0.35,
    maxOutputTokens: 1500
  })).trim();

  // Retry once if Roman Urdu was requested but Gemini output Urdu/Arabic script
  if (isUrdu && /[\u0600-\u06FF]/.test(answer)) {
    answer = (await callGemini({
      systemInstruction: 'Convert and rewrite the explanation into pure Roman Urdu using ONLY English Latin letters (a-z). Zero Arabic or Urdu script. Keep technical terms in English.',
      prompt: `Rewrite this strictly in natural Roman Urdu (English letters only):\n\n${answer}`,
      expectJson: false,
      temperature: 0.25,
      maxOutputTokens: 1500
    })).trim();
  }

  if (answer.length < 15) {
    throw new Error('Gemini returned an empty answer. Please try again.');
  }
  if (isUrdu && /[\u0600-\u06FF]/.test(answer)) {
    throw new Error('AI response included non-Latin Urdu script. Please try again.');
  }

  setCached(cacheKey, answer);
  return answer;
}

// ===================================================================
// 5. DYNAMIC MCQ QUIZ GENERATION
// ===================================================================
const MCQ_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      question: { type: 'STRING' },
      options: {
        type: 'ARRAY',
        items: { type: 'STRING' }
      },
      correct_index: { type: 'INTEGER' },
      hint: { type: 'STRING' }
    },
    required: ['question', 'options', 'correct_index', 'hint']
  }
};

export async function generateMCQs({ text, count = 5, difficulty = 'medium' }) {
  assertReadableInput(text, 'study material');
  const requestedCount = Math.max(1, Math.min(20, parseInt(count, 10) || 5));
  const contextText = selectRelevantContext(text, { maxChars: 14000 });

  const cacheKey = makeCacheKey('quiz', { count: requestedCount, difficulty, contextText });
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const systemInstruction = `You are an expert university examiner. From the provided study material, create exactly ${requestedCount} original multiple-choice questions at "${difficulty}" difficulty.
Rules:
1. Test conceptual understanding, reasoning, definitions in context, and application — NOT fill-in-the-blank copied sentences.
2. Each question MUST have exactly 4 plausible, distinct options and 1 unambiguously correct answer (correct_index 0-3).
3. Ground every question strictly in the provided material. No duplicate questions.
4. Include a helpful 1-sentence hint.`;

  const prompt = `Study Material:
"""
${contextText}
"""

Generate ${requestedCount} diverse conceptual MCQs:`;

  const rawMcqs = await callGemini({
    systemInstruction,
    prompt,
    responseSchema: MCQ_SCHEMA,
    temperature: 0.4,
    maxOutputTokens: 4096
  });

  if (!Array.isArray(rawMcqs)) {
    throw new Error('Gemini returned invalid quiz data.');
  }

  const validMcqs = [];
  for (const item of rawMcqs) {
    if (!item || typeof item !== 'object') continue;
    const question = String(item.question || '').trim();
    const options = Array.isArray(item.options) ? item.options.map(o => String(o || '').trim()).filter(Boolean) : [];
    const correctIndex = Number.isInteger(item.correct_index) ? item.correct_index : parseInt(item.correct_index, 10);
    const hint = String(item.hint || '').trim() || 'Review the core principle in your notes.';

    if (question.length < 10 || options.length !== 4 || isNaN(correctIndex) || correctIndex < 0 || correctIndex > 3) {
      continue;
    }
    if (validMcqs.some(existing => jaccardSimilarity(existing.question, question) >= 0.72)) {
      continue;
    }

    validMcqs.push({
      question,
      options,
      correct_index: correctIndex,
      hint
    });
    if (validMcqs.length >= requestedCount) break;
  }

  if (validMcqs.length === 0) {
    throw new Error('Gemini could not generate valid MCQs from this document.');
  }

  setCached(cacheKey, validMcqs);
  return validMcqs;
}

// ===================================================================
// 6. REMEDIAL "EXPLAIN WHY" FOR MISSED MCQs
// ===================================================================
const EXPLAIN_WHY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    why_correct: { type: 'STRING' },
    why_incorrect: { type: 'STRING' },
    memory_rule: { type: 'STRING' }
  },
  required: ['why_correct', 'why_incorrect', 'memory_rule']
};

export async function explainMissedMCQ({ question, options = [], correctIndex = 0, selectedIndex = 0, contextText = '' }) {
  const correctOption = options[correctIndex] || 'Correct Option';
  const selectedOption = options[selectedIndex] || 'Selected Choice';

  const systemInstruction = `You are a supportive academic tutor diagnosing why a student missed an exam question. Explain clearly why the right option works, why the chosen option is misleading, and provide a memorable 1-sentence takeaway.`;

  const prompt = `Question: "${question}"
Options: ${JSON.stringify(options)}
Correct Answer: "${correctOption}"
Student's Choice: "${selectedOption}"
${contextText ? `Relevant Study Context:\n${selectRelevantContext(contextText, { query: question, maxChars: 4000 })}` : ''}`;

  const result = await callGemini({
    systemInstruction,
    prompt,
    responseSchema: EXPLAIN_WHY_SCHEMA,
    temperature: 0.35,
    maxOutputTokens: 1024
  });

  if (!result || !result.why_correct || !result.why_incorrect) {
    throw new Error('Gemini returned an incomplete remedial explanation.');
  }

  return {
    why_correct: String(result.why_correct).trim(),
    why_incorrect: String(result.why_incorrect).trim(),
    memory_rule: String(result.memory_rule || 'Focus on the core cause-and-effect relationship.').trim()
  };
}

// ===================================================================
// 7. ACTIVE RECALL SEMANTIC ANSWER GRADING
// ===================================================================
const GRADE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    grade: { type: 'STRING' },
    score_percentage: { type: 'INTEGER' },
    sm2_quality: { type: 'INTEGER' },
    feedback: { type: 'STRING' }
  },
  required: ['grade', 'score_percentage', 'sm2_quality', 'feedback']
};

export async function gradeActiveRecallAnswer({ question, expectedAnswer, studentAnswer }) {
  const cleanStudent = (studentAnswer || '').trim();
  if (!cleanStudent) {
    throw new Error('Student answer is empty.');
  }

  // Immediate guard for meaningless gibberish or single-character answers
  if (cleanStudent.length < 3) {
    return {
      grade: 'incorrect',
      score_percentage: 0,
      sm2_quality: 1,
      feedback: 'Your answer is too short to show understanding. Review the model answer and try recalling the full concept.'
    };
  }

  const systemInstruction = `You are a fair, strict active-recall grader. Compare the student's typed answer against the question and model answer for genuine conceptual understanding.
Rules:
1. Accept valid paraphrases, synonyms, and minor typos when the meaning is right.
2. Mark random words, off-topic guesses, or vague filler as "incorrect" with low score (0-25%) and sm2_quality 1.
3. "grade" MUST be one of: "correct", "partially_correct", or "incorrect".
4. "score_percentage" must be 0-100.
5. "sm2_quality" must be an integer: 1 (Again/Incorrect), 3 (Hard/Partial), 4 (Good/Correct), or 5 (Easy/Spot-on).
6. Give concise, constructive 1-2 sentence feedback explaining what was accurate or missing.`;

  const prompt = `Question: "${question}"
Model Answer: "${expectedAnswer}"
Student Typed Answer: "${cleanStudent}"`;

  const result = await callGemini({
    systemInstruction,
    prompt,
    responseSchema: GRADE_SCHEMA,
    temperature: 0.2,
    maxOutputTokens: 512
  });

  const allowedGrades = new Set(['correct', 'partially_correct', 'incorrect']);
  const grade = allowedGrades.has(result?.grade) ? result.grade : 'incorrect';
  const score = Math.max(0, Math.min(100, parseInt(result?.score_percentage, 10) || 0));
  const sm2Quality = Math.max(1, Math.min(5, parseInt(result?.sm2_quality, 10) || (grade === 'correct' ? 4 : grade === 'partially_correct' ? 3 : 1)));
  const feedback = String(result?.feedback || '').trim();

  if (!feedback) {
    throw new Error('Gemini returned incomplete grading feedback.');
  }

  return {
    grade,
    score_percentage: score,
    sm2_quality: sm2Quality,
    feedback
  };
}

// ===================================================================
// 8. MULTIMODAL GEMINI OCR FOR SCANNED IMAGE-ONLY PDFS
// ===================================================================
const MAX_INLINE_OCR_BYTES = 18 * 1024 * 1024; // 18MB safe inline payload limit

export async function extractTextFromScannedPdfWithGemini(fileBuffer, fileName = 'Document.pdf') {
  if (!fileBuffer || fileBuffer.length === 0) {
    throw new Error('Uploaded PDF buffer is empty.');
  }
  if (fileBuffer.length > MAX_INLINE_OCR_BYTES) {
    throw new Error('Scanned PDF exceeds the 18 MB limit for automatic OCR. Please upload a smaller PDF or compressed pages.');
  }

  const fileHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  const cacheKey = makeCacheKey('pdf_ocr', { fileHash });
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const base64Data = fileBuffer.toString('base64');
  const systemInstruction = `You are a high-accuracy document OCR transcription engine. Read every visible page, heading, paragraph, bullet, diagram label, and table in the attached PDF image/pages and transcribe ALL readable text accurately page-by-page using [Page 1], [Page 2], etc. Do NOT summarize, skip sections, or invent text that is not present in the document.`;

  const rawOcr = await callGemini({
    systemInstruction,
    parts: [
      { inlineData: { mimeType: 'application/pdf', data: base64Data } },
      { text: `Perform complete, accurate OCR transcription of "${fileName}" page by page using [Page N] markers. Output plain readable text only.` }
    ],
    expectJson: false,
    temperature: 0.1,
    maxOutputTokens: 8192,
    timeoutMs: 45000
  });

  const cleanOcr = normalizeExtractedText(rawOcr);
  if (!isReadableDocumentText(cleanOcr)) {
    throw new Error('OCR could not detect readable text inside this PDF. The pages may be blank or illegible.');
  }

  setCached(cacheKey, cleanOcr);
  return cleanOcr;
}

export default {
  calculateSM2,
  generateFlashcards,
  identifyImportantTopics,
  generateExplanation,
  answerDocumentQuestion,
  generateMCQs,
  explainMissedMCQ,
  gradeActiveRecallAnswer,
  extractTextFromScannedPdfWithGemini
};
