import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from server directory without overriding platform env vars (e.g. Render)
dotenv.config({ path: path.resolve(__dirname, '../.env') });

/**
 * Load all configured Gemini API keys from backend environment variables.
 * Supports:
 *   - GEMINI_API_KEYS (comma, semicolon, or whitespace separated)
 *   - GEMINI_API_KEY
 *   - GEMINI_API_KEY_1, GEMINI_API_KEY_2, ... (up to 20)
 * API keys stay strictly on the backend and are NEVER returned to clients.
 */
function loadConfiguredApiKeys() {
  const rawList = [];

  if (process.env.GEMINI_API_KEYS) {
    const parts = String(process.env.GEMINI_API_KEYS)
      .split(/[,;\s]+/)
      .map(s => s.trim())
      .filter(Boolean);
    rawList.push(...parts);
  }

  if (process.env.GEMINI_API_KEY) {
    rawList.push(String(process.env.GEMINI_API_KEY).trim());
  }

  for (let i = 1; i <= 20; i++) {
    const k = process.env[`GEMINI_API_KEY_${i}`];
    if (k) rawList.push(String(k).trim());
  }

  // Deduplicate and filter placeholder values
  const seen = new Set();
  const valid = [];
  for (const key of rawList) {
    if (!key || key === 'your_gemini_api_key_here' || key.length < 15) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push(key);
  }
  return valid;
}

// ===================================================================
// MULTIPLE GEMINI API KEY MANAGER
// - Round-robin load balancing across keys
// - Per-key usage, error, rate-limit (429), and auth-invalid tracking
// - Project-level quota detection (fast model failover when multiple
//   keys hit quota errors on the same model)
// - In-flight request coalescing (singleflight)
// ===================================================================
const KEY_RATE_LIMIT_COOLDOWN_MS = 60 * 1000;      // 1 min for transient 429
const KEY_AUTH_INVALID_COOLDOWN_MS = 60 * 60 * 1000; // 1 hr for 401/403/invalid key
const MODEL_COOLDOWN_MS = 2 * 60 * 1000;           // 2 min for 503/404/project quota

let keyStats = new Map(); // keyId -> { key, id, requests, successes, errors, rateLimits, cooldownUntil, invalid }
let roundRobinCursor = 0;
let lastLoadedSignature = '';

function makeKeyId(key, index) {
  const digest = crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
  return `key_${index + 1}_${digest}`;
}

function syncKeyPool() {
  const keys = loadConfiguredApiKeys();
  const sig = keys.map(k => crypto.createHash('sha256').update(k).digest('hex').slice(0, 6)).join(',');
  if (sig !== lastLoadedSignature) {
    const next = new Map();
    keys.forEach((key, idx) => {
      const id = makeKeyId(key, idx);
      const prev = keyStats.get(id);
      next.set(id, prev || {
        id,
        key,
        requests: 0,
        successes: 0,
        errors: 0,
        rateLimits: 0,
        cooldownUntil: 0,
        invalid: false,
        lastUsedAt: 0
      });
    });
    keyStats = next;
    lastLoadedSignature = sig;
    if (roundRobinCursor >= keyStats.size) roundRobinCursor = 0;
  }
  return Array.from(keyStats.values());
}

export function getGeminiApiKey() {
  const pool = syncKeyPool();
  if (pool.length === 0) return '';
  const eligible = pool.filter(k => !k.invalid && k.cooldownUntil <= Date.now());
  return (eligible[0] || pool.find(k => !k.invalid) || pool[0]).key;
}

export function isGeminiConfigured() {
  return syncKeyPool().some(k => !k.invalid);
}

/**
 * Returns redacted health metrics safe for /api/health (zero key characters exposed).
 */
export function getKeyPoolStatus() {
  const now = Date.now();
  const pool = syncKeyPool();
  return {
    totalKeys: pool.length,
    healthyKeys: pool.filter(k => !k.invalid && k.cooldownUntil <= now).length,
    coolingKeys: pool.filter(k => !k.invalid && k.cooldownUntil > now).length,
    invalidKeys: pool.filter(k => k.invalid).length,
    totalRequests: pool.reduce((s, k) => s + k.requests, 0),
    totalRateLimits: pool.reduce((s, k) => s + k.rateLimits, 0)
  };
}

