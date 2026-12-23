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
import dns from 'dns';
import { fileURLToPath } from 'url';

dns.setDefaultResultOrder('ipv4first');
import { isGeminiConfigured, getKeyPoolStatus } from './config/gemini.js';
import { parsePdfBuffer, isReadableDocumentText, normalizeExtractedText } from './services/pdfService.js';
import {
  PROMPT_VERSION,
  hashBuffer,
  hashText,
  buildAiCacheKey,
  getCachedFileRecord,
  saveFileRecord,
  getCachedAiContent,
  saveAiContent
} from './services/cacheService.js';
import {
  calculateSM2,
  getSM2Previews,
  generateMCQs,
  generateFlashcards,
  identifyImportantTopics,
  generateExplanation,
  answerDocumentQuestion,
  explainMissedMCQ,
  gradeActiveRecallAnswer,
  extractTextFromScannedPdfWithGemini
} from './services/geminiService.js';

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
const SUPABASE_URL = process.env.SUPABASE_URL || envConfig.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || envConfig.SUPABASE_ANON_KEY || '';
const UPSTREAM_BACKEND_URL = (process.env.UPSTREAM_BACKEND_URL || envConfig.UPSTREAM_BACKEND_URL || 'https://flashiora-backend.onrender.com').replace(/\/+$/, '');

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
  const hostScore = room.host ? room.host.score : 0;
  const guestScore = room.guest ? room.guest.score : 0;
  let winner = null;
  if (room.status === 'finished') {
    if (hostScore > guestScore) winner = 'host';
    else if (guestScore > hostScore) winner = 'guest';
    else winner = 'tie';
  }
  return {
    code: room.code,
    subject: room.subject,
    deckId: room.deckId || null,
    status: room.status,
    winner,
    host: room.host ? {
      name: room.host.name,
      userId: room.host.userId || null,
      score: room.host.score,
      ready: room.host.ready,
      connected: room.host.connected,
      answersCount: room.host.answers.length,
      answers: room.status === 'finished' ? room.host.answers : undefined
    } : null,
    guest: room.guest ? {
      name: room.guest.name,
      userId: room.guest.userId || null,
      score: room.guest.score,
      ready: room.guest.ready,
      connected: room.guest.connected,
      answersCount: room.guest.answers.length,
      answers: room.status === 'finished' ? room.guest.answers : undefined
    } : null,
    currentRound: room.currentRound,
    roundDuration: room.roundDuration,
    roundStartTime: room.roundStartTime,
    roundSubmissions: room.roundSubmissions || {},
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

function finishBattleRoom(room) {
  if (!room || room.finishedBroadcasted) return;
  room.finishedBroadcasted = true;
  room.status = 'finished';

  const hostScore = room.host ? room.host.score : 0;
  const guestScore = room.guest ? room.guest.score : 0;
  let winner = 'tie';
  if (hostScore > guestScore) winner = 'host';
  else if (guestScore > hostScore) winner = 'guest';

  broadcastRoomEvent(room, 'battle_finished', {
    winner,
    hostScore,
    guestScore,
    hostId: room.host?.userId || null,
    guestId: room.guest?.userId || null,
    hostName: room.host?.name || 'Host',
    guestName: room.guest?.name || 'Guest',
    subject: room.subject,
    deckId: room.deckId || null,
    questions: room.questions,
    hostAnswers: room.host ? room.host.answers : [],
    guestAnswers: room.guest ? room.guest.answers : []
  });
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
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-File-Name, X-User-Id');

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

  // Helper: Proxy API requests to upstream backend (Render) when GEMINI_API_KEY is not configured locally (e.g. Vercel preview)
  function shouldProxyToUpstream(targetPath) {
    if (req.headers['x-flashiora-proxy'] === '1') return false;
    try {
      const upstreamHost = new URL(UPSTREAM_BACKEND_URL).host;
      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      if (reqHost && reqHost === upstreamHost) return false;
    } catch {}

    const aiOrStatefulPaths = [
      '/api/upload',
      '/api/quiz/',
      '/api/flashcards/',
      '/api/reader/',
      '/api/battle/'
    ];
    const isAiOrStateful = aiOrStatefulPaths.some(prefix => targetPath.startsWith(prefix));
    if (!isGeminiConfigured() && isAiOrStateful) return true;
    if (process.env.VERCEL && targetPath.startsWith('/api/battle/')) return true;
    return false;
  }

  async function proxyApiRequest() {
    const targetUrl = `${UPSTREAM_BACKEND_URL}${parsedUrl.pathname}${parsedUrl.search}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);

    try {
      const headers = { 'x-flashiora-proxy': '1' };
      if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
      if (req.headers['authorization']) headers['authorization'] = req.headers['authorization'];
      if (req.headers['x-file-name']) headers['x-file-name'] = req.headers['x-file-name'];

      let body = undefined;
      if (!['GET', 'HEAD'].includes(req.method)) {
        body = await parseRawBuffer(req);
      }

      const upstreamRes = await fetch(targetUrl, {
        method: req.method,
        headers,
        body,
        signal: controller.signal
      });
      clearTimeout(timer);

      const respBuf = Buffer.from(await upstreamRes.arrayBuffer());
      const contentType = upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8';
      res.writeHead(upstreamRes.status, { 'Content-Type': contentType });
      res.end(respBuf);
    } catch (proxyErr) {
      clearTimeout(timer);
      sendJson(502, {
        success: false,
        code: 'PROXY_ERROR',
        error: `Could not reach Flashiora AI backend (${UPSTREAM_BACKEND_URL}): ${proxyErr.message}`
      });
    }
  }

  // 1. Health check
  if (pathname === '/api/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'online',
      service: 'Flashiora Backend API',
      version: '1.2.1',
      timestamp: new Date().toISOString(),
      configured: {
        geminiApiKey: isGeminiConfigured(),
        geminiKeyPool: getKeyPoolStatus(),
        supabase: Boolean(SUPABASE_URL && !SUPABASE_URL.includes('your-project-id')),
        upstreamProxyFallback: !isGeminiConfigured() ? UPSTREAM_BACKEND_URL : null
      }
    }));
    return;
  }

  if (shouldProxyToUpstream(pathname)) {
    await proxyApiRequest();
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

  function sendJson(statusCode, payload) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  }

  function sendAiError(err, fallbackMsg = 'AI service is temporarily unavailable. Please try again.') {
    console.error('AI Service Error:', err?.message || err);
    const message = err?.message || fallbackMsg;
    const status = message.includes('does not contain enough readable text') ? 400 : 502;
    sendJson(status, { success: false, code: 'AI_ERROR', error: message });
  }

  // 2. PDF / Text Document Upload & Extraction (with SHA-256 Deduplication & Caching)
  if (pathname === '/api/upload' && req.method === 'POST') {
    try {
      const contentType = req.headers['content-type'] || '';
      const authHeader = req.headers['authorization'] || '';
      const userId = req.headers['x-user-id'] || null;
      let extractedText = '';
      let metadata = {};
      let fileHash = '';
      let fileBufferForStorage = null;
      let mimeType = 'application/pdf';

      if (contentType.includes('application/json')) {
        const body = await parseJsonBody(req);
        extractedText = normalizeExtractedText(body.text || '');
        fileHash = hashText(extractedText);
        mimeType = 'text/plain';
        metadata = { fileName: body.fileName || 'Study Notes', charCount: extractedText.length, pages: 1, ocrUsed: false, fileHash };

        const existingRec = await getCachedFileRecord({ userId: userId || body.userId || null, fileHash, authHeader });
        if (existingRec && isReadableDocumentText(existingRec.extracted_text)) {
          sendJson(200, {
            success: true,
            cached: true,
            data: {
              text: existingRec.extracted_text,
              metadata: {
                fileName: existingRec.file_name || metadata.fileName,
                charCount: existingRec.char_count || existingRec.extracted_text.length,
                pages: existingRec.page_count || 1,
                ocrUsed: Boolean(existingRec.ocr_used),
                fileHash,
                storagePath: existingRec.storage_path || null
              }
            }
          });
          return;
        }
      } else {
        const rawBuffer = await parseRawBuffer(req);
        const { fileBuffer, fileName } = contentType.includes('multipart/form-data')
          ? extractMultipartFile(rawBuffer, contentType)
          : { fileBuffer: rawBuffer, fileName: req.headers['x-file-name'] || 'Lecture Document.pdf' };

        if (!fileBuffer || fileBuffer.length === 0) {
          sendJson(400, { success: false, error: 'Uploaded file is empty.' });
          return;
        }

        fileHash = hashBuffer(fileBuffer);
        fileBufferForStorage = fileBuffer;
        const isPdf = fileName.toLowerCase().endsWith('.pdf') || fileBuffer.slice(0, 5).toString('ascii') === '%PDF-';
        mimeType = isPdf ? 'application/pdf' : 'text/plain';

        // Check SHA-256 cache BEFORE running PDF parser or Gemini OCR
        const existingRec = await getCachedFileRecord({ userId, fileHash, authHeader });
        if (existingRec && isReadableDocumentText(existingRec.extracted_text)) {
          sendJson(200, {
            success: true,
            cached: true,
            data: {
              text: existingRec.extracted_text,
              metadata: {
                fileName: existingRec.file_name || fileName,
                charCount: existingRec.char_count || existingRec.extracted_text.length,
                pages: existingRec.page_count || 1,
                ocrUsed: Boolean(existingRec.ocr_used),
                fileHash,
                storagePath: existingRec.storage_path || null
              }
            }
          });
          return;
        }

        if (isPdf) {
          let parsedPages = 1;
          try {
            const parsed = await parsePdfBuffer(fileBuffer);
            extractedText = parsed.text || '';
            parsedPages = parsed.numPages || 1;
          } catch (pdfParseErr) {
            console.warn('Standard PDF text parser failed, trying Gemini OCR:', pdfParseErr.message);
          }

          let ocrUsed = false;
          if (!isReadableDocumentText(extractedText)) {
            try {
              extractedText = await extractTextFromScannedPdfWithGemini(fileBuffer, fileName);
              ocrUsed = true;
            } catch (ocrErr) {
              sendJson(422, {
                success: false,
                code: 'UNREADABLE_PDF',
                error: `No embedded text was found and automatic OCR failed: ${ocrErr.message}`
              });
              return;
            }
          }

          metadata = {
            fileName,
            charCount: extractedText.length,
            pages: parsedPages,
            ocrUsed,
            fileHash
          };
        } else {
          extractedText = normalizeExtractedText(fileBuffer.toString('utf-8'));
          metadata = { fileName, charCount: extractedText.length, pages: 1, ocrUsed: false, fileHash };
        }
      }

      if (!isReadableDocumentText(extractedText)) {
        sendJson(422, {
          success: false,
          code: 'UNREADABLE_PDF',
          error: 'No readable text could be extracted from this file. If it is a scanned image PDF, please upload a text-based PDF or study notes.'
        });
        return;
      }

      // Persist extracted text + original file in L1 + Supabase DB/Storage
      const savedRec = await saveFileRecord({
        userId,
        fileHash,
        fileName: metadata.fileName,
        buffer: fileBufferForStorage,
        mimeType,
        pageCount: metadata.pages || 1,
        extractedText,
        ocrUsed: metadata.ocrUsed,
        authHeader
      });
      if (savedRec?.storage_path) metadata.storagePath = savedRec.storage_path;

      sendJson(200, {
        success: true,
        cached: false,
        data: {
          text: extractedText,
          metadata
        }
      });
    } catch (err) {
      sendJson(500, { success: false, error: err.message });
    }
    return;
  }

  // 3. Dynamic MCQ Quiz Generation (Gemini AI + L1/L2 Supabase Cache)
  if (pathname === '/api/quiz/generate' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const authHeader = req.headers['authorization'] || '';
      const userId = req.headers['x-user-id'] || body.userId || null;
      const text = body.text || '';
      const count = Math.max(1, Math.min(20, parseInt(body.count, 10) || 5));
      const difficulty = body.difficulty || 'medium';
      const fileHash = body.fileHash || hashText(text);
      const cacheKey = buildAiCacheKey({ userId: userId || 'anon', fileHash, contentType: 'quiz', settings: { count, difficulty } });

      const cachedMcqs = await getCachedAiContent({ userId, cacheKey, authHeader });
      if (Array.isArray(cachedMcqs) && cachedMcqs.length > 0) {
        sendJson(200, { success: true, cached: true, count: cachedMcqs.length, questions: cachedMcqs });
        return;
      }

      const mcqs = await generateMCQs({ text, count, difficulty });
      await saveAiContent({ userId, fileHash, contentType: 'quiz', cacheKey, settings: { count, difficulty }, promptVersion: PROMPT_VERSION, payload: mcqs, authHeader });
      sendJson(200, { success: true, cached: false, count: mcqs.length, questions: mcqs });
    } catch (err) {
      sendAiError(err, 'Failed to generate quiz questions with Gemini AI.');
    }
    return;
  }

  // 3b. Dynamic Flashcards Generation from Uploaded Document (Gemini AI + L1/L2 Supabase Cache)
  if (pathname === '/api/flashcards/generate' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const authHeader = req.headers['authorization'] || '';
      const userId = req.headers['x-user-id'] || body.userId || null;
      const text = body.text || '';
      const title = body.title || 'Study Notes';
      const count = Math.max(1, Math.min(20, parseInt(body.count, 10) || 6));
      const existingQuestions = Array.isArray(body.existingQuestions) ? body.existingQuestions : [];
      const fileHash = body.fileHash || hashText(text);
      const cacheKey = existingQuestions.length === 0
        ? buildAiCacheKey({ userId: userId || 'anon', fileHash, contentType: 'flashcards', settings: { count, title } })
        : '';

      if (cacheKey) {
        const cachedCards = await getCachedAiContent({ userId, cacheKey, authHeader });
        if (Array.isArray(cachedCards) && cachedCards.length > 0) {
          sendJson(200, { success: true, cached: true, count: cachedCards.length, flashcards: cachedCards });
          return;
        }
      }

      const cards = await generateFlashcards({ text, title, count, existingQuestions });
      if (cacheKey) {
        await saveAiContent({ userId, fileHash, contentType: 'flashcards', cacheKey, settings: { count, title }, promptVersion: PROMPT_VERSION, payload: cards, authHeader });
      }
      sendJson(200, { success: true, cached: false, count: cards.length, flashcards: cards });
    } catch (err) {
      sendAiError(err, 'Failed to generate flashcards with Gemini AI.');
    }
    return;
  }

  // 4. Remedial "Explain Why" Diagnostic for Missed Questions (Gemini AI)
  if (pathname === '/api/quiz/explain' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const explanation = await explainMissedMCQ({
        question: body.question || '',
        options: Array.isArray(body.options) ? body.options : [],
        correctIndex: body.correctIndex ?? 0,
        selectedIndex: body.selectedIndex ?? 0,
        contextText: body.contextText || ''
      });
      sendJson(200, { success: true, data: explanation });
    } catch (err) {
      sendAiError(err, 'Failed to generate remedial diagnostic.');
    }
    return;
  }

  // 5. Active Recall Semantic Answer Grading (Gemini AI + SM-2)
  if (pathname === '/api/flashcards/grade' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const gradeResult = await gradeActiveRecallAnswer({
        question: body.question || '',
        expectedAnswer: body.expectedAnswer || '',
        studentAnswer: body.studentAnswer || ''
      });

      const sm2Params = {
        easinessFactor: body.easinessFactor || 2.5,
        repetitions: body.repetitions || 0,
        intervalDays: body.intervalDays || 0
      };
      const sm2Update = calculateSM2({
        ...sm2Params,
        qualityScore: gradeResult.sm2_quality
      });
      const sm2Options = getSM2Previews(sm2Params);

      sendJson(200, { success: true, evaluation: gradeResult, sm2: sm2Update, sm2Options });
    } catch (err) {
      sendAiError(err, 'Failed to evaluate active recall answer.');
    }
    return;
  }

  // 6. SuperMemo SM-2 Calculation Only
  if (pathname === '/api/sm2/calculate' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const result = calculateSM2(body);
      const previews = getSM2Previews(body);
      sendJson(200, { success: true, data: result, previews });
    } catch (err) {
      console.error('SM2 Error:', err);
      sendJson(500, { success: false, error: err.message });
    }
    return;
  }

  // 7a. Important Topic Identification for Uploaded Document (Gemini AI)
  if (pathname === '/api/reader/topics' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const topics = await identifyImportantTopics({
        text: body.text || '',
        title: body.title || 'Study Notes'
      });
      sendJson(200, { success: true, topics });
    } catch (err) {
      sendAiError(err, 'Failed to identify topics from this document.');
    }
    return;
  }

  // 7b. Multi-Language Document & Topic Explanation (Gemini AI + L1/L2 Supabase Cache)
  if (pathname === '/api/reader/explain' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const authHeader = req.headers['authorization'] || '';
      const userId = req.headers['x-user-id'] || body.userId || null;
      const { text = '', title = 'Study Notes', language = 'en', style = 'eli5', topic = '' } = body;
      const fileHash = body.fileHash || hashText(text);
      const cacheKey = buildAiCacheKey({ userId: userId || 'anon', fileHash, contentType: 'explanation', settings: { language, style, topic } });

      const cachedHtml = await getCachedAiContent({ userId, cacheKey, authHeader });
      if (typeof cachedHtml === 'string' && cachedHtml.length > 50) {
        sendJson(200, {
          success: true,
          cached: true,
          language: language === 'ur' ? 'Roman Urdu' : 'English',
          style,
          topic: topic || null,
          htmlContent: cachedHtml
        });
        return;
      }

      const htmlContent = await generateExplanation({ text, title, language, style, topic });
      await saveAiContent({ userId, fileHash, contentType: 'explanation', cacheKey, settings: { language, style, topic }, promptVersion: PROMPT_VERSION, payload: htmlContent, authHeader });
      sendJson(200, {
        success: true,
        cached: false,
        language: language === 'ur' ? 'Roman Urdu' : 'English',
        style,
        topic: topic || null,
        htmlContent
      });
    } catch (err) {
      sendAiError(err, 'Failed to generate AI explanation.');
    }
    return;
  }

  // 8. Live Document Q&A Chat (Gemini AI + L1/L2 Supabase Cache)
  if (pathname === '/api/reader/ask' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const authHeader = req.headers['authorization'] || '';
      const userId = req.headers['x-user-id'] || body.userId || null;
      const question = String(body.question || '').trim();
      const documentText = body.documentText || '';
      const language = body.language || 'en';
      const fileHash = body.fileHash || hashText(documentText);
      const cacheKey = buildAiCacheKey({ userId: userId || 'anon', fileHash, contentType: 'qa', settings: { q: question.toLowerCase(), language } });

      const cachedAnswer = await getCachedAiContent({ userId, cacheKey, authHeader });
      if (typeof cachedAnswer === 'string' && cachedAnswer.length > 10) {
        sendJson(200, { success: true, cached: true, answer: cachedAnswer });
        return;
      }

      const answer = await answerDocumentQuestion({
        question,
        documentText,
        language
      });
      await saveAiContent({ userId, fileHash, contentType: 'qa', cacheKey, settings: { q: question.toLowerCase(), language }, promptVersion: PROMPT_VERSION, payload: answer, authHeader });
      sendJson(200, { success: true, cached: false, answer });
    } catch (err) {
      sendAiError(err, 'Failed to answer your question from the document.');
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

  // 9. Create Battle Room with 6-character Code (from selected uploaded PDF via Gemini AI)
  if (pathname === '/api/battle/create' && req.method === 'POST') {
    try {
      const body = await parseJsonBody(req);
      const {
        hostName = 'Host',
        hostId = null,
        subject = 'Uploaded Study Document',
        deckId = null,
        documentText = '',
        questionCount = 5
      } = body;

      let questions = [];
      const count = Math.max(3, Math.min(10, parseInt(questionCount, 10) || 5));

      if (documentText && String(documentText).trim()) {
        if (!isReadableDocumentText(documentText)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: false,
            error: 'The selected document does not contain enough readable text to generate battle questions.'
          }));
          return;
        }

        try {
          const authHeader = req.headers['authorization'] || '';
          const battleFileHash = body.fileHash || hashText(documentText);
          const battleCacheKey = buildAiCacheKey({ userId: hostId || 'anon', fileHash: battleFileHash, contentType: 'battle_quiz', settings: { count, difficulty: 'medium' } });
          let generated = await getCachedAiContent({ userId: hostId, cacheKey: battleCacheKey, authHeader });
          if (!Array.isArray(generated) || generated.length === 0) {
            generated = await generateMCQs({
              text: documentText,
              count,
              difficulty: 'medium'
            });
            await saveAiContent({ userId: hostId, fileHash: battleFileHash, contentType: 'battle_quiz', cacheKey: battleCacheKey, settings: { count, difficulty: 'medium' }, promptVersion: PROMPT_VERSION, payload: generated, authHeader });
          }
          questions = (generated || []).map((q, idx) => ({
            id: idx + 1,
            question: q.question,
            options: q.options,
            correctIndex: q.correct_index !== undefined ? q.correct_index : (q.correctIndex ?? 0),
            explanation: q.explanation?.why_correct || q.hint || 'Grounded in your selected PDF document.'
          }));
        } catch (aiErr) {
          const aiMsg = aiErr?.message || 'Failed to generate AI battle questions from the selected PDF.';
          const status = aiErr?.code === 'MISSING_GEMINI_API_KEY' ? 503 : 500;
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: aiMsg }));
          return;
        }
      } else if (deckId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: 'No readable PDF content was attached for this document. Please re-upload your PDF on the Dashboard.'
        }));
        return;
      } else if (BATTLE_QUESTION_BANKS[subject]) {
        questions = BATTLE_QUESTION_BANKS[subject].map(q => ({ ...q }));
      } else {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: 'Please select an uploaded PDF document to generate battle questions.'
        }));
        return;
      }

      if (!questions.length) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'AI returned no battle questions for this document.' }));
        return;
      }

      const roomCode = generateRoomCode();
      const room = {
        code: roomCode,
        subject,
        deckId: deckId || null,
        status: 'waiting', // 'waiting' | 'in_progress' | 'finished'
        finishedBroadcasted: false,
        createdAt: Date.now(),
        host: {
          name: hostName.trim() || 'Host',
          userId: hostId || null,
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
      const { roomCode = '', guestName = 'Guest', guestId = null } = body;
      const cleanCode = roomCode.trim().toUpperCase();

      const room = battleRooms.get(cleanCode);
      if (!room) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: `Room code "${cleanCode}" not found. Please verify the 6-character code.` }));
        return;
      }

      // Check: Host cannot join their own room code with same account/name
      const sameAccount = Boolean(room.host?.userId && guestId && room.host.userId === guestId);
      const sameNameWithoutDistinctAccounts = (!room.host?.userId || !guestId) &&
        room.host && room.host.name.trim().toLowerCase() === guestName.trim().toLowerCase();
      if (sameAccount || sameNameWithoutDistinctAccounts) {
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
        name: guestName.trim() || 'Guest',
        userId: guestId || null,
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
        const alreadySubmitted = Boolean(room.roundSubmissions[roundIndex] && room.roundSubmissions[roundIndex][role] !== undefined);

        if (room.status === 'in_progress' && currentQ && !alreadySubmitted) {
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

          // Check if both players have submitted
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

            // If last round, trigger finish once
            if (roundIndex >= room.questions.length - 1) {
              setTimeout(() => finishBattleRoom(room), 2500);
            }
          }
        }
      }

      // Action: TIME EXPIRED / TIMEOUT (Immediately go to next MCQ without waiting for opponent response)
      else if (action === 'timeout') {
        const { roundIndex } = data;
        const currentQ = room.questions[roundIndex];

        if (room.status === 'in_progress' && currentQ && room.currentRound === roundIndex && !room.finishedBroadcasted) {
          const alreadyTimeoutRevealed = Boolean(room.roundSubmissions[roundIndex]?.host && room.roundSubmissions[roundIndex]?.guest);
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

          if (!alreadyTimeoutRevealed) {
            broadcastRoomEvent(room, 'round_revealed', {
              roundIndex,
              correctIndex: currentQ.correctIndex,
              explanation: currentQ.explanation,
              submissions: room.roundSubmissions[roundIndex],
              timedOut: true
            });
          }

          // Check if last round
          if (roundIndex >= room.questions.length - 1) {
            setTimeout(() => finishBattleRoom(room), 2000);
          } else {
            // Immediately advance to next round after 2 seconds
            setTimeout(() => {
              const nextRoundIndex = roundIndex + 1;
              if (room.status === 'in_progress' && room.currentRound === roundIndex) {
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
        if (
          room.status === 'in_progress' &&
          nextRoundIndex === room.currentRound + 1 &&
          nextRoundIndex < room.questions.length
        ) {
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
  console.log(`🤖 Gemini API: ${isGeminiConfigured() ? 'Configured ✅' : 'Missing API Key in server/.env ⚠️'}`);
  console.log(`🗄️ Supabase: ${SUPABASE_URL && !SUPABASE_URL.includes('your-project-id') ? 'Configured ✅' : 'Template .env ready'}`);
  console.log(`====================================================`);
});
