-- ===================================================================
-- FLASHIORA — SUPABASE CLUSTER DATABASE SCHEMA MIGRATION
-- Production Schema for Cloud Persistence, Spaced Repetition, and 1v1 Battle
-- ===================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- -------------------------------------------------------------
-- 1. PROFILES (Associated with Supabase auth.users)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  email TEXT NOT NULL,
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 2. DECKS (User-uploaded lecture PDFs & study collections)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.decks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subject TEXT DEFAULT 'General',
  description TEXT,
  source_file_name TEXT,
  char_count INTEGER DEFAULT 0,
  page_count INTEGER DEFAULT 1,
  raw_text TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 3. FLASHCARDS (Tracked by SM-2 Spaced Repetition Engine)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.flashcards (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  deck_id UUID NOT NULL REFERENCES public.decks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  expected_answer TEXT NOT NULL,
  hint TEXT,
  easiness_factor REAL DEFAULT 2.50,
  repetitions INTEGER DEFAULT 0,
  interval_days INTEGER DEFAULT 0,
  next_review_date DATE DEFAULT CURRENT_DATE,
  last_reviewed_date DATE,
  consecutive_failures INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 4. REVIEW_HISTORY (SM-2 active recall evaluation log)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.review_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  card_id UUID NOT NULL REFERENCES public.flashcards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_answer TEXT,
  quality_score INTEGER NOT NULL CHECK (quality_score BETWEEN 0 AND 5),
  semantic_score INTEGER DEFAULT 0,
  grade TEXT NOT NULL, -- 'correct', 'partially_correct', 'incorrect'
  feedback TEXT,
  reviewed_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 5. LEARNING_PROGRESS (Persistent metrics & daily streak)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.learning_progress (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  cards_mastered INTEGER DEFAULT 0,
  cards_due_today INTEGER DEFAULT 0,
  current_streak INTEGER DEFAULT 0,
  longest_streak INTEGER DEFAULT 0,
  total_reviews INTEGER DEFAULT 0,
  last_activity_date DATE DEFAULT CURRENT_DATE,
  activity_log JSONB DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 6. RESULT_CARDS (MCQ Quiz Result Cards & AI Diagnostics)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.result_cards (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  deck_id UUID REFERENCES public.decks(id) ON DELETE SET NULL,
  quiz_title TEXT NOT NULL,
  total_questions INTEGER NOT NULL,
  score INTEGER NOT NULL,
  percentage REAL NOT NULL,
  status_title TEXT,
  summary_text TEXT,
  questions_payload JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 7. GENERATED_OUTPUTS (ExpOutput: Multi-Language Document Explainer)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.generated_outputs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  deck_id UUID REFERENCES public.decks(id) ON DELETE SET NULL,
  document_title TEXT NOT NULL,
  language TEXT NOT NULL, -- 'en', 'ur'
  style TEXT NOT NULL,    -- 'eli5', 'summary', 'cheat', 'detailed'
  content_html TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 8. BATTLE_SESSIONS (1v1 Multiplayer Match Records)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.battle_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  room_code VARCHAR(10) NOT NULL,
  subject TEXT NOT NULL,
  host_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  guest_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  host_name TEXT NOT NULL,
  guest_name TEXT NOT NULL,
  host_score INTEGER DEFAULT 0,
  guest_score INTEGER DEFAULT 0,
  winner_name TEXT,
  total_rounds INTEGER DEFAULT 4,
  match_data JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------
-- 9. LEADERBOARD (BattlePodium Dynamic Global Rankings)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leaderboard (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  total_points INTEGER DEFAULT 0,
  matches_played INTEGER DEFAULT 0,
  matches_won INTEGER DEFAULT 0,
  win_rate REAL DEFAULT 0.0,
  rank_title TEXT DEFAULT 'Scholar',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- INDEXES FOR QUERY OPTIMIZATION
-- =============================================================
CREATE INDEX IF NOT EXISTS idx_decks_user ON public.decks(user_id);
CREATE INDEX IF NOT EXISTS idx_flashcards_deck ON public.flashcards(deck_id);
CREATE INDEX IF NOT EXISTS idx_flashcards_user_due ON public.flashcards(user_id, next_review_date);
CREATE INDEX IF NOT EXISTS idx_history_user ON public.review_history(user_id);
CREATE INDEX IF NOT EXISTS idx_result_cards_user ON public.result_cards(user_id);
CREATE INDEX IF NOT EXISTS idx_outputs_user ON public.generated_outputs(user_id);
CREATE INDEX IF NOT EXISTS idx_leaderboard_points ON public.leaderboard(total_points DESC);
CREATE INDEX IF NOT EXISTS idx_battle_room ON public.battle_sessions(room_code);

-- =============================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =============================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flashcards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.result_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generated_outputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.battle_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leaderboard ENABLE ROW LEVEL SECURITY;

-- Profiles: Public can read basic profile; users can update own profile
CREATE POLICY "Public profiles are viewable by everyone" ON public.profiles
  FOR SELECT USING (true);
CREATE POLICY "Users can insert their own profile" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE USING (auth.uid() = id);

-- Decks: User owns their decks
CREATE POLICY "Users can view own decks" ON public.decks
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own decks" ON public.decks
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own decks" ON public.decks
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own decks" ON public.decks
  FOR DELETE USING (auth.uid() = user_id);

-- Flashcards: User owns their flashcards
CREATE POLICY "Users can view own flashcards" ON public.flashcards
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own flashcards" ON public.flashcards
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own flashcards" ON public.flashcards
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own flashcards" ON public.flashcards
  FOR DELETE USING (auth.uid() = user_id);

-- Review History: User owns their history
CREATE POLICY "Users can view own review history" ON public.review_history
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own review history" ON public.review_history
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Learning Progress: User owns their progress
CREATE POLICY "Users can view own learning progress" ON public.learning_progress
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert/update own learning progress" ON public.learning_progress
  FOR ALL USING (auth.uid() = user_id);

-- Result Cards: User owns their result cards
CREATE POLICY "Users can view own result cards" ON public.result_cards
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own result cards" ON public.result_cards
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own result cards" ON public.result_cards
  FOR DELETE USING (auth.uid() = user_id);

-- Generated Outputs (ExpOutput): User owns their explanations
CREATE POLICY "Users can view own generated outputs" ON public.generated_outputs
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own generated outputs" ON public.generated_outputs
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own generated outputs" ON public.generated_outputs
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own generated outputs" ON public.generated_outputs
  FOR DELETE USING (auth.uid() = user_id);

-- Battle Sessions: All authenticated users can read/insert
CREATE POLICY "Anyone can view battle sessions" ON public.battle_sessions
  FOR SELECT USING (true);
CREATE POLICY "Authenticated users can insert battle sessions" ON public.battle_sessions
  FOR INSERT WITH CHECK (true);

-- Leaderboard: Public read; authenticated users can update own ranking
CREATE POLICY "Leaderboard viewable by everyone" ON public.leaderboard
  FOR SELECT USING (true);
CREATE POLICY "Users can insert own leaderboard entry" ON public.leaderboard
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own leaderboard entry" ON public.leaderboard
  FOR UPDATE USING (auth.uid() = user_id);

-- Trigger to create a profile automatically on auth.users sign up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, username, email)
  VALUES (new.id, COALESCE(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)), new.email)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.learning_progress (user_id)
  VALUES (new.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.leaderboard (user_id, username)
  VALUES (new.id, COALESCE(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)))
  ON CONFLICT (user_id) DO NOTHING;

  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- =============================================================
-- TABLE & SCHEMA GRANTS FOR SUPABASE API ROLES (anon, authenticated)
-- Required so RLS policies can evaluate instead of throwing "permission denied for table"
-- =============================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO anon, authenticated;