function getEligibleKeysInRotation() {
  const pool = syncKeyPool();
  if (pool.length === 0) return [];
  const now = Date.now();
  const ordered = [];
  for (let i = 0; i < pool.length; i++) {
    const idx = (roundRobinCursor + i) % pool.length;
    ordered.push(pool[idx]);
  }
  roundRobinCursor = (roundRobinCursor + 1) % pool.length;

  const healthy = ordered.filter(k => !k.invalid && k.cooldownUntil <= now);
  if (healthy.length > 0) return healthy;
  // Fallback to non-invalid cooling keys only if none are healthy
  return ordered.filter(k => !k.invalid);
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

const modelCooldownUntil = new Map();
const inFlightRequests = new Map();

function markModelUnhealthy(modelName, ms = MODEL_COOLDOWN_MS) {
  modelCooldownUntil.set(modelName, Date.now() + ms);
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
  return [...healthy, ...cooling];
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isQuotaExhaustedMessage(errBody = '') {
  return /quota|RESOURCE_EXHAUSTED|exceeded your current quota|billing/i.test(String(errBody));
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
      .replace(/\s*```$/g, '')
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

async function executeGeminiCall({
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
  const keys = getEligibleKeysInRotation();
  if (keys.length === 0) {
    throw new Error('No valid GEMINI_API_KEY / GEMINI_API_KEYS configured in server/.env or host environment variables.');
  }

  const useJson = Boolean(expectJson || responseSchema);
  const contentParts = Array.isArray(parts) && parts.length > 0
    ? parts
    : [{ text: prompt }];

  const models = getOrderedModels();
  let lastError = null;

  for (const modelInfo of models) {
    const model = modelInfo.name;
    let modelQuotaHits = 0;

    for (let kIdx = 0; kIdx < keys.length; kIdx++) {
      const keyEntry = keys[kIdx];
      if (keyEntry.invalid) continue;

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${keyEntry.key}`;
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
      keyEntry.requests++;
      keyEntry.lastUsedAt = Date.now();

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
          keyEntry.invalid = true;
          keyEntry.errors++;
          keyEntry.cooldownUntil = Date.now() + KEY_AUTH_INVALID_COOLDOWN_MS;
          lastError = new Error(`Gemini API key rejected [${res.status}]: ${errBody.slice(0, 180)}`);
          continue; // Try next key in pool
        }

        if (res.status === 400) {
          const errBody = await res.text();
          if (errBody.includes('API_KEY_INVALID') || errBody.includes('API key not valid')) {
            keyEntry.invalid = true;
            keyEntry.errors++;
            keyEntry.cooldownUntil = Date.now() + KEY_AUTH_INVALID_COOLDOWN_MS;
            lastError = new Error(`Gemini API key is invalid [400].`);
            continue;
          }
          lastError = new Error(`Gemini API Error (${model}) [400]: ${errBody.slice(0, 220)}`);
          markModelUnhealthy(model);
          break; // Request/model issue, move to next model
        }

        if (res.status === 404) {
          lastError = new Error(`Model ${model} unavailable [404]`);
          markModelUnhealthy(model);
          break;
        }

        if (res.status === 429) {
          const errBody = await res.text();
          keyEntry.rateLimits++;
          keyEntry.errors++;
          keyEntry.cooldownUntil = Date.now() + KEY_RATE_LIMIT_COOLDOWN_MS;
          lastError = new Error(`Gemini rate limit (${model}) [429]: ${errBody.slice(0, 180)}`);

          if (isQuotaExhaustedMessage(errBody)) {
            modelQuotaHits++;
            // If >= 2 keys hit quota errors on the same model, assume project-level quota limit and switch model fast
            if (modelQuotaHits >= Math.min(2, keys.length)) {
              markModelUnhealthy(model, MODEL_COOLDOWN_MS);
              break;
            }
          }
          await sleep(150 * Math.min(kIdx + 1, 3));
          continue; // Switch to next eligible API key
        }

        if (res.status >= 500) {
          const errBody = await res.text();
          keyEntry.errors++;
          lastError = new Error(`Gemini ${model} returned [${res.status}]: ${errBody.slice(0, 180)}`);
          markModelUnhealthy(model);
          await sleep(150);
          break; // Switch to next model
        }

        if (!res.ok) {
          const errBody = await res.text();
          keyEntry.errors++;
          lastError = new Error(`Gemini API Error (${model}) [${res.status}]: ${errBody.slice(0, 220)}`);
          continue;
        }

        const data = await res.json();
        const candidate = data?.candidates?.[0];

        if (!candidate) {
          const blockReason = data?.promptFeedback?.blockReason;
          keyEntry.errors++;
          lastError = new Error(
            blockReason
              ? `Gemini blocked the request (${blockReason}).`
              : `Gemini (${model}) returned no candidate responses.`
          );
          break;
        }

        if (candidate.finishReason === 'SAFETY' || candidate.finishReason === 'RECITATION') {
          keyEntry.errors++;
          lastError = new Error(`Gemini stopped output due to ${candidate.finishReason}.`);
          break;
        }

        const respParts = candidate.content?.parts || [];
        const rawText = respParts
          .filter(p => !p.thought && typeof p.text === 'string')
          .map(p => p.text)
          .join('\n')
          .trim();

        if (!rawText) {
          keyEntry.errors++;
          lastError = new Error(`Gemini (${model}) returned empty text output.`);
          break;
        }

        keyEntry.successes++;
        markModelHealthy(model);
        return useJson ? parseJsonResponse(rawText) : rawText;
      } catch (err) {
        clearTimeout(timer);
        keyEntry.errors++;
        if (err.name === 'AbortError') {
          lastError = new Error(`Gemini request timed out after ${Math.round(timeoutMs / 1000)}s on ${model}.`);
          markModelUnhealthy(model);
          break;
        }
        lastError = err;
        // Network issue on this key/attempt -> try next model cleanly
        markModelUnhealthy(model);
        break;
      }
    }
  }

  throw lastError || new Error('All Gemini models and API keys failed to respond.');
}

/**
 * Call Google Gemini REST API with multi-key rotation, failover, and
 * in-flight singleflight deduplication for identical concurrent requests.
 */
export async function callGemini(options = {}) {
  const canCoalesce = !Array.isArray(options.parts);
  if (!canCoalesce) {
    return executeGeminiCall(options);
  }

  const reqKey = crypto
    .createHash('sha256')
    .update(JSON.stringify({
      sys: options.systemInstruction || '',
      p: options.prompt || '',
      j: Boolean(options.expectJson || options.responseSchema),
      s: options.responseSchema || null
    }))
    .digest('hex');

  if (inFlightRequests.has(reqKey)) {
    return inFlightRequests.get(reqKey);
  }

  const promise = executeGeminiCall(options).finally(() => {
    inFlightRequests.delete(reqKey);
  });
  inFlightRequests.set(reqKey, promise);
  return promise;
}

export default {
  getGeminiApiKey,
  isGeminiConfigured,
  getKeyPoolStatus,
  parseJsonResponse,
  callGemini
};
