/**
 * ===================================================================
 * FLASHIORA — Active Recall Flashcard System & SM-2 Spaced Repetition
 * Phase 3: Interactive Deck Manager, Semantic Grader, SM-2 Scheduler
 * ===================================================================
 */

(function () {
  'use strict';

  // Storage Keys
  const DECKS_STORAGE_KEY = 'flashiora_flashcard_decks';
  const ACTIVE_DECK_KEY = 'flashiora_active_deck_id';

  // No hardcoded starter decks — users study from their own uploaded documents
  const SEED_DECKS = [];

  // Application State
  const state = {
    decks: [],
    activeDeckId: null,
    activeFilter: 'all', // 'due' or 'all'
    activeCards: [],
    currentIndex: 0,
    selectedCardCount: 3, // how many cards to study this session
    isGrading: false,
    isGeneratingCards: false,
    sessionRated: {}, // tracks which cards have been SM-2 rated this session
    sessionStats: {
      reviewedCount: 0,
      correctCount: 0,
      partialCount: 0,
      againCount: 0
    }
  };

  // DOM Elements Cache
  const el = {};

  function initElements() {
    el.deckSelect = document.getElementById('deck-selector');
    el.deckTitle = document.getElementById('deck-title-display');
    el.cardCounter = document.getElementById('card-counter');
    el.progressBar = document.getElementById('deck-progress-bar');
    el.studyCard = document.getElementById('study-card');
    el.cardQuestionText = document.getElementById('card-question-text');
    el.cardHintText = document.getElementById('card-hint-text');
    el.hintToggleBtn = document.getElementById('btn-toggle-hint');
    el.userAnswerInput = document.getElementById('user-answer-input');
    el.btnCheckAndFlip = document.getElementById('btn-check-and-flip');
    el.btnFlipToggle = document.getElementById('btn-flip-toggle');
    el.btnPrevCard = document.getElementById('btn-prev-card');
    el.btnNextCard = document.getElementById('btn-next-card');
    el.btnDoneSession = document.getElementById('btn-done-session');
    el.qCountBtns = document.querySelectorAll('.q-count-btn');

    // Back face display
    el.aiEvalBanner = document.getElementById('ai-eval-banner');
    el.aiEvalIcon = document.getElementById('ai-eval-icon');
    el.aiEvalStatus = document.getElementById('ai-eval-status');
    el.aiEvalScore = document.getElementById('ai-eval-score');
    el.displayUserAnswer = document.getElementById('display-user-answer');
    el.displayExpectedAnswer = document.getElementById('display-expected-answer');
    el.displayAiCritique = document.getElementById('display-ai-critique');
    el.sm2ButtonsRow = document.getElementById('sm2-buttons-row');

    // Filter tabs & Deck Stats
    el.tabDueToday = document.getElementById('tab-due-today');
    el.tabAllCards = document.getElementById('tab-all-cards');
    el.statDueCount = document.getElementById('stat-due-count');
    el.statTotalCount = document.getElementById('stat-total-count');
    el.statMasteryPct = document.getElementById('stat-mastery-pct');

    // Empty/completion card view
    el.deckCompletionCard = document.getElementById('deck-completion-card');
    el.flashcardScene = document.getElementById('flashcard-scene-container');
    el.navControls = document.getElementById('flashcards-nav-controls');
    el.supabaseCloudBadge = document.getElementById('supabase-cloud-badge');
  }

  /**
   * Load Decks from Supabase Cloud Database (Module C: SM2Engine)
   */
  async function loadDecks() {
    if (el.supabaseCloudBadge) {
      el.supabaseCloudBadge.textContent = '☁️ Connecting to Supabase...';
      el.supabaseCloudBadge.style.background = 'rgba(99, 102, 241, 0.15)';
      el.supabaseCloudBadge.style.color = 'var(--primary-color)';
    }

    if (!window.FlashioraSupabase || !window.FlashioraSupabase.SM2Engine) {
      state.decks = [];
      state.activeDeckId = null;
      return;
    }

    try {
      const user = await window.FlashioraSupabase.Auth.getUser();

      if (!user) {
        if (el.supabaseCloudBadge) {
          el.supabaseCloudBadge.textContent = '⚠️ Sign in to load your uploaded decks';
          el.supabaseCloudBadge.style.background = 'rgba(239, 68, 68, 0.12)';
          el.supabaseCloudBadge.style.color = '#ef4444';
        }
        state.decks = [];
        state.activeDeckId = null;
        return;
      }

      // Fetch decks with their cards from Supabase
      const dbDecks = await window.FlashioraSupabase.SM2Engine.getDecks();

      if (dbDecks && dbDecks.length > 0) {
        state.decks = dbDecks.map(d => ({
          id: d.id,
          title: d.title,
          subject: d.subject || 'General',
          description: d.description || '',
          rawText: d.raw_text || '',
          cards: (d.flashcards || []).map(c => ({
            id: c.id,
            deckId: c.deck_id,
            question: c.question,
            expectedAnswer: c.expected_answer,
            hint: c.hint,
            easinessFactor: parseFloat(c.easiness_factor) || 2.5,
            repetitions: parseInt(c.repetitions, 10) || 0,
            intervalDays: parseInt(c.interval_days, 10) || 0,
            nextReviewDate: c.next_review_date || SM2Engine.getTodayString(),
            lastReviewedDate: c.last_reviewed_date
          }))
        }));

        if (el.supabaseCloudBadge) {
          el.supabaseCloudBadge.textContent = '☁️ Cloud Synced ✅';
          el.supabaseCloudBadge.style.background = 'rgba(16, 185, 129, 0.15)';
          el.supabaseCloudBadge.style.color = '#10b981';
        }
      } else {
        // User has no uploaded decks yet in Supabase
        state.decks = [];

        if (el.supabaseCloudBadge) {
          el.supabaseCloudBadge.textContent = '☁️ Cloud Synced (No Decks Yet)';
          el.supabaseCloudBadge.style.background = 'rgba(16, 185, 129, 0.15)';
          el.supabaseCloudBadge.style.color = '#10b981';
        }
      }

      const urlParams = new URLSearchParams(window.location.search);
      const requestedDeckId = urlParams.get('deck') || localStorage.getItem(ACTIVE_DECK_KEY);
      const hasRequestedDeck = requestedDeckId && state.decks.some(d => d.id === requestedDeckId);
      state.activeDeckId = hasRequestedDeck ? requestedDeckId : (state.decks[0]?.id || null);
    } catch (e) {
      console.warn('Failed to load decks from Supabase:', e);
      if (el.supabaseCloudBadge) {
        el.supabaseCloudBadge.textContent = '⚠️ Cloud DB: ' + (e.message || 'Offline');
        el.supabaseCloudBadge.style.background = 'rgba(239, 68, 68, 0.12)';
        el.supabaseCloudBadge.style.color = '#ef4444';
      }
      state.decks = [];
      state.activeDeckId = null;
    }
  }

  // Get currently selected deck
  function getActiveDeck() {
    return state.decks.find(d => d.id === state.activeDeckId) || state.decks[0];
  }

  // Update card list according to filter (Due Today vs All Cards) and selected count
  function refreshActiveCards() {
    const deck = getActiveDeck();
    if (!deck || !deck.cards) {
      state.activeCards = [];
      return;
    }

    let pool;
    if (state.activeFilter === 'due') {
      pool = SM2Engine.filterDueCards(deck.cards);
    } else {
      pool = [...deck.cards];
    }

    // Limit to selectedCardCount
    state.activeCards = pool.slice(0, state.selectedCardCount);

    // Reset index if out of bounds
    if (state.currentIndex >= state.activeCards.length) {
      state.currentIndex = Math.max(0, state.activeCards.length - 1);
    }
  }

  /**
   * Generate additional unique AI flashcards on-demand when user selects 10 or 20
   * and the active deck currently has fewer cards stored in Supabase.
   */
  async function ensureCardsForCount(requestedCount) {
    const deck = getActiveDeck();
    if (!deck || state.isGeneratingCards) return;

    const currentTotal = Array.isArray(deck.cards) ? deck.cards.length : 0;
    const needed = requestedCount - currentTotal;
    const sourceText = (deck.rawText && deck.rawText.trim()) ? deck.rawText.trim() : '';

    if (needed <= 0 || sourceText.length < 30) return;

    state.isGeneratingCards = true;
    el.qCountBtns?.forEach(b => { b.disabled = true; });
    if (el.cardCounter) {
      el.cardCounter.textContent = `Generating ${requestedCount} cards...`;
    }
    if (el.cardQuestionText) {
      el.cardQuestionText.textContent = `Generating ${needed} more flashcards from "${deck.title}" to reach ${requestedCount} cards... ⏳`;
    }
    if (el.btnCheckAndFlip) el.btnCheckAndFlip.disabled = true;

    try {
      const existingQuestions = deck.cards.map(c => c.question);
      const res = await fetch('/api/flashcards/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sourceText,
          title: deck.title,
          count: Math.min(20, needed + 3),
          existingQuestions
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.flashcards) && data.flashcards.length > 0) {
        const toAdd = data.flashcards.slice(0, needed);
        const sm2Svc = window.FlashioraSupabase?.SM2Engine;
        let savedRows = [];
        if (sm2Svc && typeof sm2Svc.createFlashcardsBatch === 'function') {
          try {
            savedRows = await sm2Svc.createFlashcardsBatch(deck.id, toAdd);
          } catch (batchErr) {
            console.warn('Batch insert failed, falling back to single inserts:', batchErr);
            savedRows = [];
          }
        }
        for (let i = 0; i < toAdd.length; i++) {
          const c = toAdd[i];
          let saved = savedRows[i] || null;
          if (!saved && sm2Svc && typeof sm2Svc.createFlashcard === 'function') {
            saved = await sm2Svc.createFlashcard({
              deckId: deck.id,
              question: c.question,
              expectedAnswer: c.expected_answer,
              hint: c.hint || ''
            });
          }
          deck.cards.push({
            id: saved?.id || ('local_' + Date.now() + '_' + i + '_' + Math.random()),
            deckId: deck.id,
            question: c.question,
            expectedAnswer: c.expected_answer,
            hint: c.hint || '',
            easinessFactor: 2.5,
            repetitions: 0,
            intervalDays: 0,
            nextReviewDate: SM2Engine.getTodayString(),
            lastReviewedDate: null
          });
        }
      } else if (!res.ok) {
        console.warn('Could not top up flashcards:', data.error);
      }
    } catch (err) {
      console.warn('Error topping up flashcards for count:', err);
    } finally {
      state.isGeneratingCards = false;
      el.qCountBtns?.forEach(b => { b.disabled = false; });
      if (el.btnCheckAndFlip) el.btnCheckAndFlip.disabled = false;
    }
  }

  // Update statistics bar (Due Today, Total, Mastery Rate)
  function updateStatsDisplay() {
    const deck = getActiveDeck();
    if (!deck) {
      if (el.statDueCount) el.statDueCount.textContent = '0';
      if (el.statTotalCount) el.statTotalCount.textContent = '0';
      if (el.statMasteryPct) el.statMasteryPct.textContent = '0%';
      if (el.tabDueToday) el.tabDueToday.innerHTML = 'Due Today <span class="tab-badge">0</span>';
      if (el.tabAllCards) el.tabAllCards.innerHTML = 'All Cards <span class="tab-badge">0</span>';
      if (el.deckTitle) el.deckTitle.textContent = 'No Uploaded Decks Yet';
      return;
    }

    const total = deck.cards.length;
    const dueCount = SM2Engine.filterDueCards(deck.cards).length;
    const mastered = deck.cards.filter(c => c.repetitions >= 2).length;
    const masteryPct = total > 0 ? Math.round((mastered / total) * 100) : 0;

    if (el.statDueCount) el.statDueCount.textContent = dueCount;
    if (el.statTotalCount) el.statTotalCount.textContent = total;
    if (el.statMasteryPct) el.statMasteryPct.textContent = `${masteryPct}%`;

    if (el.tabDueToday) {
      el.tabDueToday.innerHTML = `Due Today <span class="tab-badge">${dueCount}</span>`;
      el.tabDueToday.classList.toggle('active', state.activeFilter === 'due');
    }
    if (el.tabAllCards) {
      el.tabAllCards.innerHTML = `All Cards <span class="tab-badge">${total}</span>`;
      el.tabAllCards.classList.toggle('active', state.activeFilter === 'all');
    }

    if (el.deckTitle) {
      el.deckTitle.textContent = deck.title;
    }
  }

  // Update count buttons: show available count on buttons that exceed deck size
  function updateCountButtons() {
    const deck = getActiveDeck();
    if (!deck || !deck.cards || !el.qCountBtns) return;

    const totalAvailable = state.activeFilter === 'due'
      ? SM2Engine.filterDueCards(deck.cards).length
      : deck.cards.length;
    const canGenerateMore = Boolean(deck.rawText && deck.rawText.trim().length >= 30);

    el.qCountBtns.forEach(btn => {
      const count = parseInt(btn.getAttribute('data-count'), 10);
      if (!canGenerateMore && count > totalAvailable && totalAvailable > 0) {
        btn.title = `Only ${totalAvailable} cards available`;
        btn.style.opacity = '0.5';
      } else {
        btn.title = '';
        btn.style.opacity = '1';
      }
    });
  }

  // Render current card or completion state
  function renderCurrentCard() {
    updateStatsDisplay();
    updateCountButtons();

    if (state.activeCards.length === 0) {
      showCompletionView();
      return;
    }

    hideCompletionView();

    const card = state.activeCards[state.currentIndex];
    if (!card) return;

    // Reset 3D flip to front
    el.studyCard.classList.remove('is-flipped');
    el.studyCard.classList.remove('shake-error');

    // Front Face Data
    el.cardQuestionText.textContent = card.question;
    el.cardHintText.textContent = card.hint || 'No hint provided for this concept.';
    el.cardHintText.style.display = 'none'; // hidden by default
    el.hintToggleBtn.innerHTML = '<span>💡 Show Hint</span>';

    // Clear input
    el.userAnswerInput.value = '';
    el.userAnswerInput.disabled = false;
    el.userAnswerInput.focus();

    // Reset buttons
    el.btnCheckAndFlip.disabled = false;
    el.btnCheckAndFlip.innerHTML = '<span>Check Answer & Flip</span><span>🔄</span>';
    el.btnFlipToggle.disabled = true; // disabled until answered!

    // Stepper Counters
    const currentNum = state.currentIndex + 1;
    const totalCount = state.activeCards.length;
    el.cardCounter.textContent = `Card ${currentNum} of ${totalCount}`;
    const pct = (currentNum / totalCount) * 100;
    el.progressBar.style.width = `${pct}%`;

    el.btnPrevCard.disabled = state.currentIndex === 0;

    const isLastCard = state.currentIndex === state.activeCards.length - 1;
    if (isLastCard) {
      el.btnNextCard.style.display = 'none';
      if (el.btnDoneSession) el.btnDoneSession.style.display = '';
    } else {
      el.btnNextCard.style.display = '';
      el.btnNextCard.disabled = false;
      if (el.btnDoneSession) el.btnDoneSession.style.display = 'none';
    }

    // Pre-calculate SM-2 button hints on reverse face
    renderSm2Buttons(card);
  }

  // Render SM-2 Rating Buttons with dynamic next interval previews
  function renderSm2Buttons(card, backendOptions = null) {
    if (!el.sm2ButtonsRow) return;

    const fallback = SM2Engine.getIntervalPreviews(card);
    const intervals = {
      again: backendOptions?.[1]?.text ? { days: backendOptions[1].intervalDays, text: backendOptions[1].text } : fallback.again,
      hard:  backendOptions?.[3]?.text ? { days: backendOptions[3].intervalDays, text: backendOptions[3].text } : fallback.hard,
      good:  backendOptions?.[4]?.text ? { days: backendOptions[4].intervalDays, text: backendOptions[4].text } : fallback.good,
      easy:  backendOptions?.[5]?.text ? { days: backendOptions[5].intervalDays, text: backendOptions[5].text } : fallback.easy
    };

    el.sm2ButtonsRow.innerHTML = `
      <button type="button" class="btn-sm2 sm2-again" data-score="1" title="Incorrect: Reset card to beginning">
        <span>Again (1)</span>
        <span class="interval-hint">${intervals.again.text}</span>
      </button>
      <button type="button" class="btn-sm2 sm2-hard" data-score="3" title="Hard: Recalled with significant difficulty">
        <span>Hard (3)</span>
        <span class="interval-hint">${intervals.hard.text}</span>
      </button>
      <button type="button" class="btn-sm2 sm2-good" data-score="4" title="Good: Correct recall after hesitation">
        <span>Good (4)</span>
        <span class="interval-hint">${intervals.good.text}</span>
      </button>
      <button type="button" class="btn-sm2 sm2-easy" data-score="5" title="Easy: Perfect instant active recall">
        <span>Easy (5)</span>
        <span class="interval-hint">${intervals.easy.text}</span>
      </button>
    `;

    el.sm2ButtonsRow.querySelectorAll('.btn-sm2').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const score = parseInt(e.currentTarget.getAttribute('data-score'), 10);
        handleSm2Rating(score);
      });
    });
  }

  /**
   * Handle Active Recall Answer Submission & AI Evaluation
   */
  async function handleCheckAndFlip() {
    if (state.isGrading) return;

    // Phase 7 Auth Gating: Require signup/signin before submitting answers
    if (window.FlashioraAuth && !window.FlashioraAuth.requireAuth('submit active recall answers and track SM-2 repetitions')) {
      return;
    }

    const card = state.activeCards[state.currentIndex];
    if (!card) return;

    const typedAnswer = el.userAnswerInput.value.trim();

    // 1. Strict Active Recall Check: Disallow flipping on empty answer
    if (!typedAnswer) {
      el.userAnswerInput.focus();
      el.studyCard.classList.add('shake-error');
      setTimeout(() => el.studyCard.classList.remove('shake-error'), 600);
      alert('⚠️ Active Recall Requirement:\nPlease type your answer in your own words before flipping! This breaks passive recognition and triggers neuroplastic memory formation.');
      return;
    }

    state.isGrading = true;
    el.btnCheckAndFlip.disabled = true;
    el.btnCheckAndFlip.innerHTML = '<span>Evaluating with AI...</span><span class="spinner-inline">⏳</span>';

    let evaluation = null;
    let backendSm2Options = null;
    let gradeError = '';

    try {
      // Call Flashiora Backend API (Gemini AI Semantic Grader)
      const response = await fetch('/api/flashcards/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: card.question,
          expectedAnswer: card.expectedAnswer,
          studentAnswer: typedAnswer,
          easinessFactor: card.easinessFactor,
          repetitions: card.repetitions,
          intervalDays: card.intervalDays
        })
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok && data && data.evaluation) {
        evaluation = data.evaluation;
        backendSm2Options = data.sm2Options || null;
      } else {
        gradeError = data.error || `AI grading returned HTTP ${response.status}`;
      }
    } catch (err) {
      console.warn('Backend /api/flashcards/grade unreachable:', err);
      gradeError = 'Could not reach the Flashiora AI server. Please check your connection and try again.';
    }

    if (!evaluation) {
      state.isGrading = false;
      el.btnCheckAndFlip.disabled = false;
      el.btnCheckAndFlip.innerHTML = '<span>Check Answer & Flip</span><span>🔄</span>';
      alert(`⚠️ AI Evaluation Unavailable:\n${gradeError}\n\nPlease try again so Gemini AI can evaluate your answer accurately.`);
      return;
    }

    // 2. Populate Card Back Face
    card.lastTypedAnswer = typedAnswer;
    card.lastEvaluation = evaluation;
    card.lastSm2Options = backendSm2Options;
    el.displayUserAnswer.textContent = `"${typedAnswer}"`;
    el.displayExpectedAnswer.textContent = card.expectedAnswer;
    el.displayAiCritique.textContent = evaluation.feedback;
    el.aiEvalScore.textContent = `${evaluation.score_percentage}%`;

    // Apply color banner
    el.aiEvalBanner.className = `ai-evaluation-banner ${evaluation.grade}`;
    if (evaluation.grade === 'correct') {
      el.aiEvalIcon.textContent = '✅';
      el.aiEvalStatus.textContent = 'Conceptually Correct!';
      state.sessionStats.correctCount++;
    } else if (evaluation.grade === 'partially_correct') {
      el.aiEvalIcon.textContent = '⚠️';
      el.aiEvalStatus.textContent = 'Partially Correct';
      state.sessionStats.partialCount++;
    } else {
      el.aiEvalIcon.textContent = '❌';
      el.aiEvalStatus.textContent = 'Needs Review';
      state.sessionStats.againCount++;
    }

    // Render backend-synchronized SM-2 intervals and pre-highlight recommended button
    renderSm2Buttons(card, backendSm2Options);
    const recommendedScore = evaluation.sm2_quality;
    el.sm2ButtonsRow.querySelectorAll('.btn-sm2').forEach(btn => {
      const s = parseInt(btn.getAttribute('data-score'), 10);
      if (s === recommendedScore) {
        btn.classList.add('recommended');
      } else {
        btn.classList.remove('recommended');
      }
    });

    // 3. Trigger 3D CSS Flip
    el.studyCard.classList.add('is-flipped');
    el.btnFlipToggle.disabled = false;
    state.isGrading = false;
    el.btnCheckAndFlip.innerHTML = '<span>Answer Submitted</span><span>✓</span>';
  }

  /**
   * Handle SM-2 Rating Button Click & Persist to Supabase (Module C: SM2Engine)
   */
  async function handleSm2Rating(qualityScore) {
    const card = state.activeCards[state.currentIndex];
    if (!card || state.isSavingReview) return;

    state.isSavingReview = true;
    el.sm2ButtonsRow?.querySelectorAll('.btn-sm2').forEach(btn => { btn.disabled = true; });

    // Apply backend-calculated SM-2 outcome when available, else SM2Engine (matching math)
    const precomputed = card.lastSm2Options?.[qualityScore];
    if (precomputed) {
      card.easinessFactor = precomputed.easinessFactor;
      card.repetitions = precomputed.repetitions;
      card.intervalDays = precomputed.intervalDays;
      card.nextReviewDate = precomputed.nextReviewDate;
      card.lastReviewedDate = SM2Engine.getTodayString();
      if (!Array.isArray(card.history)) card.history = [];
      card.history.push({
        date: SM2Engine.getTodayString(),
        score: qualityScore,
        ef: precomputed.easinessFactor,
        interval: precomputed.intervalDays
      });
    } else {
      SM2Engine.applyReview(card, qualityScore);
    }
    state.sessionRated[state.currentIndex] = true;
    state.sessionStats.reviewedCount++;

    // Notify streak tracker if available
    if (window.FlashioraTracker && typeof window.FlashioraTracker.logActivity === 'function') {
      window.FlashioraTracker.logActivity('flashcard_review');
    }

    // Persist to Supabase Cloud Database (flashcards, review_history & learning_progress)
    if (window.FlashioraSupabase && window.FlashioraSupabase.SM2Engine) {
      if (el.supabaseCloudBadge) {
        el.supabaseCloudBadge.textContent = '☁️ Saving review to Supabase...';
      }
      try {
        await window.FlashioraSupabase.SM2Engine.saveCardReview({
          cardId: card.id,
          userAnswer: card.lastTypedAnswer || '',
          qualityScore,
          semanticScore: card.lastEvaluation?.score_percentage ?? null,
          grade: card.lastEvaluation?.grade || 'reviewed',
          feedback: card.lastEvaluation?.feedback || '',
          easinessFactor: card.easinessFactor,
          repetitions: card.repetitions,
          intervalDays: card.intervalDays,
          nextReviewDate: card.nextReviewDate
        });

        localStorage.setItem('flashiora_last_sm2_sync', String(Date.now()));
        if (el.supabaseCloudBadge) {
          el.supabaseCloudBadge.textContent = '☁️ Progress Saved to Supabase ✅';
          el.supabaseCloudBadge.style.color = '#10b981';
        }
      } catch (err) {
        console.warn('Could not persist SM-2 progress to Supabase:', err);
        if (el.supabaseCloudBadge) {
          el.supabaseCloudBadge.textContent = '⚠️ Cloud Save Error';
          el.supabaseCloudBadge.style.color = '#ef4444';
        }
        alert(`⚠️ Review saved locally for this session, but could not sync to Supabase:\n${err.message || 'Please sign in again.'}`);
      }
    }

    state.isSavingReview = false;
    updateStatsDisplay();
    populateDeckDropdown();

    // Move to next card
    if (state.activeFilter === 'due') {
      const prevIdx = state.currentIndex;
      // Re-filter due cards (cards with interval >= 1 day move to future date; Again stays due today)
      refreshActiveCards();
      if (qualityScore < 3 && state.activeCards.length > 1) {
        state.currentIndex = (prevIdx + 1) % state.activeCards.length;
      }
      renderCurrentCard();
    } else {
      // In "All Cards" mode, advance to next index or show completion
      if (state.currentIndex < state.activeCards.length - 1) {
        state.currentIndex++;
        renderCurrentCard();
      } else {
        showCompletionView();
      }
    }
  }

  /**
   * Display Deck Completion / All Caught Up View
   */
  function showCompletionView() {
    if (el.flashcardScene) el.flashcardScene.style.display = 'none';
    if (el.navControls) el.navControls.style.display = 'none';
    if (el.deckCompletionCard) {
      el.deckCompletionCard.style.display = 'block';

      const deck = getActiveDeck();
      if (!deck) {
        el.deckCompletionCard.innerHTML = `
          <div class="completion-box">
            <div class="completion-flame">📁</div>
            <h2>No Uploaded Decks Yet</h2>
            <p class="completion-subtitle">
              Upload your lecture PDF or study notes on the Dashboard first, and your decks will appear here automatically.
            </p>
            <div class="completion-actions">
              <a href="index.html" class="btn btn-primary">
                <span>Upload Notes on Dashboard</span>
                <span>→</span>
              </a>
            </div>
          </div>
        `;
        return;
      }

      if ((deck.cards || []).length === 0) {
        el.deckCompletionCard.innerHTML = `
          <div class="completion-box">
            <div class="completion-flame">🎴</div>
            <h2>No Flashcards in "${deck.title}" Yet</h2>
            <p class="completion-subtitle">
              Generate flashcards automatically from your uploaded document, or add a custom card manually.
            </p>
            <div class="completion-actions" style="flex-wrap: wrap;">
              <button type="button" id="btn-generate-cards-from-doc" class="btn btn-primary">
                <span>✨ Generate Flashcards from File</span>
              </button>
              <button type="button" id="btn-add-custom-card" class="btn btn-outline">
                <span>+ Add Custom Card</span>
              </button>
              <a href="quiz.html" class="btn btn-outline">
                <span>Take AI Quiz →</span>
              </a>
            </div>
          </div>
        `;

        const genBtn = document.getElementById('btn-generate-cards-from-doc');
        genBtn?.addEventListener('click', async () => {
          const sourceText = (deck.rawText && deck.rawText.trim()) ? deck.rawText : '';
          if (sourceText.length < 20) {
            alert('⚠️ No readable text was saved for this older upload. Please re-upload your PDF on the Dashboard so flashcards can be generated from it.');
            return;
          }
          genBtn.disabled = true;
          genBtn.innerHTML = '<span>Generating Flashcards...</span><span class="spinner-inline">⏳</span>';
          try {
            const requestedCount = Math.max(state.selectedCardCount || 6, 6);
            const res = await fetch('/api/flashcards/generate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text: sourceText, title: deck.title, count: requestedCount })
            });
            const data = await res.json();
            if (!res.ok || !data.success || !Array.isArray(data.flashcards) || data.flashcards.length === 0) {
              throw new Error(data.error || 'Could not generate flashcards from this document.');
            }
            let createdCount = 0;
            for (const c of data.flashcards) {
              await window.FlashioraSupabase.SM2Engine.createFlashcard({
                deckId: deck.id,
                question: c.question,
                expectedAnswer: c.expected_answer,
                hint: c.hint || ''
              });
              createdCount++;
            }
            if (window.FlashioraNotify) {
              window.FlashioraNotify.notify({
                title: 'Flashcards Created! 🎴',
                message: `${createdCount} flashcards generated for "${deck.title}".`,
                link: 'flashcards.html',
                icon: '🎴'
              });
            }
            await loadDecks();
            state.activeDeckId = deck.id;
            refreshActiveCards();
            populateDeckDropdown();
            renderCurrentCard();
          } catch (err) {
            alert('⚠️ ' + (err.message || 'Failed to generate flashcards.'));
            genBtn.disabled = false;
            genBtn.innerHTML = '<span>✨ Generate Flashcards from File</span>';
          }
        });

        const addBtn = document.getElementById('btn-add-custom-card');
        addBtn?.addEventListener('click', async () => {
          const q = prompt('Enter the Flashcard Question:');
          if (!q || !q.trim()) return;
          const a = prompt('Enter the Expected Answer:');
          if (!a || !a.trim()) return;
          const h = prompt('Optional Hint (or leave blank):') || '';
          try {
            await window.FlashioraSupabase.SM2Engine.createFlashcard({
              deckId: deck.id,
              question: q.trim(),
              expectedAnswer: a.trim(),
              hint: h.trim()
            });
            await loadDecks();
            state.activeDeckId = deck.id;
            refreshActiveCards();
            populateDeckDropdown();
            renderCurrentCard();
          } catch (err) {
            alert('⚠️ Could not save flashcard: ' + (err.message || 'Error'));
          }
        });
        return;
      }

      const count = state.sessionStats.reviewedCount;
      const accuracy = count > 0 
        ? Math.round(((state.sessionStats.correctCount + state.sessionStats.partialCount * 0.5) / count) * 100) 
        : 100;

      el.deckCompletionCard.innerHTML = `
        <div class="completion-box">
          <div class="completion-flame">🎉</div>
          <h2>Session Complete!</h2>
          <p class="completion-subtitle">
            You're all caught up on <strong>${deck?.title || 'this deck'}</strong>! No more cards due right now.
          </p>

          <div class="completion-stats-grid">
            <div class="comp-stat-item">
              <span class="comp-stat-num">${count}</span>
              <span class="comp-stat-label">Cards Reviewed</span>
            </div>
            <div class="comp-stat-item">
              <span class="comp-stat-num text-green">${accuracy}%</span>
              <span class="comp-stat-label">Retention Score</span>
            </div>
            <div class="comp-stat-item">
              <span class="comp-stat-num">${state.sessionStats.correctCount}</span>
              <span class="comp-stat-label">Mastered</span>
            </div>
          </div>

          <div class="completion-actions">
            <button type="button" class="btn btn-primary" id="btn-browse-all-cards">
              <span>Study All Cards (Unscheduled Mode)</span>
              <span>→</span>
            </button>
            <button type="button" class="btn btn-outline" id="btn-switch-deck-comp">
              <span>Switch Subject Deck</span>
            </button>
          </div>
        </div>
      `;

      if (window.FlashioraNotify && count > 0) {
        window.FlashioraNotify.notify({
          title: 'Review Complete! 🎉',
          message: `You completed your study session for "${deck?.title || 'deck'}"!`,
          link: 'flashcards.html',
          icon: '🎉',
          dedupeKey: `flashcards_complete_${deck?.id || 'default'}_${count}`
        });
      }

      document.getElementById('btn-browse-all-cards')?.addEventListener('click', () => {
        state.activeFilter = 'all';
        state.currentIndex = 0;
        refreshActiveCards();
        renderCurrentCard();
      });

      document.getElementById('btn-switch-deck-comp')?.addEventListener('click', () => {
        el.deckSelect?.focus();
      });
    }
  }

  function hideCompletionView() {
    if (el.flashcardScene) el.flashcardScene.style.display = 'block';
    if (el.navControls) el.navControls.style.display = 'flex';
    if (el.deckCompletionCard) el.deckCompletionCard.style.display = 'none';
  }

  /**
   * Setup Event Listeners
   */
  function bindEvents() {
    // Check answer & flip
    el.btnCheckAndFlip?.addEventListener('click', handleCheckAndFlip);

    // Keyboard shortcut: Ctrl+Enter or Cmd+Enter to submit answer
    el.userAnswerInput?.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleCheckAndFlip();
      }
    });

    // Flip back toggle button
    el.btnFlipToggle?.addEventListener('click', () => {
      el.studyCard?.classList.toggle('is-flipped');
    });

    // Toggle hint
    el.hintToggleBtn?.addEventListener('click', () => {
      const isHidden = el.cardHintText.style.display === 'none';
      el.cardHintText.style.display = isHidden ? 'block' : 'none';
      el.hintToggleBtn.innerHTML = isHidden 
        ? '<span>🙈 Hide Hint</span>' 
        : '<span>💡 Show Hint</span>';
    });

    // Stepper Navigation
    el.btnPrevCard?.addEventListener('click', () => {
      if (state.currentIndex > 0) {
        state.currentIndex--;
        renderCurrentCard();
      }
    });

    // Next card — automatically uses AI-suggested SM-2 rating if card is evaluated & not yet rated manually
    el.btnNextCard?.addEventListener('click', async () => {
      if (state.isSavingReview || state.isGrading) return;
      const currentCard = state.activeCards[state.currentIndex];
      if (!state.sessionRated[state.currentIndex]) {
        if (currentCard?.lastEvaluation && currentCard.lastEvaluation.sm2_quality !== undefined) {
          await handleSm2Rating(currentCard.lastEvaluation.sm2_quality);
          return;
        }
        el.userAnswerInput?.focus();
        el.studyCard?.classList.add('shake-error');
        setTimeout(() => el.studyCard?.classList.remove('shake-error'), 600);
        alert('⚠️ Please type your answer and click "Check Answer & Flip" before moving to the next card.');
        return;
      }
      if (state.currentIndex < state.activeCards.length - 1) {
        state.currentIndex++;
        renderCurrentCard();
      }
    });

    // Done session button — automatically applies AI-suggested SM-2 rating on last card if evaluated
    el.btnDoneSession?.addEventListener('click', async () => {
      if (state.isSavingReview || state.isGrading) return;
      const currentCard = state.activeCards[state.currentIndex];
      if (!state.sessionRated[state.currentIndex]) {
        if (currentCard?.lastEvaluation && currentCard.lastEvaluation.sm2_quality !== undefined) {
          await handleSm2Rating(currentCard.lastEvaluation.sm2_quality);
          return;
        }
        el.userAnswerInput?.focus();
        el.studyCard?.classList.add('shake-error');
        setTimeout(() => el.studyCard?.classList.remove('shake-error'), 600);
        alert('⚠️ Please type your answer and click "Check Answer & Flip" before finishing the session!');
        return;
      }
      showCompletionView();
    });

    // Card count selector buttons (3, 5, 10, 20 — auto-generates additional cards from PDF if needed)
    el.qCountBtns?.forEach(btn => {
      btn.addEventListener('click', async function () {
        if (state.isGeneratingCards) return;
        el.qCountBtns.forEach(b => b.classList.remove('active'));
        this.classList.add('active');
        state.selectedCardCount = parseInt(this.getAttribute('data-count'), 10);
        state.currentIndex = 0;
        state.sessionRated = {};
        state.sessionStats = { reviewedCount: 0, correctCount: 0, partialCount: 0, againCount: 0 };
        await ensureCardsForCount(state.selectedCardCount);
        refreshActiveCards();
        populateDeckDropdown();
        renderCurrentCard();
      });
    });

    // Filter Tabs
    el.tabDueToday?.addEventListener('click', () => {
      state.activeFilter = 'due';
      state.currentIndex = 0;
      state.sessionRated = {};
      refreshActiveCards();
      renderCurrentCard();
    });

    el.tabAllCards?.addEventListener('click', () => {
      state.activeFilter = 'all';
      state.currentIndex = 0;
      state.sessionRated = {};
      refreshActiveCards();
      renderCurrentCard();
    });

    // Deck Selector
    el.deckSelect?.addEventListener('change', (e) => {
      state.activeDeckId = e.target.value;
      localStorage.setItem(ACTIVE_DECK_KEY, state.activeDeckId);
      state.currentIndex = 0;
      state.sessionRated = {};
      refreshActiveCards();
      renderCurrentCard();
    });

    // Keyboard Shortcuts for Flashcard Navigation (Phase 7)
    // - Spacebar to flip card or submit
    // - Ctrl+Enter / Cmd+Enter inside textarea to submit
    // - Arrow Left / Right to navigate cards
    // - F to toggle flip
    document.addEventListener('keydown', (e) => {
      const isInputFocused = (document.activeElement === el.userAnswerInput);

      // Ctrl+Enter or Cmd+Enter inside textarea submits the answer
      if (isInputFocused && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleCheckAndFlip();
        return;
      }

      // If typing inside an input/textarea, do not capture single keys
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        return;
      }

      // Spacebar
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        if (state.isFlipped) {
          // If already flipped, advance to next card or toggle
          if (state.currentIndex < state.activeCards.length - 1) {
            el.btnNextCard?.click();
          } else {
            toggleCardFlip();
          }
        } else {
          // If front side and answer has text, submit
          if (el.userAnswerInput.value.trim().length > 0) {
            handleCheckAndFlip();
          } else {
            el.userAnswerInput.focus();
          }
        }
      }

      // Arrow navigation
      else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        if (state.currentIndex < state.activeCards.length - 1) {
          e.preventDefault();
          el.btnNextCard?.click();
        }
      } else if (e.key === 'ArrowLeft') {
        if (state.currentIndex > 0) {
          e.preventDefault();
          el.btnPrevCard?.click();
        }
      }

      // F to toggle flip (once card has been evaluated)
      else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        if (el.btnFlipToggle && !el.btnFlipToggle.disabled) {
          toggleCardFlip();
        }
      }
    });
  }

  /**
   * Populate Deck Dropdown in Header
   */
  function populateDeckDropdown() {
    if (!el.deckSelect) return;
    if (state.decks.length === 0) {
      el.deckSelect.innerHTML = '<option value="">No uploaded decks — Upload PDF on Dashboard</option>';
      return;
    }
    el.deckSelect.innerHTML = state.decks.map(d => {
      const due = SM2Engine.filterDueCards(d.cards).length;
      return `<option value="${d.id}" ${d.id === state.activeDeckId ? 'selected' : ''}>
        ${d.title} (${due} due)
      </option>`;
    }).join('');
  }

  async function reloadDecksAndRender() {
    await loadDecks();
    populateDeckDropdown();
    refreshActiveCards();
    renderCurrentCard();
  }

  // Initialize
  document.addEventListener('DOMContentLoaded', async () => {
    initElements();
    bindEvents();
    await reloadDecksAndRender();

    if (window.FlashioraSupabase && typeof window.FlashioraSupabase.onReady === 'function') {
      window.FlashioraSupabase.onReady(() => {
        reloadDecksAndRender();
      });
    }
  });

  window.addEventListener('flashiora:user-changed', () => {
    reloadDecksAndRender();
  });

  // Global Export
  window.FlashioraCards = {
    state,
    loadDecks,
    renderCurrentCard
  };
})();
