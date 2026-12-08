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

/**
 * Prioritized Gemini Flash model catalog with per-model capability flags.
 * Models supporting thinkingBudget: 0 respond in ~1.7-4s instead of 15-26s.
 */
const MODEL_CATALOG = [
  { name: 'gemini-3-flash-preview', supportsThinkingZero: true },
  { name: 'gemini-3.5-flash', supportsThinkingZero: true },
  { name: 'gemini-3.5-flash-lite', supportsThinkingZero: false },
  { name: 'gemini-3.1-flash-lite', supportsThinkingZero: false },
  { name: 'gemini-flash-latest', supportsThinkingZero: true }
];

// Adaptive circuit-breaker state: temporarily demote models hitting 503/429/timeouts
const MODEL_COOLDOWN_MS = 2 * 60 * 1000; // 2 minutes
const modelCooldownUntil = new Map();

function markModelUnhealthy(modelName) {
  modelCooldownUntil.set(modelName, Date.now() + MODEL_COOLDOWN_MS);
}

function markModelHealthy(modelName) {
  modelCooldownUntil.delete(modelName);
}

function getOrderedModels() {
  const preferred = (process.env.GEMINI_MODEL || '').trim();
  const baseList = preferred
    ? [
        MODEL_CATALOG.find(m => m.name === preferred) || { name: preferred, supportsThinkingZero: true },
        ...MODEL_CATALOG.filter(m => m.name !== preferred)
      ]
    : [...MODEL_CATALOG];

  const now = Date.now();
  const healthy = baseList.filter(m => (modelCooldownUntil.get(m.name) || 0) <= now);
  const cooling = baseList.filter(m => (modelCooldownUntil.get(m.name) || 0) > now);

  // Try healthy models first, then fall back to cooling ones if all healthy failed
  return [...healthy, ...cooling];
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
    const unfenced = trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      return JSON.parse(unfenced);
    } catch {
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
 * - Fast latency optimization (thinkingBudget: 0 where supported)
 * - Adaptive circuit-breaker cooldowns for models with 503/429 demand spikes
 * - Multi-model failover across live Gemini Flash models
 * - Multimodal `parts` support (e.g., inline PDF OCR)
 * - Per-attempt AbortController timeout protection
 */
export async function callGemini({
  systemInstruction = '',
  prompt = '',
  parts = null,
  responseSchema = null,
  expectJson = false,
  temperature = 0.4,
  maxOutputTokens = 4096,
  timeoutMs = 18000,
  disableThinking = true
}) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing. Please configure it in server/.env or host environment variables.');
  }

  const useJson = Boolean(expectJson || responseSchema);
  const contentParts = Array.isArray(parts) && parts.length > 0
    ? parts
    : [{ text: prompt }];

  const models = getOrderedModels();
  let lastError = null;

  for (const modelInfo of models) {
    const model = modelInfo.name;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const generationConfig = {
      temperature,
      topK: 40,
      topP: 0.95,
      maxOutputTokens
    };

    if (disableThinking && modelInfo.supportsThinkingZero) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }
    if (useJson) {
      generationConfig.responseMimeType = 'application/json';
    }
    if (responseSchema && typeof responseSchema === 'object') {
      generationConfig.responseSchema = responseSchema;
    }

    const bodyPayload = {
      contents: [{ role: 'user', parts: contentParts }],
      generationConfig
    };

    if (systemInstruction) {
      bodyPayload.systemInstruction = { parts: [{ text: systemInstruction }] };
    }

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
        markModelUnhealthy(model);
        continue;
      }

      if (res.status === 404) {
        lastError = new Error(`Model ${model} unavailable [404]`);
        markModelUnhealthy(model);
        continue;
      }

      if (res.status === 429 || res.status >= 500) {
        const errBody = await res.text();
        lastError = new Error(`Gemini ${model} returned [${res.status}]: ${errBody.slice(0, 200)}`);
        markModelUnhealthy(model);
        await sleep(200);
        continue;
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

      const respParts = candidate.content?.parts || [];
      const rawText = respParts
        .filter(p => !p.thought && typeof p.text === 'string')
        .map(p => p.text)
        .join('\n')
        .trim();

      if (!rawText) {
        lastError = new Error(`Gemini (${model}) returned empty text output.`);
        continue;
      }

      markModelHealthy(model);

      if (useJson) {
        return parseJsonResponse(rawText);
      }

      return rawText;
    } catch (err) {
      clearTimeout(timer);
      if (err.nonRetryable) throw err;

      if (err.name === 'AbortError') {
        lastError = new Error(`Gemini request timed out after ${Math.round(timeoutMs / 1000)}s on ${model}.`);
      } else {
        lastError = err;
      }
      markModelUnhealthy(model);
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
