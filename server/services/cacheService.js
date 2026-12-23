import crypto from 'crypto';

// ===================================================================
// FLASHIORA — SHA-256 PDF & AI Content Persistent Cache Service
// L1: Fast bounded in-memory Map
// L2: Supabase PostgreSQL (`document_files`, `ai_content_cache`)
//     + Supabase Storage (`study-documents` bucket for original PDFs)
// Gracefully falls back to L1 memory if Supabase cache tables are not
// migrated yet, without breaking any existing feature.
// ===================================================================

export const PROMPT_VERSION = 'v2';

const L1_MAX_ENTRIES = 500;
const L1_TTL_MS = 60 * 60 * 1000; // 1 hour in RAM
const STORAGE_BUCKET = 'study-documents';

const l1FileCache = new Map();
const l1AiCache = new Map();

let supabaseTablesMissingWarned = false;

function getSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  return {
    url,
    serviceKey,
    anonKey,
    isConfigured: Boolean(url && !url.includes('your-project-id') && (serviceKey || anonKey))
  };
}

function getAuthHeaders(authHeader = '', preferService = true) {
  const env = getSupabaseEnv();
  const apiKey = (preferService && env.serviceKey) ? env.serviceKey : env.anonKey;
  const bearer = (preferService && env.serviceKey)
    ? `Bearer ${env.serviceKey}`
    : (authHeader && authHeader.startsWith('Bearer ') ? authHeader : (apiKey ? `Bearer ${apiKey}` : ''));

  const headers = {};
  if (apiKey) headers.apikey = apiKey;
  if (bearer) headers.Authorization = bearer;
  return headers;
}

function hasUserScopedSupabaseAuth(authHeader = '') {
  const env = getSupabaseEnv();
  if (!env.isConfigured) return false;
  return Boolean(env.serviceKey || (authHeader && authHeader.startsWith('Bearer ')));
}

function extractUserIdFromJwt(authHeader = '') {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  try {
    const token = authHeader.slice(7).trim();
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8'));
    return payload?.sub || null;
  } catch {
    return null;
  }
}

export function hashBuffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function hashText(text) {
  return crypto.createHash('sha256').update(String(text || '').trim()).digest('hex');
}

export function buildAiCacheKey({
  userId = 'anon',
  fileHash = '',
  contentType = 'generic',
  settings = {},
  promptVersion = PROMPT_VERSION
}) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ userId, fileHash, contentType, settings, promptVersion }))
    .digest('hex');
}

function setL1(map, key, value) {
  if (map.size >= L1_MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, { value, expiresAt: Date.now() + L1_TTL_MS });
}

