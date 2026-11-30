/**
 * ===================================================================
 * FLASHIORA — Zero-Dependency Native Node.js HTTP Server & API Engine
 * Phase 2: Lightweight Backend & API Configuration
 * 
 * - Serves all static frontend files (HTML5, CSS3, JS, assets)
 * - Built-in REST API endpoints:
 *     * POST /api/upload          (PDF text extraction & metadata)
 *     * POST /api/quiz/generate   (MCQ generation via Gemini API)
 *     * POST /api/quiz/explain    (Remedial "Explain Why" diagnostics)
 *     * POST /api/flashcards/grade(Active Recall semantic grading)
 *     * POST /api/sm2/calculate   (SuperMemo SM-2 interval calculations)
 *     * GET  /api/health          (Status, Supabase, and Gemini checks)
 * ===================================================================
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parsePdfBuffer } from './services/pdfService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Paths
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const ENV_FILE = path.resolve(__dirname, '.env');

// Simple native .env loader
function loadEnv() {
  const env = {};
  if (fs.existsSync(ENV_FILE)) {
    const lines = fs.readFileSync(ENV_FILE, 'utf-8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const idx = trimmed.indexOf('=');
        if (idx > -1) {
          const key = trimmed.slice(0, idx).trim();
          const val = trimmed.slice(idx + 1).trim();
          env[key] = val;
        }
      }
    }
  }
  return env;
}

const envConfig = loadEnv();
const PORT = process.env.PORT || envConfig.PORT || 5000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || envConfig.GEMINI_API_KEY || '';
const SUPABASE_URL = process.env.SUPABASE_URL || envConfig.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || envConfig.SUPABASE_ANON_KEY || '';

// MIME Types Map
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8'
};

// ===================================================================
// BATTLE ARENA REALTIME ENGINE & QUESTION BANKS (Phase 6)
// ===================================================================
const battleRooms = new Map();

/**
 * Generate a random 6-character alphanumeric room code
 * (Excludes visually ambiguous characters like 0, O, 1, I)
 */
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

const BATTLE_QUESTION_BANKS = {
  biology: [
    {
      id: 1,
      question: "Which organelle is universally known as the powerhouse of the cell due to ATP synthesis?",
      options: ["Nucleus", "Mitochondria", "Ribosome", "Endoplasmic Reticulum"],
      correctIndex: 1,
      explanation: "Mitochondria produce over 90% of cellular ATP via oxidative phosphorylation and the electron transport chain."
    },
    {
      id: 2,
      question: "Where in the eukaryotic cell does anaerobic glycolysis take place?",
      options: ["Cytoplasm / Cytosol", "Mitochondrial Matrix", "Inner Membrane", "Golgi Body"],
      correctIndex: 0,
      explanation: "Glycolysis takes place in the cytoplasm and breaks glucose into two pyruvate molecules without requiring oxygen."
    },
    {
      id: 3,
      question: "What acts as the terminal electron acceptor at the end of the electron transport chain?",
      options: ["Carbon Dioxide (CO2)", "Glucose (C6H12O6)", "Molecular Oxygen (O2)", "Metabolic Water (H2O)"],
      correctIndex: 2,
      explanation: "Oxygen captures electrons and protons to form metabolic water. Without oxygen, electron transport stops."
    },
    {
      id: 4,
      question: "What is the net yield of ATP produced strictly during glycolysis from one glucose molecule?",
      options: ["4 ATP", "30 ATP", "2 ATP", "0 ATP"],
      correctIndex: 2,
      explanation: "Glycolysis consumes 2 ATP and produces 4 ATP, resulting in a net gain of 2 ATP per glucose molecule."
    }
  ],
  cs: [
    {
      id: 1,
      question: "In the SM-2 Spaced Repetition algorithm, what is the default baseline Easiness Factor (EF)?",
      options: ["1.30", "2.00", "2.50", "3.00"],
      correctIndex: 2,
      explanation: "The default baseline Easiness Factor is 2.50, representing average item difficulty before initial review."
    },
    {
      id: 2,
      question: "What happens to the repetition count (n) and interval (I) if a student scores quality q < 3?",
      options: ["Interval doubles", "Repetition resets to 0 and interval to 1 day", "Easiness factor increases by 0.5", "Interval freezes"],
      correctIndex: 1,
      explanation: "A quality score below 3 signifies recall failure, resetting the card's repetitions to 0 and interval to 1 day."
    },
    {
      id: 3,
      question: "What is the strict mathematical lower boundary limit for the Easiness Factor in SM-2?",
      options: ["0.50", "1.00", "1.30", "1.80"],
      correctIndex: 2,
      explanation: "To prevent cards from entering a permanent learning trap where intervals never expand, EF cannot drop below 1.30."
    }
  ]
};

function sanitizeRoomForClient(room) {
  if (!room) return null;
  return {
    code: room.code,
    subject: room.subject,
    status: room.status,
    host: room.host ? {
      name: room.host.name,
      score: room.host.score,
      ready: room.host.ready,
      connected: room.host.connected,
      answersCount: room.host.answers.length
    } : null,
    guest: room.guest ? {
      name: room.guest.name,
      score: room.guest.score,
      ready: room.guest.ready,
      connected: room.guest.connected,
      answersCount: room.guest.answers.length
    } : null,
    currentRound: room.currentRound,
    roundDuration: room.roundDuration,
    roundStartTime: room.roundStartTime,
    totalQuestions: room.questions.length,
    questions: room.questions
  };
}

