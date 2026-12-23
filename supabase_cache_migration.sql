-- ===================================================================
-- FLASHIORA — Supabase Storage & AI Content Cache Migration
-- Run this once in Supabase SQL Editor (safe & idempotent).
-- Enables SHA-256 PDF deduplication, original PDF Storage archiving,
-- and persistent caching for quizzes, flashcards, explanations, & Q&A.
-- ===================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- -------------------------------------------------------------
-- 1. DOCUMENT_FILES (SHA-256 deduplicated PDF/text records)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.document_files (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_hash VARCHAR(64) NOT NULL,
  file_name TEXT NOT NULL,
  storage_bucket TEXT DEFAULT 'study-documents',
  storage_path TEXT,
  mime_type TEXT DEFAULT 'application/pdf',
  byte_size INTEGER DEFAULT 0,
  page_count INTEGER DEFAULT 1,
  char_count INTEGER DEFAULT 0,
  extracted_text TEXT NOT NULL,
  ocr_used BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, file_hash)
);

-- -------------------------------------------------------------
-- 2. AI_CONTENT_CACHE (Persistent AI outputs per user/file/settings)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_content_cache (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_hash VARCHAR(64) NOT NULL,
  content_type TEXT NOT NULL, -- 'flashcards' | 'quiz' | 'explanation' | 'qa' | 'topics' | 'battle_quiz'
  cache_key VARCHAR(64) NOT NULL,
  settings_json JSONB DEFAULT '{}'::jsonb,
  prompt_version VARCHAR(16) DEFAULT 'v1',
  payload_json JSONB NOT NULL,
  hit_count INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, cache_key)
);

CREATE INDEX IF NOT EXISTS idx_doc_files_user_hash ON public.document_files(user_id, file_hash);
CREATE INDEX IF NOT EXISTS idx_ai_cache_user_key ON public.ai_content_cache(user_id, cache_key);
CREATE INDEX IF NOT EXISTS idx_ai_cache_user_file_type ON public.ai_content_cache(user_id, file_hash, content_type);

-- Enable Row Level Security (RLS)
ALTER TABLE public.document_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_content_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own document files" ON public.document_files;
CREATE POLICY "Users can view own document files" ON public.document_files
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own document files" ON public.document_files;
CREATE POLICY "Users can insert own document files" ON public.document_files
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own document files" ON public.document_files;
CREATE POLICY "Users can update own document files" ON public.document_files
  FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own document files" ON public.document_files;
CREATE POLICY "Users can delete own document files" ON public.document_files
  FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own AI cache" ON public.ai_content_cache;
CREATE POLICY "Users can view own AI cache" ON public.ai_content_cache
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own AI cache" ON public.ai_content_cache;
CREATE POLICY "Users can insert own AI cache" ON public.ai_content_cache
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own AI cache" ON public.ai_content_cache;
CREATE POLICY "Users can update own AI cache" ON public.ai_content_cache
  FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own AI cache" ON public.ai_content_cache;
CREATE POLICY "Users can delete own AI cache" ON public.ai_content_cache
  FOR DELETE USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_files TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_content_cache TO authenticated;

INSERT INTO storage.buckets (id, name, public)
VALUES ('study-documents', 'study-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users upload own study documents" ON storage.objects;
CREATE POLICY "Users upload own study documents" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'study-documents' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users read own study documents" ON storage.objects;
CREATE POLICY "Users read own study documents" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'study-documents' AND (storage.foldername(name))[1] = auth.uid()::text);