function getL1(map, key) {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function resolveUserId(explicitUserId, authHeader) {
  return explicitUserId || extractUserIdFromJwt(authHeader) || null;
}

function noteMissingTableOnce(status, text) {
  if (!supabaseTablesMissingWarned && (status === 404 || /relation .* does not exist|Could not find the table/i.test(text))) {
    supabaseTablesMissingWarned = true;
    console.info('[CacheService] Supabase cache tables not yet migrated (run supabase_cache_migration.sql). Using L1 in-memory cache.');
  }
}

/**
 * Look up an already-processed PDF/text record by (userId, fileHash)
 */
export async function getCachedFileRecord({ userId = null, fileHash, authHeader = '' }) {
  if (!fileHash) return null;
  const uid = resolveUserId(userId, authHeader) || 'anon';
  const l1Key = `${uid}:${fileHash}`;
  const mem = getL1(l1FileCache, l1Key);
  if (mem) return mem;

  if (uid !== 'anon' && hasUserScopedSupabaseAuth(authHeader)) {
    const env = getSupabaseEnv();
    try {
      const url = `${env.url}/rest/v1/document_files?user_id=eq.${encodeURIComponent(uid)}&file_hash=eq.${encodeURIComponent(fileHash)}&limit=1`;
      const res = await fetch(url, {
        headers: { ...getAuthHeaders(authHeader), Accept: 'application/json' }
      });
      if (!res.ok) {
        noteMissingTableOnce(res.status, await res.text());
        return null;
      }
      const rows = await res.json();
      if (Array.isArray(rows) && rows[0]) {
        setL1(l1FileCache, l1Key, rows[0]);
        return rows[0];
      }
    } catch {}
  }
  return null;
}

/**
 * Save extracted PDF/text metadata to L1 + Supabase DB, and archive raw file to Supabase Storage
 */
export async function saveFileRecord({
  userId = null,
  fileHash,
  fileName = 'Document.pdf',
  buffer = null,
  mimeType = 'application/pdf',
  pageCount = 1,
  extractedText = '',
  ocrUsed = false,
  authHeader = ''
}) {
  if (!fileHash || !extractedText) return null;
  const uid = resolveUserId(userId, authHeader) || 'anon';
  const record = {
    user_id: uid,
    file_hash: fileHash,
    file_name: fileName,
    storage_bucket: STORAGE_BUCKET,
    storage_path: null,
    mime_type: mimeType,
    byte_size: buffer ? buffer.length : extractedText.length,
    page_count: pageCount,
    char_count: extractedText.length,
    extracted_text: extractedText,
    ocr_used: Boolean(ocrUsed)
  };

  setL1(l1FileCache, `${uid}:${fileHash}`, record);

  if (uid !== 'anon' && hasUserScopedSupabaseAuth(authHeader)) {
    const env = getSupabaseEnv();

    // 1. Archive original file in Supabase Storage (best-effort)
    if (buffer && buffer.length > 0) {
      const safeName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
      const storagePath = `${uid}/${fileHash}_${safeName}`;
      try {
        const upRes = await fetch(`${env.url}/storage/v1/object/${STORAGE_BUCKET}/${storagePath}`, {
          method: 'POST',
          headers: {
            ...getAuthHeaders(authHeader),
            'Content-Type': mimeType || 'application/pdf',
            'x-upsert': 'true'
          },
          body: buffer
        });
        if (upRes.ok) {
          record.storage_path = storagePath;
        }
      } catch {}
    }

    // 2. Upsert metadata + extracted text into document_files
    try {
      const res = await fetch(`${env.url}/rest/v1/document_files?on_conflict=user_id,file_hash`, {
        method: 'POST',
        headers: {
          ...getAuthHeaders(authHeader),
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=representation'
        },
        body: JSON.stringify([record])
      });
      if (!res.ok) {
        noteMissingTableOnce(res.status, await res.text());
      } else {
        const rows = await res.json().catch(() => null);
        if (Array.isArray(rows) && rows[0]) {
          setL1(l1FileCache, `${uid}:${fileHash}`, rows[0]);
          return rows[0];
        }
      }
    } catch {}
  }

  return record;
}

/**
 * Retrieve cached AI output (L1 memory -> L2 Supabase ai_content_cache)
 */
export async function getCachedAiContent({ userId = null, cacheKey, authHeader = '' }) {
  if (!cacheKey) return null;
  const uid = resolveUserId(userId, authHeader) || 'anon';
  const l1Key = `${uid}:${cacheKey}`;
  const mem = getL1(l1AiCache, l1Key);
  if (mem !== null) return mem;

  if (uid !== 'anon' && hasUserScopedSupabaseAuth(authHeader)) {
    const env = getSupabaseEnv();
    try {
      const url = `${env.url}/rest/v1/ai_content_cache?user_id=eq.${encodeURIComponent(uid)}&cache_key=eq.${encodeURIComponent(cacheKey)}&limit=1`;
      const res = await fetch(url, {
        headers: { ...getAuthHeaders(authHeader), Accept: 'application/json' }
      });
      if (!res.ok) {
        noteMissingTableOnce(res.status, await res.text());
        return null;
      }
      const rows = await res.json();
      if (Array.isArray(rows) && rows[0] && rows[0].payload_json !== undefined) {
        setL1(l1AiCache, l1Key, rows[0].payload_json);
        return rows[0].payload_json;
      }
    } catch {}
  }

  return null;
}

/**
 * Store generated AI output into L1 + Supabase ai_content_cache
 */
export async function saveAiContent({
  userId = null,
  fileHash,
  contentType,
  cacheKey,
  settings = {},
  promptVersion = PROMPT_VERSION,
  payload,
  authHeader = ''
}) {
  if (!cacheKey || payload === undefined || payload === null) return;
  const uid = resolveUserId(userId, authHeader) || 'anon';
  setL1(l1AiCache, `${uid}:${cacheKey}`, payload);

  if (uid !== 'anon' && hasUserScopedSupabaseAuth(authHeader)) {
    const env = getSupabaseEnv();
    try {
      const res = await fetch(`${env.url}/rest/v1/ai_content_cache?on_conflict=user_id,cache_key`, {
        method: 'POST',
        headers: {
          ...getAuthHeaders(authHeader),
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify([{
          user_id: uid,
          file_hash: fileHash || 'unknown',
          content_type: contentType,
          cache_key: cacheKey,
          settings_json: settings,
          prompt_version: promptVersion,
          payload_json: payload,
          updated_at: new Date().toISOString()
        }])
      });
      if (!res.ok) {
        noteMissingTableOnce(res.status, await res.text());
      }
    } catch {}
  }
}

export default {
  PROMPT_VERSION,
  hashBuffer,
  hashText,
  buildAiCacheKey,
  getCachedFileRecord,
  saveFileRecord,
  getCachedAiContent,
  saveAiContent
};
