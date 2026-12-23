/**
 * ===================================================================
 * FLASHIORA — SUPABASE CLOUD DATABASE CLIENT & ORM ADAPTER
 * Centralized Database Provider for ExpOutput, ResultCard, SM2Engine,
 * BattlePodium, and Authentication
 * ===================================================================
 */

(function () {
  'use strict';

  // State
  let supabase = null;
  let isReady = false;
  let currentAuthUser = null;
  const readyCallbacks = [];

  // Public project credentials for instant zero-latency initialization
  const FALLBACK_SUPABASE_URL = 'https://vrsxsjosttqznktmvagm.supabase.co';
  const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_okHs2lRCLEy5mKU71IBHfg_4Q2nn0RX';

  function setupAuthListener(client) {
    if (!client) return;
    client.auth.onAuthStateChange(async (event, session) => {
      currentAuthUser = session?.user || null;
      let userData = null;
      if (session?.user) {
        const u = session.user;
        const displayName = u.user_metadata?.full_name || u.user_metadata?.name || u.user_metadata?.given_name || u.user_metadata?.username || u.email?.split('@')[0] || 'User';
        userData = {
          id: u.id,
          name: displayName,
          email: u.email,
          initials: displayName.slice(0, 2).toUpperCase(),
          loggedIn: true,
          loginAt: Date.now()
        };
        localStorage.setItem('flashiora_user', JSON.stringify(userData));

        // Upsert profile record
        try {
          await client.from('profiles').upsert({
            id: u.id,
            username: displayName,
            email: u.email || ''
          });
        } catch (e) {
          // Non-critical profile upsert
        }
      } else if (event === 'SIGNED_OUT') {
        localStorage.removeItem('flashiora_user');
      }
      if (window.FlashioraAuth && typeof window.FlashioraAuth.updateNavbar === 'function') {
        window.FlashioraAuth.updateNavbar();
      }
      window.dispatchEvent(new CustomEvent('flashiora:user-changed', { detail: userData }));
    });
  }

  function createSupabaseInstance(url, key) {
    if (window.supabase && typeof window.supabase.createClient === 'function') {
      supabase = window.supabase.createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true
        }
      });
      setupAuthListener(supabase);
      isReady = true;

      // Check current session
      supabase.auth.getSession().then(({ data: { session } }) => {
        currentAuthUser = session?.user || null;
      }).catch(() => {});

      return supabase;
    }
    return null;
  }

  /**
   * Initialize Supabase Client dynamically from Server Config or Environment
   */
  async function init() {
    // 1. Immediately create instance using public credentials so UI clicks never fail
    createSupabaseInstance(FALLBACK_SUPABASE_URL, FALLBACK_SUPABASE_ANON_KEY);

    try {
      // 2. Fetch public credentials from /api/config if online
      const res = await fetch('/api/config');
      if (res.ok) {
        const config = await res.json();
        const url = config.supabaseUrl;
        const key = config.supabaseAnonKey;

        if (url && key && !url.includes('your-project-id')) {
          if (url !== FALLBACK_SUPABASE_URL || key !== FALLBACK_SUPABASE_ANON_KEY) {
            createSupabaseInstance(url, key);
          }
        }
      }
    } catch (err) {
      // Fallback instance already active
    } finally {
      // Flush callbacks
      readyCallbacks.forEach(cb => {
        try { cb(supabase); } catch (e) { console.error(e); }
      });
      readyCallbacks.length = 0;
    }
  }

  function onReady(cb) {
    if (isReady && supabase) {
      cb(supabase);
    } else {
      readyCallbacks.push(cb);
    }
  }

  function getClient() {
    if (!supabase) {
      createSupabaseInstance(FALLBACK_SUPABASE_URL, FALLBACK_SUPABASE_ANON_KEY);
    }
    return supabase;
  }

  /**
   * Helper: Ensure Supabase client is connected
   */
  function assertClient() {
    if (!supabase) {
      createSupabaseInstance(FALLBACK_SUPABASE_URL, FALLBACK_SUPABASE_ANON_KEY);
    }
    if (!supabase) {
      throw new Error('Supabase library could not be loaded from CDN. Please check your internet connection.');
    }
    return supabase;
  }

  /**
   * Local YYYY-MM-DD date string (matches SM2Engine.getTodayString timezone)
   */
  function getLocalDateString(date = new Date()) {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Helper: Get current authenticated user ID reliably via active session first
   */
  async function getUserId() {
    if (supabase) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user?.id) return session.user.id;
      } catch (e) {
        // Fallback to getUser
      }
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.id) return user.id;
      } catch (e) {
        // Fallback to local profile
      }
    }
    const local = window.FlashioraAuth?.getUser();
    if (local?.id) return local.id;
    return null;
  }

  /**
   * Ensure a profiles row exists before inserting foreign-keyed rows
   */
  async function ensureProfileRow(client, userId) {
    if (!client || !userId) return;
    try {
      const localUser = window.FlashioraAuth?.getUser();
      await client.from('profiles').upsert({
        id: userId,
        username: localUser?.name || 'Scholar',
        email: localUser?.email || ''
      }, { onConflict: 'id' });
    } catch (e) {
      // Non-fatal if profile already exists
    }
  }

  // ==============================================================
  // 1. AUTHENTICATION SERVICE (Supabase Auth)
  // ==============================================================
  const AuthService = {
    async signUp(email, password, username) {
      const client = assertClient();
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: { username }
        }
      });
      if (error) throw error;

      if (data.user) {
        currentAuthUser = data.user;
        // Upsert profile record
        await client.from('profiles').upsert({
          id: data.user.id,
          username: username || email.split('@')[0],
          email: email
        });
      }
      return data;
    },

    async signIn(email, password) {
      const client = assertClient();
      const { data, error } = await client.auth.signInWithPassword({
        email,
        password
      });
      if (error) throw error;
      currentAuthUser = data.user;
      return data;
    },

    async signInWithGoogle() {
      const client = assertClient();
      // Ensure redirect lands on index.html
      const currentPath = window.location.pathname;
      const basePath = currentPath.substring(0, currentPath.lastIndexOf('/') + 1);
      const redirectUrl = window.location.origin + basePath + 'index.html';

      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl
        }
      });
      if (error) throw error;
      return data;
    },

    async signOut() {
      if (supabase) {
        await supabase.auth.signOut();
      }
      currentAuthUser = null;
    },

    async getUser() {
      if (!supabase) return null;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) return session.user;
      } catch (e) {
        // Fallback to getUser
      }
      const { data: { user } } = await supabase.auth.getUser();
      return user;
    }
  };

  // ==============================================================
  // 2. EXPOUTPUT SERVICE (Document Explainer & Reader Persistence)
  // ==============================================================
  const ExpOutputService = {
    /**
     * Save generated explanation in Supabase
     */
    async saveOutput({ documentTitle, language, style, contentHtml, deckId = null }) {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) throw new Error('User must be signed in to save explanation outputs.');

      const { data, error } = await client
        .from('generated_outputs')
        .insert([{
          user_id: userId,
          deck_id: deckId,
          document_title: documentTitle,
          language,
          style,
          content_html: contentHtml
        }])
        .select()
        .single();

      if (error) throw error;
      return data;
    },

    /**
     * Retrieve user's saved outputs
     */
    async getOutputs(limit = 20) {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) return [];

      const { data, error } = await client
        .from('generated_outputs')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return data || [];
    },

    /**
     * Update saved explanation content
     */
    async updateOutput(id, { contentHtml }) {
      const client = assertClient();
      const userId = await getUserId();

      const { data, error } = await client
        .from('generated_outputs')
        .update({
          content_html: contentHtml,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();

      if (error) throw error;
      return data;
    },

    /**
     * Delete saved explanation
     */
    async deleteOutput(id) {
      const client = assertClient();
      const userId = await getUserId();

      const { error } = await client
        .from('generated_outputs')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);

      if (error) throw error;
      return true;
    }
  };

  // ==============================================================
  // 3. RESULTCARD SERVICE (Quiz Runner Result Cards & AI Diagnostics)
  // ==============================================================
  const ResultCardService = {
    /**
     * Save Quiz Result Card in Supabase
     */
    async saveResultCard({ quizTitle, totalQuestions, score, percentage, statusTitle, summaryText, questionsPayload, deckId = null }) {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) throw new Error('User must be signed in to save quiz results.');

      await ensureProfileRow(client, userId);

      const { data, error } = await client
        .from('result_cards')
        .insert([{
          user_id: userId,
          deck_id: deckId || null,
          quiz_title: quizTitle,
          total_questions: totalQuestions,
          score,
          percentage,
          status_title: statusTitle,
          summary_text: summaryText,
          questions_payload: questionsPayload
        }])
        .select()
        .single();

      if (error) throw error;

      // Keep learning_progress activity timestamp synced
      try {
        await client.from('learning_progress').upsert({
          user_id: userId,
          last_activity_date: getLocalDateString(),
          updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' });
      } catch (lpErr) {
        // Non-critical
      }

      return data;
    },

    /**
     * Fetch user's saved result cards
     */
    async getResultCards(limit = 20) {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) return [];

      const { data, error } = await client
        .from('result_cards')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return data || [];
    },

    /**
     * Fetch single result card by ID
     */
    async getResultCardById(id) {
      const client = assertClient();
      const { data, error } = await client
        .from('result_cards')
        .select('*')
        .eq('id', id)
        .single();

      if (error) throw error;
      return data;
    },

    /**
     * Delete result card
     */
    async deleteResultCard(id) {
      const client = assertClient();
      const userId = await getUserId();

      const { error } = await client
        .from('result_cards')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);

      if (error) throw error;
      return true;
    }
  };

  // ==============================================================
  // 4. SM2ENGINE SERVICE (Decks, Flashcards & Spaced Repetition)
  // ==============================================================
  const SM2Service = {
    /**
     * Fetch all user decks from Supabase
     */
    async getDecks() {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) return [];

      const { data, error } = await client
        .from('decks')
        .select(`
          *,
          flashcards (*)
        `)
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data || [];
    },

    /**
     * Create a new deck in Supabase
     */
    async createDeck({ title, subject = 'General', description = '', sourceFileName = '', charCount = 0, pageCount = 1, rawText = '' }) {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) throw new Error('User must be signed in to create decks.');

      // Ensure profile row exists (for users who signed up before trigger setup)
      const localUser = window.FlashioraAuth?.getUser();
      await client.from('profiles').upsert({
        id: userId,
        username: localUser?.name || 'Scholar',
        email: localUser?.email || ''
      }, { onConflict: 'id' });

      const { data, error } = await client
        .from('decks')
        .insert([{
          user_id: userId,
          title,
          subject,
          description,
          source_file_name: sourceFileName,
          char_count: charCount,
          page_count: pageCount,
          raw_text: rawText
        }])
        .select()
        .single();

      if (error) throw error;
      return data;
    },

    /**
     * Delete deck from Supabase
     */
    async deleteDeck(deckId) {
      const client = assertClient();
      const userId = await getUserId();

      const { error } = await client
        .from('decks')
        .delete()
        .eq('id', deckId)
        .eq('user_id', userId);

      if (error) throw error;
      return true;
    },

    /**
     * Fetch flashcards for a deck (or all cards)
     */
    async getFlashcards(deckId = null, filter = 'all') {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) return [];

      let query = client
        .from('flashcards')
        .select('*')
        .eq('user_id', userId);

      if (deckId) {
        query = query.eq('deck_id', deckId);
      }

      if (filter === 'due') {
        const todayStr = getLocalDateString();
        query = query.lte('next_review_date', todayStr);
      }

      const { data, error } = await query.order('created_at', { ascending: true });
      if (error) throw error;
      return data || [];
    },

    /**
     * Create a new flashcard
     */
    async createFlashcard({ deckId, question, expectedAnswer, hint = '' }) {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) throw new Error('User must be signed in to create flashcards.');

      const { data, error } = await client
        .from('flashcards')
        .insert([{
          deck_id: deckId,
          user_id: userId,
          question,
          expected_answer: expectedAnswer,
          hint,
          easiness_factor: 2.50,
          repetitions: 0,
          interval_days: 0,
          next_review_date: getLocalDateString()
        }])
        .select()
        .single();

      if (error) throw error;
      return data;
    },

    /**
     * Batch-create multiple flashcards in one DB roundtrip
     */
    async createFlashcardsBatch(deckId, cards) {
      if (!Array.isArray(cards) || cards.length === 0) return [];
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) throw new Error('User must be signed in to create flashcards.');

      const todayStr = getLocalDateString();
      const rows = cards.map(c => ({
        deck_id: deckId,
        user_id: userId,
        question: c.question,
        expected_answer: c.expectedAnswer || c.expected_answer,
        hint: c.hint || '',
        easiness_factor: 2.50,
        repetitions: 0,
        interval_days: 0,
        next_review_date: todayStr
      }));

      const { data, error } = await client
        .from('flashcards')
        .insert(rows)
        .select();

      if (error) throw error;
      return data || [];
    },

    /**
     * Save SM-2 review progress update & sync learning_progress
     */
    async saveCardReview({ cardId, userAnswer = '', qualityScore, semanticScore, grade, feedback, easinessFactor, repetitions, intervalDays, nextReviewDate }) {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) throw new Error('User must be signed in to record review progress.');

      const todayStr = getLocalDateString();

      // 1. Update card row in flashcards table
      const { data: updatedCard, error: cardError } = await client
        .from('flashcards')
        .update({
          easiness_factor: easinessFactor,
          repetitions: repetitions,
          interval_days: intervalDays,
          next_review_date: nextReviewDate,
          last_reviewed_date: todayStr,
          updated_at: new Date().toISOString()
        })
        .eq('id', cardId)
        .eq('user_id', userId)
        .select()
        .single();

      if (cardError) throw cardError;

      // 2. Insert into review_history table
      const { error: histError } = await client
        .from('review_history')
        .insert([{
          card_id: cardId,
          user_id: userId,
          user_answer: userAnswer || '',
          quality_score: qualityScore,
          semantic_score: semanticScore,
          grade: grade,
          feedback: feedback
        }]);

      if (histError) console.warn('Could not record review history:', histError);

      // 3. Synchronize learning_progress aggregate metrics
      try {
        const [{ data: allCards }, { count: reviewCount }] = await Promise.all([
          client.from('flashcards').select('repetitions, next_review_date').eq('user_id', userId),
          client.from('review_history').select('id', { count: 'exact', head: true }).eq('user_id', userId)
        ]);

        const masteredCount = (allCards || []).filter(c => (c.repetitions || 0) >= 2).length;
        const dueTodayCount = (allCards || []).filter(c => !c.next_review_date || c.next_review_date <= todayStr).length;

        await client.from('learning_progress').upsert({
          user_id: userId,
          cards_mastered: masteredCount,
          cards_due_today: dueTodayCount,
          total_reviews: reviewCount || 0,
          last_activity_date: todayStr,
          updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' });
      } catch (lpErr) {
        console.warn('Could not sync learning_progress:', lpErr);
      }

      return updatedCard;
    },

    /**
     * Fetch user's persistent learning progress
     */
    async getLearningProgress() {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) return null;

      const { data, error } = await client
        .from('learning_progress')
        .select('*')
        .eq('user_id', userId)
        .single();

      if (error && error.code !== 'PGRST116') throw error;
      return data;
    }
  };

  // ==============================================================
  // 5. BATTLEPODIUM SERVICE (1v1 Match Records & Global Leaderboard)
  // ==============================================================
  const BattlePodiumService = {
    /**
     * Save completed match record cleanly (avoiding duplicate session rows from both clients)
     */
    async saveBattleRecord({
      roomCode,
      subject,
      role = 'host',
      hostId = null,
      guestId = null,
      hostName,
      guestName,
      hostScore,
      guestScore,
      winnerName,
      totalRounds = 4,
      matchData = {}
    }) {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) {
        throw new Error('Sign in to save battle records to Supabase.');
      }
      await ensureProfileRow(client, userId);

      // Avoid duplicate battle_sessions inserts if opponent already wrote the same room_code recently
      const cutoffIso = new Date(Date.now() - 120 * 1000).toISOString();
      const { data: recentRows } = await client
        .from('battle_sessions')
        .select('id, host_id, guest_id')
        .eq('room_code', roomCode)
        .gte('created_at', cutoffIso)
        .limit(1);

      if (recentRows && recentRows.length > 0) {
        return recentRows[0];
      }

      const resolvedHostId = hostId || (role === 'host' ? userId : null);
      const resolvedGuestId = guestId || (role === 'guest' ? userId : null);

      const { data, error } = await client
        .from('battle_sessions')
        .insert([{
          room_code: roomCode,
          subject,
          host_id: resolvedHostId,
          guest_id: resolvedGuestId,
          host_name: hostName,
          guest_name: guestName,
          host_score: Number(hostScore) || 0,
          guest_score: Number(guestScore) || 0,
          winner_name: winnerName,
          total_rounds: Number(totalRounds) || 4,
          match_data: matchData
        }])
        .select()
        .single();

      if (error) throw error;
      return data;
    },

    /**
     * Fetch dynamic global leaderboard ordered by total points then wins
     */
    async getLeaderboard(limit = 25) {
      const client = assertClient();
      const { data, error } = await client
        .from('leaderboard')
        .select('user_id, username, total_points, matches_played, matches_won, win_rate, rank_title, updated_at')
        .order('total_points', { ascending: false })
        .order('matches_won', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return data || [];
    },

    /**
     * Update authenticated user's points, wins, matches played, and win rate on leaderboard
     */
    async updateUserPoints(pointsEarned, didWin = false, options = {}) {
      const client = assertClient();
      const userId = await getUserId();
      if (!userId) {
        throw new Error('Sign in required to update leaderboard statistics.');
      }
      await ensureProfileRow(client, userId);

      const { data: current, error: fetchErr } = await client
        .from('leaderboard')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (fetchErr && fetchErr.code !== 'PGRST116') throw fetchErr;

      const earned = Math.max(0, Math.round(Number(pointsEarned) || 0));
      const newPoints = (Number(current?.total_points) || 0) + earned;
      const newMatches = (Number(current?.matches_played) || 0) + 1;
      const newWins = (Number(current?.matches_won) || 0) + (didWin ? 1 : 0);
      const newWinRate = newMatches > 0 ? Math.round((newWins / newMatches) * 100) : 0;
      const rankTitle = newPoints >= 10000
        ? 'Grandmaster'
        : newPoints >= 5000
          ? 'Champion'
          : newPoints >= 2000
            ? 'Scholar'
            : 'Contender';

      const resolvedName = (options.playerName && String(options.playerName).trim())
        || current?.username
        || window.FlashioraAuth?.getUser()?.name
        || 'Scholar';

      const { data, error } = await client
        .from('leaderboard')
        .upsert({
          user_id: userId,
          username: resolvedName,
          total_points: newPoints,
          matches_played: newMatches,
          matches_won: newWins,
          win_rate: newWinRate,
          rank_title: rankTitle,
          updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' })
        .select()
        .single();

      if (error) throw error;
      return data;
    }
  };

  // Start initialization
  init();

  // Export to Global
  async function getAuthHeaders() {
    const headers = {};
    if (supabase) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
        if (session?.user?.id) headers['X-User-Id'] = session.user.id;
      } catch {}
    }
    if (!headers['X-User-Id']) {
      const local = window.FlashioraAuth?.getUser();
      if (local?.id) headers['X-User-Id'] = local.id;
    }
    return headers;
  }

  window.FlashioraSupabase = {
    init,
    onReady,
    getClient,
    getUserId,
    getAuthHeaders,
    isReady: () => isReady && Boolean(supabase),
    Auth: AuthService,
    ExpOutput: ExpOutputService,
    ResultCard: ResultCardService,
    SM2Engine: SM2Service,
    BattlePodium: BattlePodiumService
  };
})();
