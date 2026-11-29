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

  // Default seed decks if localStorage is empty
  const SEED_DECKS = [
    {
      id: 'bio-101',
      title: 'Biology 101: Cellular Respiration & Genetics',
      subject: 'Biology',
      badgeClass: 'mint-tag',
      description: 'Cellular respiration, ATP generation, Krebs cycle, and DNA replication.',
      cards: [
        {
          id: 'bio-c1',
          question: 'What is the primary role of the mitochondria in eukaryotic cells, and what molecule does it produce?',
          expectedAnswer: 'The mitochondria is the powerhouse of the cell. It generates Adenosine Triphosphate (ATP) through cellular respiration via the Krebs cycle and oxidative phosphorylation.',
          hint: 'Think about cellular respiration and the main energy currency of living cells.',
          easinessFactor: 2.5,
          repetitions: 1,
          intervalDays: 1,
          nextReviewDate: SM2Engine.getTodayString(), // Due today!
          lastReviewedDate: null,
          history: []
        },
        {
          id: 'bio-c2',
          question: 'Explain the overall chemical equation and primary purpose of Photosynthesis.',
          expectedAnswer: 'Photosynthesis converts light energy, carbon dioxide (6CO2), and water (6H2O) into glucose (C6H12O6) and oxygen (6O2) inside chloroplasts.',
          hint: 'Light-dependent reactions in thylakoids and the Calvin cycle in stroma.',
          easinessFactor: 2.5,
          repetitions: 0,
          intervalDays: 0,
          nextReviewDate: SM2Engine.getTodayString(), // Due today!
          lastReviewedDate: null,
          history: []
        },
        {
          id: 'bio-c3',
          question: 'What is the function of the phospholipid bilayer in cell membranes, and what are its two components?',
          expectedAnswer: 'It forms a selectively permeable barrier comprising hydrophilic (water-attracting) phosphate heads facing outward and hydrophobic (water-repelling) fatty acid tails facing inward.',
          hint: 'Hydrophilic phosphate head vs. hydrophobic lipid tails.',
          easinessFactor: 2.6,
          repetitions: 2,
          intervalDays: 6,
          nextReviewDate: SM2Engine.getTodayString(), // Due today!
          lastReviewedDate: null,
          history: []
        },
        {
          id: 'bio-c4',
          question: 'How do enzymes accelerate biochemical reactions without being consumed?',
          expectedAnswer: 'Enzymes are biological catalysts that lower the activation energy required for a reaction to proceed, binding substrates at their specific active sites.',
          hint: 'Think about activation energy barrier and induced-fit model.',
          easinessFactor: 2.5,
          repetitions: 3,
          intervalDays: 14,
          nextReviewDate: '2026-12-05', // Future scheduled review
          lastReviewedDate: '2026-11-21',
          history: []
        },
        {
          id: 'bio-c5',
          question: 'What are the four nitrogenous bases found in DNA and how do they specifically pair?',
          expectedAnswer: 'Adenine (A), Thymine (T), Cytosine (C), and Guanine (G). Adenine pairs with Thymine (A-T via 2 hydrogen bonds), and Cytosine pairs with Guanine (C-G via 3 hydrogen bonds).',
          hint: 'Chargaff\'s base-pairing rules (Purines pair with Pyrimidines).',
          easinessFactor: 2.4,
          repetitions: 1,
          intervalDays: 1,
          nextReviewDate: SM2Engine.getTodayString(), // Due today!
          lastReviewedDate: null,
          history: []
        }
      ]
    },
    {
      id: 'cs-ai-201',
      title: 'Computer Science: Data Structures & AI Foundations',
      subject: 'Computer Science',
      badgeClass: 'lilac-tag',
      description: 'Big-O notation, tree traversals, search heuristics, and spaced repetition math.',
      cards: [
        {
          id: 'cs-c1',
          question: 'In the SuperMemo (SM-2) algorithm, what does the Easiness Factor (EF) represent and what is its minimum bound?',
          expectedAnswer: 'Easiness Factor models how easily a card is remembered (baseline 2.50). It multiplies previous review intervals upon consecutive recall, with a strict lower bound of 1.30.',
          hint: 'Prevents card intervals from growing too rapidly or decaying below 1.3.',
          easinessFactor: 2.5,
          repetitions: 0,
          intervalDays: 0,
          nextReviewDate: SM2Engine.getTodayString(),
          lastReviewedDate: null,
          history: []
        },
        {
          id: 'cs-c2',
          question: 'What is the time complexity of searching in a balanced Binary Search Tree (BST) versus an unsorted array?',
          expectedAnswer: 'A balanced BST provides O(log n) average search time because half of the search space is eliminated at each step, whereas an unsorted array requires O(n) linear search.',
          hint: 'Think binary halving vs. sequential scanning.',
          easinessFactor: 2.5,
          repetitions: 1,
          intervalDays: 1,
          nextReviewDate: SM2Engine.getTodayString(),
          lastReviewedDate: null,
          history: []
        },
        {
          id: 'cs-c3',
          question: 'Why does Active Recall produce vastly higher retention than passive rereading or card flipping?',
          expectedAnswer: 'Active recall forces the brain to retrieve information from memory without clues, strengthening neural synaptic pathways and destroying the illusion of competence.',
          hint: 'Testing effect (Roediger & Karpicke) and deliberate retrieval practice.',
          easinessFactor: 2.7,
          repetitions: 2,
          intervalDays: 6,
          nextReviewDate: SM2Engine.getTodayString(),
          lastReviewedDate: null,
          history: []
        }
      ]
    },
    {
      id: 'hist-101',
      title: 'World History: Ancient Civilizations & Governance',
      subject: 'History',
      badgeClass: 'orange-tag',
      description: 'Mesopotamia, Roman Republic, Silk Road, and the Code of Hammurabi.',
      cards: [
        {
          id: 'hist-c1',
          question: 'What was the historical significance of the Code of Hammurabi in ancient Babylon?',
          expectedAnswer: 'It was one of the earliest and most complete written legal codes, establishing the principle of codified law, presumption of innocence, and proportional justice (lex talionis).',
          hint: 'Carved on basalt stele in cuneiform; "an eye for an eye".',
          easinessFactor: 2.5,
          repetitions: 0,
          intervalDays: 0,
          nextReviewDate: SM2Engine.getTodayString(),
          lastReviewedDate: null,
          history: []
        },
        {
          id: 'hist-c2',
          question: 'How did the Silk Road shape economic and cultural exchange between East and West?',
          expectedAnswer: 'It formed a vast network of trans-Eurasian trade routes transferring silk, spices, porcelain, religions (Buddhism, Islam), scientific knowledge, and technologies across continents.',
          hint: 'Trade network connecting Chang\'an (China) to the Mediterranean basin.',
          easinessFactor: 2.5,
          repetitions: 1,
          intervalDays: 1,
          nextReviewDate: SM2Engine.getTodayString(),
          lastReviewedDate: null,
          history: []
        }
      ]
    }
  ];

  // Application State
  const state = {
    decks: [],
    activeDeckId: 'bio-101',
    activeFilter: 'due', // 'due' (Due Today only) or 'all' (All cards in deck)
    activeCards: [],
    currentIndex: 0,
    isGrading: false,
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
      // Waiting for Supabase client
      state.decks = SEED_DECKS;
      state.activeDeckId = state.decks[0]?.id || 'bio-101';
      return;
    }

    try {
      const user = await window.FlashioraSupabase.Auth.getUser();

      if (!user) {
        if (el.supabaseCloudBadge) {
          el.supabaseCloudBadge.textContent = '⚠️ Sign in to save SM-2 progress to Cloud';
          el.supabaseCloudBadge.style.background = 'rgba(239, 68, 68, 0.12)';
          el.supabaseCloudBadge.style.color = '#ef4444';
        }
        state.decks = SEED_DECKS;
        state.activeDeckId = state.decks[0]?.id || 'bio-101';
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
        // User has no decks yet in Supabase -> Seed starter decks into Supabase
        if (el.supabaseCloudBadge) {
          el.supabaseCloudBadge.textContent = '☁️ Initializing decks in Supabase...';
        }

        for (const seed of SEED_DECKS) {
          const createdDeck = await window.FlashioraSupabase.SM2Engine.createDeck({
            title: seed.title,
            subject: seed.subject,
            description: seed.description
          });

          if (createdDeck && createdDeck.id) {
            for (const c of seed.cards) {
              await window.FlashioraSupabase.SM2Engine.createFlashcard({
                deckId: createdDeck.id,
                question: c.question,
                expectedAnswer: c.expectedAnswer,
                hint: c.hint
              });
            }
          }
        }

        // Re-fetch created decks from Supabase
        const refreshedDecks = await window.FlashioraSupabase.SM2Engine.getDecks();
        state.decks = (refreshedDecks || []).map(d => ({
          id: d.id,
          title: d.title,
          subject: d.subject || 'General',
          description: d.description || '',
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
      }

      state.activeDeckId = state.decks[0]?.id || 'bio-101';
    } catch (e) {
      console.warn('Failed to load decks from Supabase:', e);
      if (el.supabaseCloudBadge) {
        el.supabaseCloudBadge.textContent = '⚠️ Cloud DB: ' + (e.message || 'Offline');
        el.supabaseCloudBadge.style.background = 'rgba(239, 68, 68, 0.12)';
        el.supabaseCloudBadge.style.color = '#ef4444';
      }
      state.decks = SEED_DECKS;
      state.activeDeckId = state.decks[0]?.id || 'bio-101';
    }
  }

  // Get currently selected deck
  function getActiveDeck() {
    return state.decks.find(d => d.id === state.activeDeckId) || state.decks[0];
  }

  // Update card list according to filter (Due Today vs All Cards)
  function refreshActiveCards() {
    const deck = getActiveDeck();
    if (!deck || !deck.cards) {
      state.activeCards = [];
      return;
    }

    if (state.activeFilter === 'due') {
      state.activeCards = SM2Engine.filterDueCards(deck.cards);
    } else {
      state.activeCards = [...deck.cards];
    }

    // Reset index if out of bounds
    if (state.currentIndex >= state.activeCards.length) {
      state.currentIndex = Math.max(0, state.activeCards.length - 1);
    }
  }

  // Update statistics bar (Due Today, Total, Mastery Rate)
  function updateStatsDisplay() {
    const deck = getActiveDeck();
    if (!deck) return;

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

  // Render current card or completion state
  function renderCurrentCard() {
    updateStatsDisplay();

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
    el.btnNextCard.disabled = state.currentIndex === state.activeCards.length - 1;

    // Pre-calculate SM-2 button hints on reverse face
    renderSm2Buttons(card);
  }

  // Render SM-2 Rating Buttons with dynamic next interval previews
  function renderSm2Buttons(card) {
    if (!el.sm2ButtonsRow) return;

    const intervals = SM2Engine.getIntervalPreviews(card);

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
   * Client-side Semantic Evaluation Fallback
   * Ensures instant, offline-resilient grading if backend API is not running
   */
  function evaluateLocally(question, expectedAnswer, studentAnswer) {
    const studentClean = studentAnswer.toLowerCase().trim();
    const expectedClean = expectedAnswer.toLowerCase().trim();

    // Extract significant keywords (length >= 4, ignoring common stop words)
    const stopWords = new Set(['what', 'which', 'that', 'with', 'from', 'have', 'this', 'their', 'they', 'through', 'about', 'where', 'when', 'into']);
    const expectedWords = expectedClean
      .replace(/[^\w\s]/g, '')
      .split(/\s+/)
      .filter(w => w.length >= 4 && !stopWords.has(w));

    let matchedCount = 0;
    expectedWords.forEach(w => {
      if (studentClean.includes(w)) matchedCount++;
    });

    const matchRatio = expectedWords.length > 0 ? (matchedCount / expectedWords.length) : 0.5;
    const lengthRatio = Math.min(studentClean.length / (expectedClean.length * 0.4), 1.0);
    const scorePct = Math.round((matchRatio * 0.65 + lengthRatio * 0.35) * 100);

    let grade = 'incorrect';
    let sm2Quality = 1;
    let feedback = '';

    if (scorePct >= 70 || matchRatio >= 0.55) {
      grade = 'correct';
      sm2Quality = scorePct >= 85 ? 5 : 4;
      feedback = 'Outstanding active recall! You accurately retrieved the core scientific concepts and necessary terminology.';
    } else if (scorePct >= 40 || matchRatio >= 0.28) {
      grade = 'partially_correct';
      sm2Quality = 3;
      feedback = 'Solid effort! You identified key foundational elements, but missed secondary qualifying mechanisms. Review the model answer.';
    } else {
      grade = 'incorrect';
      sm2Quality = 1;
      feedback = 'Needs review. Important conceptual terms were absent. Take a moment to study the model answer before proceeding.';
    }

    return {
      grade,
      score_percentage: Math.max(10, Math.min(100, scorePct)),
      sm2_quality: sm2Quality,
      feedback
    };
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

    try {
      // Call Flashiora Backend API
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

      if (response.ok) {
        const data = await response.json();
        if (data && data.evaluation) {
          evaluation = data.evaluation;
        }
      }
    } catch (err) {
      console.warn('Backend /api/flashcards/grade unreachable, utilizing client-side semantic grader.', err);
    }

    // Fallback if backend was offline or errored
    if (!evaluation) {
      evaluation = evaluateLocally(card.question, card.expectedAnswer, typedAnswer);
    }

    // 2. Populate Card Back Face
    card.lastEvaluation = evaluation;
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

    // Pre-highlight recommended SM-2 button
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
    if (!card) return;

    // Apply SM-2 algorithm update
    SM2Engine.applyReview(card, qualityScore);
    state.sessionStats.reviewedCount++;

    // Notify streak tracker if available
    if (window.FlashioraTracker && typeof window.FlashioraTracker.logActivity === 'function') {
      window.FlashioraTracker.logActivity('flashcard_review');
    }

    // Persist to Supabase Cloud Database (flashcards & review_history tables)
    if (window.FlashioraSupabase && window.FlashioraSupabase.SM2Engine) {
      if (el.supabaseCloudBadge) {
        el.supabaseCloudBadge.textContent = '☁️ Saving review to Supabase...';
      }
      try {
        await window.FlashioraSupabase.SM2Engine.saveCardReview({
          cardId: card.id,
          qualityScore,
          semanticScore: card.lastEvaluation?.score_percentage || null,
          grade: card.lastEvaluation?.grade || 'reviewed',
          feedback: card.lastEvaluation?.feedback || '',
          easinessFactor: card.easinessFactor,
          repetitions: card.repetitions,
          intervalDays: card.intervalDays,
          nextReviewDate: card.nextReviewDate
        });

        if (el.supabaseCloudBadge) {
          el.supabaseCloudBadge.textContent = '☁️ Progress Saved to Supabase ✅';
          el.supabaseCloudBadge.style.color = '#10b981';
        }
      } catch (err) {
        console.warn('Could not persist SM-2 progress to Supabase:', err);
        if (el.supabaseCloudBadge) {
          el.supabaseCloudBadge.textContent = '⚠️ Sign in to persist to Cloud';
          el.supabaseCloudBadge.style.color = '#ef4444';
        }
      }
    }

    // Move to next card
    if (state.activeFilter === 'due') {
      // Re-filter due cards (this card is now scheduled for the future)
      refreshActiveCards();
      renderCurrentCard();
    } else {
      // In "All Cards" mode, advance to next index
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
          icon: '🎉'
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

    el.btnNextCard?.addEventListener('click', () => {
      if (state.currentIndex < state.activeCards.length - 1) {
        state.currentIndex++;
        renderCurrentCard();
      }
    });

    // Filter Tabs
    el.tabDueToday?.addEventListener('click', () => {
      state.activeFilter = 'due';
      state.currentIndex = 0;
      refreshActiveCards();
      renderCurrentCard();
    });

    el.tabAllCards?.addEventListener('click', () => {
      state.activeFilter = 'all';
      state.currentIndex = 0;
      refreshActiveCards();
      renderCurrentCard();
    });

    // Deck Selector
    el.deckSelect?.addEventListener('change', (e) => {
      state.activeDeckId = e.target.value;
      localStorage.setItem(ACTIVE_DECK_KEY, state.activeDeckId);
      state.currentIndex = 0;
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
    el.deckSelect.innerHTML = state.decks.map(d => {
      const due = SM2Engine.filterDueCards(d.cards).length;
      return `<option value="${d.id}" ${d.id === state.activeDeckId ? 'selected' : ''}>
        ${d.title} (${due} due)
      </option>`;
    }).join('');
  }

  // Initialize
  document.addEventListener('DOMContentLoaded', async () => {
    initElements();
    await loadDecks();
    populateDeckDropdown();
    refreshActiveCards();
    bindEvents();
    renderCurrentCard();
  });

  // Global Export
  window.FlashioraCards = {
    state,
    loadDecks,
    saveDecks,
    renderCurrentCard
  };
})();