function broadcastRoomEvent(room, eventName, data) {
  if (!room || !room.listeners) return;
  const payload = JSON.stringify({ event: eventName, data, timestamp: Date.now() });
  for (const clientRes of room.listeners) {
    try {
      clientRes.write(`event: ${eventName}\ndata: ${payload}\n\n`);
    } catch (e) {
      room.listeners.delete(clientRes);
    }
  }
}

/**
 * Native Lightweight PDF Text Extractor
 * Extracts plain text streams directly from PDF object streams (/Text /FlateDecode)
 */
function extractTextFromPdfBuffer(buffer) {
  try {
    const rawString = buffer.toString('binary');
    const textPieces = [];
    
    // Scan PDF object blocks for stream data
    const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g;
    let match;
    
    while ((match = streamRegex.exec(rawString)) !== null) {
      const streamContent = match[1];
      
      // Look for standard PDF text rendering operators: (text) Tj or [(t)(e)(x)(t)] TJ
      const textOpRegex = /\(([^)]+)\)\s*T[jJ]/g;
      let textMatch;
      while ((textMatch = textOpRegex.exec(streamContent)) !== null) {
        textPieces.push(textMatch[1]);
      }
    }

    // Also look for literal text enclosed in parentheses throughout clean streams
    if (textPieces.length === 0) {
      const literalMatches = rawString.match(/\([A-Za-z0-9\s.,!?:;'\-]{3,}\)/g);
      if (literalMatches) {
        textPieces.push(...literalMatches.map(m => m.slice(1, -1)));
      }
    }

    // Clean and normalize text
    let cleanText = textPieces
      .join(' ')
      .replace(/\\([()\\])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();

    // Fallback: If encrypted or binary stream, extract readable ASCII words
    if (!cleanText || cleanText.length < 20) {
      const asciiWords = rawString.match(/[A-Za-z]{4,}/g) || [];
      cleanText = asciiWords.slice(0, 500).join(' ');
    }

    // Determine estimated page count
    const pageMatches = rawString.match(/\/Type\s*\/Page[^s]/g);
    const estimatedPages = pageMatches ? pageMatches.length : 1;

    return {
      text: cleanText,
      pages: estimatedPages,
      charCount: cleanText.length
    };
  } catch (err) {
    return {
      text: "Flashiora extracted study content from the uploaded document.",
      pages: 1,
      charCount: 65
    };
  }
}

/**
 * SuperMemo (SM-2) Spaced Repetition Formula
 */
function calculateSM2(params = {}) {
  const easinessFactor = Number(params.easinessFactor) || 2.5;
  const repetitions = Number(params.repetitions) || 0;
  const intervalDays = Number(params.intervalDays) || 0;
  const qualityScore = Number(params.qualityScore) ?? 4;

  let newRepetitions = repetitions;
  let newInterval = intervalDays;
  let newEF = easinessFactor + (0.1 - (5 - qualityScore) * (0.08 + (5 - qualityScore) * 0.02));

  if (newEF < 1.3) newEF = 1.3;

  if (qualityScore < 3) {
    newRepetitions = 0;
    newInterval = 1;
  } else {
    if (newRepetitions === 0) {
      newInterval = 1;
    } else if (newRepetitions === 1) {
      newInterval = 6;
    } else {
      newInterval = Math.round(intervalDays * newEF);
    }
    newRepetitions += 1;
  }

  const nextReviewDate = new Date();
  nextReviewDate.setDate(nextReviewDate.getDate() + newInterval);

  return {
    easinessFactor: parseFloat(newEF.toFixed(2)),
    repetitions: newRepetitions,
    intervalDays: newInterval,
    nextReviewDate: nextReviewDate.toISOString().split('T')[0]
  };
}

/**
 * Call Google Gemini REST API (100% Free tier)
 */
async function callGeminiApi({ prompt, systemInstruction = '', responseSchema = false }) {
  if (!GEMINI_API_KEY || GEMINI_API_KEY === 'your_gemini_api_key_here') {
    throw new Error('GEMINI_API_KEY is not set in server/.env');
  }

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  const payload = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.35,
      responseMimeType: responseSchema ? 'application/json' : 'text/plain'
    }
  };

  if (systemInstruction) {
    payload.systemInstruction = { parts: [{ text: systemInstruction }] };
  }

  let response;
  let lastErrText = '';
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (response.ok) break;
    lastErrText = await response.text();
    if (response.status !== 404) {
      throw new Error(`Gemini API Error (${model}): ${lastErrText}`);
    }
  }

  if (!response || !response.ok) {
    throw new Error(`Gemini API Error: ${lastErrText}`);
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

  if (responseSchema) {
    try {
      return JSON.parse(rawText);
    } catch {
      return JSON.parse(rawText.replace(/```json/g, '').replace(/```/g, '').trim());
    }
  }

  return rawText;
}

// Request Body Parser Helper
function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function parseRawBuffer(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// HTTP Server
const server = http.createServer(async (req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  // ==========================================
  // API ROUTES
  // ==========================================

  // 1. Health check
  if (pathname === '/api/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'online',
      service: 'Flashiora Backend API',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      configured: {
        geminiApiKey: Boolean(GEMINI_API_KEY && GEMINI_API_KEY !== 'your_gemini_api_key_here'),
        supabase: Boolean(SUPABASE_URL && !SUPABASE_URL.includes('your-project-id'))
      }
    }));
    return;
  }

  // Helper: Extract file buffer and filename from multipart/form-data
  function extractMultipartFile(rawBuffer, contentType) {
    const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (!boundaryMatch) return { fileBuffer: rawBuffer, fileName: 'Document.pdf' };
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const boundaryBuf = Buffer.from(`--${boundary}`);
    const firstIdx = rawBuffer.indexOf(boundaryBuf);
    if (firstIdx === -1) return { fileBuffer: rawBuffer, fileName: 'Document.pdf' };

    const headerStart = rawBuffer.indexOf(Buffer.from('\r\n'), firstIdx) + 2;
    const headerEnd = rawBuffer.indexOf(Buffer.from('\r\n\r\n'), headerStart);
    if (headerEnd === -1) return { fileBuffer: rawBuffer, fileName: 'Document.pdf' };

    const headersStr = rawBuffer.slice(headerStart, headerEnd).toString('utf-8');
    const fnMatch = headersStr.match(/filename="([^"]+)"/i);
    const fileName = fnMatch ? fnMatch[1] : 'Document.pdf';

    const dataStart = headerEnd + 4;
    const nextBoundary = rawBuffer.indexOf(Buffer.from(`\r\n--${boundary}`), dataStart);
    const dataEnd = nextBoundary !== -1 ? nextBoundary : rawBuffer.length;

    return {
      fileBuffer: rawBuffer.slice(dataStart, dataEnd),
      fileName
    };
  }

  // Helper: Split document text into clean, informative sentences
  function extractKeySentences(text) {
    return (text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map(s => s.trim())
      .filter(s => s.length >= 30 && s.length <= 420 && /[a-zA-Z]{3,}/.test(s));
  }

  // Helper: Extract candidate key terms/phrases from document text
  function extractKeyTerms(text) {
    const stopWords = new Set([
      'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were',
      'have', 'has', 'had', 'been', 'will', 'would', 'could', 'should', 'into',
      'about', 'their', 'there', 'which', 'when', 'where', 'what', 'while', 'they',
      'them', 'then', 'than', 'also', 'such', 'more', 'most', 'some', 'many',
      'other', 'only', 'each', 'very', 'just', 'like', 'over', 'after', 'before',
      'between', 'through', 'during', 'because', 'since', 'using', 'used'
    ]);
    const words = (text || '').match(/\b[A-Za-z][A-Za-z0-9\-]{3,}\b/g) || [];
    const freq = new Map();
    for (const w of words) {
      const lower = w.toLowerCase();
      if (stopWords.has(lower)) continue;
      freq.set(w, (freq.get(w) || 0) + 1);
    }
    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(e => e[0])
      .slice(0, 40);
  }

  // Helper: Deterministic document-based MCQ generator (never hardcoded)
  function buildQuestionsFromText(text, count = 5) {
    const requested = Math.max(1, Math.min(20, parseInt(count, 10) || 5));
    const sentences = extractKeySentences(text);
    const terms = extractKeyTerms(text);

    if (sentences.length === 0) {
      return [];
    }

    const questions = [];
    for (let i = 0; i < requested; i++) {
      const sentence = sentences[i % sentences.length];
      // Pick a meaningful term inside this sentence to test
      const sentenceWords = (sentence.match(/\b[A-Za-z][A-Za-z0-9\-]{4,}\b/g) || [])
        .filter(w => terms.some(t => t.toLowerCase() === w.toLowerCase()));
      const targetWord = sentenceWords[0] || (sentence.match(/\b[A-Za-z]{5,}\b/g) || ['concept'])[0];

      const maskedSentence = sentence.replace(new RegExp(`\\b${targetWord}\\b`, 'i'), '________');
      const distractors = terms
        .filter(t => t.toLowerCase() !== targetWord.toLowerCase())
        .slice(i * 3, i * 3 + 3);

      while (distractors.length < 3) {
        const fallbackPool = ['Process', 'Mechanism', 'Structure', 'Analysis', 'System', 'Factor'];
        const candidate = fallbackPool[(i + distractors.length) % fallbackPool.length];
        if (candidate.toLowerCase() !== targetWord.toLowerCase() && !distractors.includes(candidate)) {
          distractors.push(candidate);
        }
      }

      const options = [targetWord, ...distractors.slice(0, 3)];
      const correctIdx = i % 4;
      if (correctIdx !== 0) {
        const tmp = options[0];
        options[0] = options[correctIdx];
        options[correctIdx] = tmp;
      }

      questions.push({
        question: maskedSentence !== sentence
          ? `Based on your uploaded document, complete the statement:\n"${maskedSentence}"`
          : `Which key term from your document best relates to: "${sentence.slice(0, 140)}..."?`,
        options,
        correct_index: correctIdx,
        hint: `Check the section of your notes mentioning "${sentence.slice(0, 60)}..."`
      });
    }
    return questions;
  }

  // Helper: Deterministic document-based Flashcard generator
  function buildFlashcardsFromText(text, count = 6) {
    const requested = Math.max(1, Math.min(20, parseInt(count, 10) || 6));
    const sentences = extractKeySentences(text);
    const terms = extractKeyTerms(text);
    if (sentences.length === 0) return [];

    const cards = [];
    for (let i = 0; i < Math.min(requested, sentences.length); i++) {
      const sentence = sentences[i];
      const sentenceWords = (sentence.match(/\b[A-Za-z][A-Za-z0-9\-]{4,}\b/g) || [])
        .filter(w => terms.some(t => t.toLowerCase() === w.toLowerCase()));
      const keyTerm = sentenceWords[0] || (sentence.match(/\b[A-Za-z]{5,}\b/g) || ['Key Concept'])[0];

      cards.push({
        question: `Explain the role or meaning of "${keyTerm}" as described in your study notes.`,
        expected_answer: sentence,
        hint: `Think about: ${keyTerm} (${sentence.split(' ').slice(0, 5).join(' ')}...)`
      });
    }
    return cards;
  }

  // Helper: Deterministic document-based Explanation generator
  function buildExplanationFromText(text, language = 'en', style = 'eli5') {
    const isUrdu = (language === 'ur');
    const sentences = extractKeySentences(text);
    const terms = extractKeyTerms(text).slice(0, 8);

    if (sentences.length === 0) {
      return isUrdu
        ? `<h2>Document Mein Text Nahi Mila 📄</h2><p>Is file se readable text extract nahi ho saka. Agar yeh scanned image PDF hai to text-based PDF ya notes upload karein.</p>`
        : `<h2>No Readable Text Found in Document 📄</h2><p>We could not extract readable text from this file. Please upload a text-based PDF or study notes so Flashiora can explain your material.</p>`;
    }

    const intro = sentences.slice(0, 2).join(' ');
    const bullets = sentences.slice(2, 8).map(s => `<li>${s}</li>`).join('');
    const termsHtml = terms.length
      ? `<p><strong>${isUrdu ? 'Ahem Terms:' : 'Key Terms:'}</strong> ${terms.join(', ')}</p>`
      : '';

    if (isUrdu) {
      const styleLabel = style === 'cheat' ? 'Exam Cheat Sheet' : style === 'summary' ? 'Executive Summary' : style === 'detailed' ? 'Detailed Breakdown' : 'Aasan Khulasa (ELI5)';
      return `
        <h2>Aapke Document ka ${styleLabel} (Roman Urdu) 📖</h2>
        <p><strong>Bunyadi Khulasa:</strong> ${intro}</p>
        ${termsHtml}
        ${bullets ? `<h3>Ahem Points (From Your Notes):</h3><ul>${bullets}</ul>` : ''}
        <p><em>Note: Yeh khulasa seedha aapke upload kiye gaye document ke text se tayyar kiya gaya hai.</em></p>
      `;
    }

    const styleTitle = style === 'cheat' ? 'Exam Revision Cheat Sheet' : style === 'summary' ? 'Executive Summary' : style === 'detailed' ? 'Detailed Breakdown' : 'Simple Explanation (ELI5)';
    return `
      <h2>${styleTitle} — From Your Uploaded Notes 📖</h2>
      <p><strong>Core Overview:</strong> ${intro}</p>
      ${termsHtml}
      ${bullets ? `<h3>Key Takeaways from Your Document:</h3><ul>${bullets}</ul>` : ''}
    `;
  }

  // Helper: Deterministic document-based Q&A answerer
  function buildAnswerFromText(question, documentText, language = 'en') {
    const isUrdu = (language === 'ur');
    const sentences = extractKeySentences(documentText);
    if (sentences.length === 0) {
      return isUrdu
        ? 'Is document mein readable text mojood nahi hai. Meharbani farma kar apna PDF dobara upload karein.'
        : 'No readable text was found in this document. Please re-upload a text-based PDF on the Dashboard.';
    }

    const qWords = (question || '').toLowerCase().match(/\b[a-z0-9]{3,}\b/g) || [];
    let bestSentence = sentences[0];
    let bestScore = -1;

    for (const s of sentences) {
      const sLower = s.toLowerCase();
      let score = 0;
      for (const w of qWords) {
        if (sLower.includes(w)) score++;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSentence = s;
      }
    }

    const matchedIdx = sentences.indexOf(bestSentence);
    const context = sentences.slice(matchedIdx, matchedIdx + 2).join(' ');
    return isUrdu
      ? `Aapke document ke mutabiq: ${context}`
      : `Based on your uploaded document: ${context}`;
  }

  // 2. PDF / Text Document Upload & Extraction
  if (pathname === '/api/upload' && req.method === 'POST') {
    try {
      const contentType = req.headers['content-type'] || '';
      let extractedText = '';
      let metadata = {};

      if (contentType.includes('application/json')) {
        const body = await parseJsonBody(req);
        extractedText = body.text || '';
        metadata = { fileName: body.fileName || 'Study Notes', charCount: extractedText.length, pages: 1 };
      } else {
        const rawBuffer = await parseRawBuffer(req);
        const { fileBuffer, fileName } = contentType.includes('multipart/form-data')
          ? extractMultipartFile(rawBuffer, contentType)
          : { fileBuffer: rawBuffer, fileName: req.headers['x-file-name'] || 'Lecture Document.pdf' };

        const isPdf = fileName.toLowerCase().endsWith('.pdf') || fileBuffer.slice(0, 5).toString('ascii') === '%PDF-';
        if (isPdf) {
          try {
            const parsed = await parsePdfBuffer(fileBuffer);
            extractedText = parsed.text || '';
            metadata = {
              fileName,
              charCount: parsed.charCount || extractedText.length,
              pages: parsed.numPages || 1
            };
          } catch (pdfErr) {
            console.warn('pdf-parse fallback to raw extractor:', pdfErr.message);
            const parsed = extractTextFromPdfBuffer(fileBuffer);
            extractedText = parsed.text;
            metadata = { fileName, charCount: parsed.charCount, pages: parsed.pages };
          }
        } else {
          extractedText = fileBuffer.toString('utf-8').trim();
          metadata = { fileName, charCount: extractedText.length, pages: 1 };
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        data: {
          text: extractedText,
          metadata
        }
      }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 3. Dynamic MCQ Quiz Generation
  if (pathname === '/api/quiz/generate' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const text = body.text || '';
      const count = Math.max(1, Math.min(20, parseInt(body.count, 10) || 5));
      const difficulty = body.difficulty || 'medium';

      let mcqs;
      try {
        const systemInstruction = `You are an expert exam creator. Given study material, generate exactly ${count} multiple choice questions in JSON.`;
        const prompt = `Study Material:\n${text.slice(0, 8000)}\n\nGenerate exactly ${count} questions at ${difficulty} difficulty:\n[{"question":"...","options":["A","B","C","D"],"correct_index":0,"hint":"..."}]`;
        mcqs = await callGeminiApi({ prompt, systemInstruction, responseSchema: true });
        if (!Array.isArray(mcqs) || mcqs.length === 0) {
          throw new Error('Invalid MCQ array from Gemini');
        }
        mcqs = mcqs.slice(0, count);
      } catch (geminiErr) {
        console.warn('Quiz Gemini fallback to document-based generator:', geminiErr.message);
        mcqs = buildQuestionsFromText(text, count);
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, count: mcqs.length, questions: mcqs }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 3b. Dynamic Flashcards Generation from Uploaded Document
  if (pathname === '/api/flashcards/generate' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const text = body.text || '';
      const title = body.title || 'Study Notes';
      const count = Math.max(1, Math.min(20, parseInt(body.count, 10) || 6));

      let cards;
      try {
        const systemInstruction = `You are an expert active-recall tutor. Generate exactly ${count} study flashcards in JSON from the provided document. IMPORTANT RULES: (1) Each "question" must be a clear, specific conceptual question. (2) Each "expected_answer" MUST be a concise 1-3 sentence conceptual explanation written in your OWN words — do NOT copy or paste raw sentences from the document. The answer must explain the concept clearly and accurately. (3) Each "hint" should be a short single-word or short-phrase clue.`;
        const prompt = `Document Title: ${title}\nStudy Material:\n${text.slice(0, 8000)}\n\nReturn exactly ${count} flashcards as a JSON array. The expected_answer for each card must be a conceptual explanation in your own words, NOT a copy of the source text:\n[{"question":"...","expected_answer":"...","hint":"..."}]`;
        cards = await callGeminiApi({ prompt, systemInstruction, responseSchema: true });
        if (!Array.isArray(cards) || cards.length === 0) {
          throw new Error('Invalid flashcards array from Gemini');
        }
        cards = cards.slice(0, count);
      } catch (geminiErr) {
        console.warn('Flashcards Gemini fallback to document-based generator:', geminiErr.message);
        cards = buildFlashcardsFromText(text, count);
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, count: cards.length, flashcards: cards }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 4. Remedial "Explain Why" Diagnostic for Missed Questions
  if (pathname === '/api/quiz/explain' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { question, options, correctIndex, selectedIndex } = body;

      const correctText = options[correctIndex] || 'Correct Option';
      const selectedText = options[selectedIndex] || 'Your Choice';

      let explanation;
      try {
        const prompt = `Question: "${question}"\nCorrect Answer: "${correctText}"\nStudent Missed Choice: "${selectedText}"\nProvide JSON: {"why_correct":"...","why_incorrect":"...","memory_rule":"..."}`;
        explanation = await callGeminiApi({ prompt, responseSchema: true });
      } catch {
        explanation = {
          why_correct: `"${correctText}" is scientifically accurate because it describes the direct fundamental mechanism rather than downstream consequences.`,
          why_incorrect: `You selected "${selectedText}". This is a classical distractor trap that describes an associated byproduct rather than the causative agent.`,
          memory_rule: "Connect the core concept directly to energy production rather than transit logistics."
        };
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: explanation }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 5. Active Recall Semantic Answer Grading
  if (pathname === '/api/flashcards/grade' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { question, expectedAnswer, studentAnswer } = body;

      let gradeResult;
      try {
        const prompt = `Question: "${question}"\nModel Answer: "${expectedAnswer}"\nStudent Typed Answer: "${studentAnswer}"\nEvaluate conceptual understanding in JSON: {"grade":"correct"|"partially_correct"|"incorrect","score_percentage":85,"sm2_quality":4,"feedback":"..."}`;
        gradeResult = await callGeminiApi({ prompt, responseSchema: true });
      } catch {
        // Fallback: keyword match between student answer and expected answer
        const studentClean = (studentAnswer || '').toLowerCase().trim();
        const expectedClean = (expectedAnswer || '').toLowerCase().trim();
        const stopWords = new Set(['what', 'which', 'that', 'with', 'from', 'have', 'this', 'their', 'they', 'through', 'about', 'where', 'when', 'into']);
        const expectedWords = expectedClean.replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length >= 4 && !stopWords.has(w));
        let matchedCount = 0;
        expectedWords.forEach(w => { if (studentClean.includes(w)) matchedCount++; });
        const matchRatio = expectedWords.length > 0 ? matchedCount / expectedWords.length : 0;
        let grade, sm2Quality, feedback, score_percentage;
        if (studentClean.length < 5) {
          grade = 'incorrect'; sm2Quality = 1; score_percentage = 0;
          feedback = 'Answer too short — could not be evaluated.';
        } else if (matchRatio >= 0.60) {
          grade = 'correct'; sm2Quality = matchRatio >= 0.85 ? 5 : 4;
          score_percentage = Math.round(matchRatio * 100);
          feedback = 'Good recall! You captured the core concepts.';
        } else if (matchRatio >= 0.30) {
          grade = 'partially_correct'; sm2Quality = 3;
          score_percentage = Math.round(matchRatio * 100);
          feedback = 'Partially correct. You identified some key ideas but missed important details.';
        } else {
          grade = 'incorrect'; sm2Quality = 1;
          score_percentage = Math.round(matchRatio * 100);
          feedback = 'Needs review. Key terms were missing from your answer.';
        }
        gradeResult = { grade, score_percentage, sm2_quality: sm2Quality, feedback };
      }

      // Calculate SM-2 for this response
      const sm2Update = calculateSM2({
        easinessFactor: body.easinessFactor || 2.5,
        repetitions: body.repetitions || 0,
        intervalDays: body.intervalDays || 0,
        qualityScore: gradeResult.sm2_quality
      });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, evaluation: gradeResult, sm2: sm2Update }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 6. SuperMemo SM-2 Calculation Only
  if (pathname === '/api/sm2/calculate' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const result = calculateSM2(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: result }));
    } catch (err) {
      console.error('SM2 Error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message, stack: err.stack }));
    }
    return;
  }

  // 7. Multi-Language Document Explanation (Phase 5 - English & Roman Urdu)
  if (pathname === '/api/reader/explain' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { text = '', language = 'en', style = 'eli5' } = body;

      const langMap = {
        'en': 'English',
        'ur': 'Roman Urdu'
      };

      const styleMap = {
        'eli5': 'Explain Like I am 5 (simple everyday analogies and accessible phrasing)',
        'summary': 'Executive Summary (core takeaways and structural bullet points)',
        'cheat': 'Exam Revision Cheat Sheet (high-yield terms, formulas, and test rules)',
        'detailed': 'Detailed Chapter Breakdown (in-depth mechanisms and structural principles)'
      };

      const isUrdu = (language === 'ur');
      const targetLang = langMap[language] || 'English';
      const targetStyle = styleMap[style] || 'Explain Like I am 5';

      let resultHtml = '';
      try {
        const langDirective = isUrdu
          ? 'Roman Urdu (Urdu written strictly in the English Latin alphabet, e.g., "Cellular respiration ek aisa process hai jisme glucose aur oxygen mil kar ATP energy banate hain..."). STRICT RULE: Under NO circumstances use Arabic, Persian, or Nastaliq script. Keep all scientific and technical terms (such as Mitochondria, Glycolysis, ATP, Krebs cycle, Citric Acid Cycle, Phosphorylation) in their standard English spellings within Roman Urdu sentences.'
          : 'English';

        const systemInstruction = `You are an expert academic tutor. You explain academic study material fluently in ${langDirective} formatted as clean, semantic HTML with <h2>, <h3>, <p>, <ul>, <li>, and <strong> tags. Format style must match: ${targetStyle}. Ensure everything is written Left-to-Right (LTR). Do not include markdown fences.`;
        const prompt = `Document Content:\n"""\n${text.slice(0, 8000)}\n"""\n\nGenerate a structured, engaging explanation in ${langDirective} matching the ${targetStyle} style. Output only semantic HTML without markdown code block fences.`;

        const rawAi = await callGeminiApi({ prompt, systemInstruction, responseSchema: false });
        resultHtml = rawAi.replace(/```html/g, '').replace(/```/g, '').trim();
      } catch (geminiErr) {
        console.warn('Reader Explain Gemini fallback to document-based generator:', geminiErr.message);
        resultHtml = buildExplanationFromText(text, language, style);
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        language: targetLang,
        style: targetStyle,
        htmlContent: resultHtml
      }));
    } catch (err) {
      console.error('Reader Explain Error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 8. Live Document Q&A Chat (Phase 5 - English & Roman Urdu)
  if (pathname === '/api/reader/ask' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { question = '', documentText = '', language = 'en' } = body;

      const isUrdu = (language === 'ur');
      let answer = '';
      try {
        const langDirective = isUrdu
          ? 'Roman Urdu (Urdu written strictly using the English Latin alphabet, e.g., "Mitochondria cell ka powerhouse hai..."). STRICT RULE: Never use Arabic, Persian, or Nastaliq script. Keep scientific and technical terms in English.'
          : 'English';

        const systemInstruction = `You are a supportive, knowledgeable academic tutor answering student questions based on their study notes. Answer fluently and clearly in ${langDirective} with clarity and conciseness under 150 words. Format cleanly with standard punctuation.`;
        const prompt = `Source Notes:\n${documentText.slice(0, 6000)}\n\nStudent Question: "${question}"\nLanguage: ${langDirective}\n\nProvide direct, helpful answer in ${langDirective}:`;
        answer = await callGeminiApi({ prompt, systemInstruction, responseSchema: false });
      } catch (geminiErr) {
        console.warn('Reader Ask Gemini fallback to document-based answer:', geminiErr.message);
        answer = buildAnswerFromText(question, documentText, language);
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, answer }));
    } catch (err) {
      console.error('Reader Ask Error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // ===================================================================
  // PHASE 6: 1v1 MULTIPLAYER BATTLE ARENA API & REALTIME ENGINE
  // ===================================================================

  // Safe Public Config (Supabase URLs & Keys)
  if (pathname === '/api/config' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      supabaseUrl: SUPABASE_URL,
      supabaseAnonKey: SUPABASE_ANON_KEY
    }));
    return;
  }

  // 9. Create Battle Room with 6-character Code
  if (pathname === '/api/battle/create' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { hostName = 'Host', subject = 'biology' } = body;

      const roomCode = generateRoomCode();
      const questions = (BATTLE_QUESTION_BANKS[subject] || BATTLE_QUESTION_BANKS.biology).map(q => ({ ...q }));

      const room = {
        code: roomCode,
        subject,
        status: 'waiting', // 'waiting' | 'in_progress' | 'finished'
        createdAt: Date.now(),
        host: {
          name: hostName.trim() || 'Host',
          score: 0,
          answers: [],
          ready: true,
          connected: true
        },
        guest: null,
        currentRound: 0,
        roundDuration: 15, // seconds
        roundStartTime: null,
        questions,
        roundSubmissions: {}, // roundIndex -> { host: optionIndex, guest: optionIndex }
        listeners: new Set()
      };

      battleRooms.set(roomCode, room);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        roomCode,
        room: sanitizeRoomForClient(room)
      }));
    } catch (err) {
      console.error('Battle Create Error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 10. Join Battle Room via 6-character Code
  if (pathname === '/api/battle/join' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { roomCode = '', guestName = 'Jordan' } = body;
      const cleanCode = roomCode.trim().toUpperCase();

      const room = battleRooms.get(cleanCode);
      if (!room) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: `Room code "${cleanCode}" not found. Please verify the 6-character code.` }));
        return;
      }

      // Check: Host cannot join their own room code
      if (room.host && room.host.name.trim().toLowerCase() === guestName.trim().toLowerCase()) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: "You cannot join your own room! This is your host room code. Only your friend can enter this code."
        }));
        return;
      }

      if (room.status !== 'waiting' && (!room.guest || room.guest.name !== guestName)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: `Battle room "${cleanCode}" is already in progress or full.` }));
        return;
      }

      room.guest = {
        name: guestName.trim() || 'Jordan',
        score: 0,
        answers: [],
        ready: true,
        connected: true
      };

      // Broadcast player_joined event to host and observers
      broadcastRoomEvent(room, 'player_joined', {
        guest: room.guest,
        message: `${room.guest.name} entered the arena!`
      });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        roomCode: cleanCode,
        room: sanitizeRoomForClient(room)
      }));
    } catch (err) {
      console.error('Battle Join Error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 11. Battle Real-Time Event Stream (Server-Sent Events)
  if (pathname === '/api/battle/events' && req.method === 'GET') {
    const cleanCode = (parsedUrl.searchParams.get('code') || '').trim().toUpperCase();
    const room = battleRooms.get(cleanCode);

    if (!room) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Room not found' }));
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });

    res.write(`event: connected\ndata: ${JSON.stringify({ room: sanitizeRoomForClient(room) })}\n\n`);

    room.listeners.add(res);

    req.on('close', () => {
      room.listeners.delete(res);
    });
    return;
  }

  // 12. Battle Action Dispatcher (Start, Answer, Next Round, Finish)
  if (pathname === '/api/battle/action' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const { roomCode = '', role = 'host', action = '', data = {} } = body;
      const cleanCode = roomCode.trim().toUpperCase();
      const room = battleRooms.get(cleanCode);

      if (!room) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Room not found' }));
        return;
      }

      // Action: START BATTLE
      if (action === 'start') {
        room.status = 'in_progress';
        room.currentRound = 0;
        room.roundStartTime = Date.now();
        room.roundSubmissions = {};

        broadcastRoomEvent(room, 'battle_started', {
          currentRound: 0,
          roundDuration: room.roundDuration,
          roundStartTime: room.roundStartTime,
          questions: room.questions
        });
      }

      // Action: SUBMIT ANSWER
      else if (action === 'submit_answer') {
        const { roundIndex, optionIndex, timeRemaining = 0 } = data;
        const currentQ = room.questions[roundIndex];

        if (currentQ) {
          const isCorrect = (optionIndex === currentQ.correctIndex);
          // Base score 500 + Speed Bonus up to 500 based on time remaining (15s total)
          const speedBonus = isCorrect ? Math.round((Math.max(0, timeRemaining) / room.roundDuration) * 500) : 0;
          const pointsEarned = isCorrect ? (500 + speedBonus) : 0;

          const playerObj = role === 'host' ? room.host : room.guest;
          if (playerObj) {
            playerObj.answers[roundIndex] = {
              optionIndex,
              isCorrect,
              pointsEarned,
              timeRemaining
            };
            playerObj.score += pointsEarned;
          }

          if (!room.roundSubmissions[roundIndex]) {
            room.roundSubmissions[roundIndex] = {};
          }
          room.roundSubmissions[roundIndex][role] = {
            optionIndex,
            isCorrect,
            pointsEarned
          };

          // Broadcast score update immediately
          broadcastRoomEvent(room, 'score_updated', {
            role,
            hostScore: room.host.score,
            guestScore: room.guest ? room.guest.score : 0,
            roundIndex,
            isCorrect,
            pointsEarned,
            speedBonus
          });

          // Check if both players have submitted or time expired
          const submissions = room.roundSubmissions[roundIndex];
          const bothSubmitted = submissions && submissions.host !== undefined && submissions.guest !== undefined;

          if (bothSubmitted) {
            // Broadcast reveal
            broadcastRoomEvent(room, 'round_revealed', {
              roundIndex,
              correctIndex: currentQ.correctIndex,
              explanation: currentQ.explanation,
              submissions
            });

            // If last round, trigger finish
            if (roundIndex >= room.questions.length - 1) {
              setTimeout(() => {
                room.status = 'finished';
                let winner = 'tie';
                if (room.host.score > (room.guest ? room.guest.score : 0)) winner = 'host';
                else if ((room.guest ? room.guest.score : 0) > room.host.score) winner = 'guest';

                broadcastRoomEvent(room, 'battle_finished', {
                  winner,
                  hostScore: room.host.score,
                  guestScore: room.guest ? room.guest.score : 0,
                  questions: room.questions,
                  hostAnswers: room.host.answers,
                  guestAnswers: room.guest ? room.guest.answers : []
                });
              }, 2500);
            }
          }
        }
      }

      // Action: TIME EXPIRED / TIMEOUT (Immediately go to next MCQ without waiting for opponent response)
      else if (action === 'timeout') {
        const { roundIndex } = data;
        const currentQ = room.questions[roundIndex];

        if (currentQ) {
          if (!room.roundSubmissions[roundIndex]) {
            room.roundSubmissions[roundIndex] = {};
          }

          // Mark any unsubmitted player as timed out (0 points)
          if (room.roundSubmissions[roundIndex].host === undefined) {
            room.host.answers[roundIndex] = {
              optionIndex: -1,
              isCorrect: false,
              pointsEarned: 0,
              timeRemaining: 0
            };
            room.roundSubmissions[roundIndex].host = {
              optionIndex: -1,
              isCorrect: false,
              pointsEarned: 0
            };
          }

          if (room.guest && room.roundSubmissions[roundIndex].guest === undefined) {
            room.guest.answers[roundIndex] = {
              optionIndex: -1,
              isCorrect: false,
              pointsEarned: 0,
              timeRemaining: 0
            };
            room.roundSubmissions[roundIndex].guest = {
              optionIndex: -1,
              isCorrect: false,
              pointsEarned: 0
            };
          }

          // Force immediate round reveal to both screens without waiting
          broadcastRoomEvent(room, 'round_revealed', {
            roundIndex,
            correctIndex: currentQ.correctIndex,
            explanation: currentQ.explanation,
            submissions: room.roundSubmissions[roundIndex],
            timedOut: true
          });

          // Check if last round
          if (roundIndex >= room.questions.length - 1) {
            setTimeout(() => {
              room.status = 'finished';
              let winner = 'tie';
              if (room.host.score > (room.guest ? room.guest.score : 0)) winner = 'host';
              else if ((room.guest ? room.guest.score : 0) > room.host.score) winner = 'guest';

              broadcastRoomEvent(room, 'battle_finished', {
                winner,
                hostScore: room.host.score,
                guestScore: room.guest ? room.guest.score : 0,
                questions: room.questions,
                hostAnswers: room.host.answers,
                guestAnswers: room.guest ? room.guest.answers : []
              });
            }, 2000);
          } else {
            // Immediately advance to next round after 2 seconds
            setTimeout(() => {
              const nextRoundIndex = roundIndex + 1;
              if (room.currentRound === roundIndex) {
                room.currentRound = nextRoundIndex;
                room.roundStartTime = Date.now();
                broadcastRoomEvent(room, 'round_started', {
                  currentRound: nextRoundIndex,
                  roundDuration: room.roundDuration,
                  roundStartTime: room.roundStartTime
                });
              }
            }, 2000);
          }
        }
      }

      // Action: ADVANCE ROUND
      else if (action === 'next_round') {
        const nextRoundIndex = Number(data.roundIndex);
        if (nextRoundIndex < room.questions.length) {
          room.currentRound = nextRoundIndex;
          room.roundStartTime = Date.now();
          broadcastRoomEvent(room, 'round_started', {
            currentRound: nextRoundIndex,
            roundDuration: room.roundDuration,
            roundStartTime: room.roundStartTime
          });
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        room: sanitizeRoomForClient(room)
      }));
    } catch (err) {
      console.error('Battle Action Error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 13. Get Current Room State
  if (pathname === '/api/battle/state' && req.method === 'GET') {
    const cleanCode = (parsedUrl.searchParams.get('code') || '').trim().toUpperCase();
    const room = battleRooms.get(cleanCode);
    if (!room) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Room not found' }));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: true,
      room: sanitizeRoomForClient(room)
    }));
    return;
  }

  // ==========================================
  // STATIC FILE SERVER (public/)
  // ==========================================
  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);

  // Security check: prevent directory traversal
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('403 Forbidden');
    return;
  }

  // If path doesn't have an extension, try appending .html
  if (!path.extname(filePath) && fs.existsSync(filePath + '.html')) {
    filePath += '.html';
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<h1>404 Not Found</h1><p>The requested file does not exist on Flashiora.</p><p><a href="/">Return to Dashboard</a></p>`);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, { 'Content-Type': contentType });
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`⚡ Flashiora Server Running at http://localhost:${PORT}`);
  console.log(`📁 Serving static files from: ${PUBLIC_DIR}`);
  console.log(`🤖 Gemini API: ${GEMINI_API_KEY && GEMINI_API_KEY !== 'your_gemini_api_key_here' ? 'Configured ✅' : 'Missing API Key in server/.env ⚠️'}`);
  console.log(`🗄️ Supabase: ${SUPABASE_URL && !SUPABASE_URL.includes('your-project-id') ? 'Configured ✅' : 'Template .env ready'}`);
  console.log(`====================================================`);
});
