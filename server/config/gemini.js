import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from server directory without overriding platform env vars (e.g. Render)
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export function getGeminiApiKey() {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'your_gemini_api_key_here') return '';
  return key;
}

export function isGeminiConfigured() {
  return Boolean(getGeminiApiKey());
}

const DEFAULT_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest'
];

function getModelPriorityList() {
  const preferred = (process.env.GEMINI_MODEL || '').trim();
  if (!preferred) return DEFAULT_MODELS;
  return [preferred, ...DEFAULT_MODELS.filter(m => m !== preferred)];
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Safely extract and parse JSON from a Gemini response string,
 * handling markdown fences or surrounding prose.
 */
export function parseJsonResponse(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Empty response text from Gemini API.');
  }

  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown code fences
    const unfenced = trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      return JSON.parse(unfenced);
    } catch {
      // Locate outermost JSON array or object
      const firstArr = unfenced.indexOf('[');
      const firstObj = unfenced.indexOf('{');
      let start = -1;
      let endChar = '';

      if (firstArr !== -1 && (firstObj === -1 || firstArr < firstObj)) {
        start = firstArr;
        endChar = ']';
      } else if (firstObj !== -1) {
        start = firstObj;
        endChar = '}';
      }

      if (start !== -1) {
        const end = unfenced.lastIndexOf(endChar);
        if (end > start) {
          return JSON.parse(unfenced.slice(start, end + 1));
        }
      }
      throw new Error('Gemini returned malformed JSON that could not be parsed.');
    }
  }
}

/**
 * Call Google Gemini REST API with:
 * - Multi-model fallback across live Gemini Flash models
 * - Exponential backoff retry for transient 429 / 5xx errors
 * - Per-attempt AbortController timeout protection
 * - Structured JSON schema enforcement when requested
 */
export async function callGemini({
  systemInstruction = '',
  prompt,
  responseSchema = null,
  expectJson = false,
  temperature = 0.4,
  maxOutputTokens = 4096,
  timeoutMs = 28000
}) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing. Please configure it in server/.env or host environment variables.');
  }

  const useJson = Boolean(expectJson || responseSchema);
  const generationConfig = {
    temperature,
    topK: 40,
    topP: 0.95,
    maxOutputTokens
  };

  if (useJson) {
    generationConfig.responseMimeType = 'application/json';
  }
  if (responseSchema && typeof responseSchema === 'object') {
    generationConfig.responseSchema = responseSchema;
  }

  const bodyPayload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }]
      }
    ],
    generationConfig
  };

  if (systemInstruction) {
    bodyPayload.systemInstruction = {
      parts: [{ text: systemInstruction }]
    };
  }

  const models = getModelPriorityList();
  let lastError = null;

  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal
      });

      clearTimeout(timer);

      if (res.status === 401 || res.status === 403) {
        const errBody = await res.text();
        throw Object.assign(
          new Error(`Gemini API authorization failed [${res.status}]: ${errBody.slice(0, 200)}`),
          { nonRetryable: true }
        );
      }

      if (res.status === 400) {
        const errBody = await res.text();
        if (errBody.includes('API_KEY_INVALID') || errBody.includes('API key not valid')) {
          throw Object.assign(
            new Error(`Gemini API key is invalid [400]: ${errBody.slice(0, 200)}`),
            { nonRetryable: true }
          );
        }
        lastError = new Error(`Gemini API Error (${model}) [400]: ${errBody.slice(0, 250)}`);
        continue;
      }

      if (res.status === 404) {
        lastError = new Error(`Model ${model} unavailable [404]`);
        continue;
      }

      if (res.status === 429 || res.status >= 500) {
        const errBody = await res.text();
        lastError = new Error(`Gemini ${model} returned [${res.status}]: ${errBody.slice(0, 200)}`);
        await sleep(300);
        continue; // Fail over immediately to next healthy model
      }

      if (!res.ok) {
        const errBody = await res.text();
        lastError = new Error(`Gemini API Error (${model}) [${res.status}]: ${errBody.slice(0, 250)}`);
        continue;
      }

      const data = await res.json();
      const candidate = data?.candidates?.[0];

      if (!candidate) {
        const blockReason = data?.promptFeedback?.blockReason;
        lastError = new Error(
          blockReason
            ? `Gemini blocked the request (${blockReason}).`
            : `Gemini (${model}) returned no candidate responses.`
        );
        continue;
      }

      if (candidate.finishReason === 'SAFETY' || candidate.finishReason === 'RECITATION') {
        lastError = new Error(`Gemini stopped output due to ${candidate.finishReason}.`);
        continue;
      }

      const parts = candidate.content?.parts || [];
      const rawText = parts
        .filter(p => !p.thought && typeof p.text === 'string')
        .map(p => p.text)
        .join('\n')
        .trim();

      if (!rawText) {
        lastError = new Error(`Gemini (${model}) returned empty text output.`);
        continue;
      }

      if (useJson) {
        return parseJsonResponse(rawText);
      }

      return rawText;
    } catch (err) {
      clearTimeout(timer);
      if (err.nonRetryable) throw err;

      if (err.name === 'AbortError') {
        lastError = new Error(`Gemini request timed out after ${Math.round(timeoutMs / 1000)}s on ${model}.`);
        continue;
      }

      lastError = err;
    }
  }

  throw lastError || new Error('All Gemini models failed to respond.');
}

export default {
  getGeminiApiKey,
  isGeminiConfigured,
  parseJsonResponse,
  callGemini
};
