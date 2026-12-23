/**
 * ===================================================================
 * FLASHIORA — Dynamic MCQ Quiz Engine & Remedial AI Result Card
 * Phase 3: MCQ Generation, 15s Stepper Timer, "Explain Why" Diagnostics
 * ===================================================================
 */

(function () {
  'use strict';

  // Seed question banks across multiple domains for offline resilience
  const SEED_QUIZ_BANKS = {
    'bio': [
      {
        question: "What is the primary currency of cellular energy synthesized inside the mitochondria?",
        options: ["DNA Polymerase", "Adenosine Triphosphate (ATP)", "Ribosomal RNA", "Phospholipid Bilayer"],
        correctIndex: 1,
        hint: "Often described as the cell's rechargeable chemical battery.",
        explanation: {
          why_correct: "ATP (Adenosine Triphosphate) is the universal biochemical energy currency of eukaryotic cells, synthesized via ATP synthase during oxidative phosphorylation.",
          why_incorrect: "You selected an enzyme, nucleic acid, or structural lipid. While essential to the cell, they do not function as the primary transferable energy unit.",
          memory_rule: "Mighty Mitochondria = ATP energy powerhouse."
        }
      },
      {
        question: "Which organelle is directly responsible for translating mRNA transcripts into polypeptide chains?",
        options: ["Ribosomes", "Golgi Apparatus", "Lysosome", "Centrosome"],
        correctIndex: 0,
        hint: "Composed of large and small ribonucleoprotein subunits.",
        explanation: {
          why_correct: "Ribosomes bind messenger RNA (mRNA) and transfer RNA (tRNA) to catalyze peptide bond formation between amino acids.",
          why_incorrect: "The Golgi apparatus modifies, sorts, and packages already-synthesized proteins into secretory vesicles, rather than translating them from scratch.",
          memory_rule: "Ribosomes = 'Ribs' build protein muscle."
        }
      },
      {
        question: "During cellular respiration, which metabolic pathway occurs in the cytosol outside the mitochondria?",
        options: ["Krebs Citric Acid Cycle", "Electron Transport Chain", "Glycolysis", "Beta-Oxidation"],
        correctIndex: 2,
        hint: "The anaerobic splitting of 1 glucose molecule into 2 pyruvate molecules.",
        explanation: {
          why_correct: "Glycolysis occurs exclusively in the cytoplasm and requires no oxygen, producing a net yield of 2 ATP and 2 NADH per glucose.",
          why_incorrect: "The Krebs Cycle occurs in the mitochondrial matrix, and the Electron Transport Chain resides on the inner mitochondrial cristae.",
          memory_rule: "Glycolysis starts outside in the cytoplasm liquid."
        }
      },
      {
        question: "What type of chemical bond specifically stabilizes the double-helix base pairs of DNA?",
        options: ["Covalent Phosphodiester Bonds", "Hydrogen Bonds", "Ionic Salt Bridges", "Disulfide Bridges"],
        correctIndex: 1,
        hint: "Weak electrostatic interactions between electronegative atoms (A=T has 2, C≡G has 3).",
        explanation: {
          why_correct: "Complementary nitrogenous base pairs (A-T and C-G) are held together by hydrogen bonds, allowing DNA strands to unzip easily during replication.",
          why_incorrect: "Phosphodiester bonds form the strong covalent backbone of each individual strand, not the cross-strand base pairings.",
          memory_rule: "Hydrogen holds the ladder rungs together; phosphodiester builds the rails."
        }
      },
      {
        question: "Which enzyme unzips and unwinds the DNA double helix at the replication fork?",
        options: ["DNA Helicase", "DNA Ligase", "Topoisomerase", "RNA Primase"],
        correctIndex: 0,
        hint: "Breaks the hydrogen bonds ahead of DNA polymerase.",
        explanation: {
          why_correct: "DNA Helicase breaks the hydrogen bonds between bases, creating the single-stranded replication fork.",
          why_incorrect: "DNA Ligase joins Okazaki fragments on the lagging strand, while Topoisomerase relieves supercoiling strain.",
          memory_rule: "Helicase unzips the Helix."
        }
      }
    ],
    'cs': [
      {
        question: "In the SuperMemo (SM-2) algorithm, what does the Easiness Factor (EF) represent and what is its minimum bound?",
        options: ["Memory difficulty multiplier (minimum bound 1.30)", "Card failure penalty (minimum bound 0.50)", "Fixed interval constant (minimum bound 2.50)", "Logarithmic forgetting decay (minimum bound 0.00)"],
        correctIndex: 0,
        hint: "Baseline starts at 2.50 and cannot decrease below 1.30.",
        explanation: {
          why_correct: "The Easiness Factor modifies how rapidly review intervals expand. SM-2 strictly caps the minimum EF at 1.30 to prevent scheduling stalls.",
          why_incorrect: "EF is a dynamic factor rather than a fixed constant or simple failure penalty.",
          memory_rule: "SM-2 EF: starts at 2.5, floors at 1.3."
        }
      },
      {
        question: "What is the average time complexity of searching for an element in a balanced Binary Search Tree (BST)?",
        options: ["O(log n)", "O(n)", "O(1)", "O(n log n)"],
        correctIndex: 0,
        hint: "Each comparison eliminates half of the remaining subtree nodes.",
        explanation: {
          why_correct: "In a balanced BST, tree height is log2(n), so each branch comparison reduces the remaining search space by half.",
          why_incorrect: "O(n) represents an unbalanced degraded tree (linked list) or unsorted array search.",
          memory_rule: "Binary branching halves the work = logarithmic O(log n)."
        }
      },
      {
        question: "Which cognitive psychology principle explains why testing yourself by typing answers outperforms passive rereading?",
        options: ["The Testing Effect (Active Retrieval Practice)", "The Serial Position Primacy Effect", "Cognitive Dissonance Resolution", "Subliminal Conditioning"],
        correctIndex: 0,
        hint: "Roediger & Karpicke (2006) landmark memory retention research.",
        explanation: {
          why_correct: "The Testing Effect proves that the mental exertion of actively retrieving knowledge from memory consolidates neural synaptic pathways far better than passive recognition.",
          why_incorrect: "Primacy effect refers to remembering the first item on a list, not the active retrieval mechanism itself.",
          memory_rule: "Retrieval practice builds memory; rereading only builds familiarity."
        }
      }
    ]
  };

  // State Management
  const state = {
    selectedTopic: 'bio',
    selectedQuantity: 3,
    activeQuestions: [],
    userAnswers: {}, // { [questionIndex]: selectedOptionIndex }
    isGenerating: false,
    quizStartTime: null
  };

  // DOM Elements
  const el = {};

  function initElements() {
    el.setupSection = document.getElementById('quiz-setup-section');
    el.runnerSection = document.getElementById('quiz-runner-section');
    el.resultSection = document.getElementById('quiz-result-section');

    el.topicSelect = document.getElementById('quiz-topic-select');
    el.qCountBtns = document.querySelectorAll('.q-count-btn');
    el.btnStartQuiz = document.getElementById('btn-start-quiz');

    el.progressText = document.getElementById('quiz-progress-text');
    el.activeTopicBadge = document.getElementById('quiz-active-topic-badge');
    el.answeredBar = document.getElementById('quiz-answered-bar');
    el.questionsList = document.getElementById('quiz-questions-list');
    el.validationBanner = document.getElementById('quiz-validation-banner');
    el.btnSubmitQuiz = document.getElementById('btn-submit-quiz');

    // Result card elements
    el.resultPercentage = document.getElementById('result-percentage');
    el.resultFraction = document.getElementById('result-fraction');
    el.resultStatusTitle = document.getElementById('result-status-title');
    el.resultBadge = document.getElementById('result-badge');
    el.resultSummaryText = document.getElementById('result-summary-text');
    el.reviewContainer = document.getElementById('review-questions-container');
    el.btnRetakeQuiz = document.getElementById('btn-retake-quiz');
    el.supabaseSaveStatus = document.getElementById('supabase-save-status');

    // Past Results (Supabase ResultCard Module)
    el.btnViewPastResults = document.getElementById('btn-view-past-results');
    el.btnViewAllResults = document.getElementById('btn-view-all-results');
    el.pastResultsModal = document.getElementById('past-results-modal');
    el.btnCloseResultsModal = document.getElementById('btn-close-results-modal');
    el.pastResultsList = document.getElementById('past-results-list');

    // Modal elements
    el.explainModal = document.getElementById('explain-modal');
    el.btnCloseModal = document.getElementById('btn-close-modal');
    el.modalCorrectReason = document.getElementById('modal-correct-reason');
    el.modalWrongReason = document.getElementById('modal-wrong-reason');
    el.modalMemoryTip = document.getElementById('modal-memory-tip');
    el.btnConvertToCard = document.getElementById('btn-convert-to-card');
  }

  // Uploaded user documents mapped by deck ID
  let userUploadedDocs = {};

  async function loadUploadedQuizSources() {
    userUploadedDocs = {};
    try {
      if (window.FlashioraSupabase && window.FlashioraSupabase.SM2Engine) {
        const decks = await window.FlashioraSupabase.SM2Engine.getDecks();
        (decks || []).forEach(d => {
          userUploadedDocs[d.id] = {
            title: d.title || d.source_file_name || 'Uploaded Notes',
            text: (d.raw_text && d.raw_text.trim())
              ? d.raw_text
              : `${d.title}. ${d.description || ''}`
          };
        });
      }
    } catch (err) {
      console.warn('Could not load uploaded decks for Quiz:', err);
    }

    if (el.topicSelect) {
      const ids = Object.keys(userUploadedDocs);
      if (ids.length === 0) {
        el.topicSelect.innerHTML = '<option value="">No uploaded documents — Upload PDF on Dashboard</option>';
        state.selectedTopic = '';
      } else {
        el.topicSelect.innerHTML = ids.map(id =>
          `<option value="${id}">${userUploadedDocs[id].title}</option>`
        ).join('');
        state.selectedTopic = ids[0];
        el.topicSelect.value = ids[0];
      }
    }
  }

  /**
   * Fetch generated questions from backend API using the user's uploaded document
   */
  let lastQuizFetchError = '';

  async function fetchQuestions(topicKey, count) {
    lastQuizFetchError = '';
    const uploadedDoc = userUploadedDocs[topicKey];
    const textToProcess = uploadedDoc ? uploadedDoc.text : '';

    if (!textToProcess) {
      lastQuizFetchError = 'No readable document text found.';
      return [];
    }

    try {
      const authHeaders = (window.FlashioraSupabase && typeof window.FlashioraSupabase.getAuthHeaders === 'function')
        ? await window.FlashioraSupabase.getAuthHeaders()
        : {};
      const res = await fetch('/api/quiz/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          text: textToProcess,
          count: count,
          difficulty: 'medium'
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.questions) && data.questions.length > 0) {
        // Normalize options and indices
        return data.questions.map(q => ({
          question: q.question,
          options: q.options,
          correctIndex: q.correct_index !== undefined ? q.correct_index : 0,
          hint: q.hint || "Review core concepts from your uploaded notes.",
          explanation: null // will be fetched on demand via /api/quiz/explain
        }));
      }
      lastQuizFetchError = data.error || `Server returned HTTP ${res.status}`;
    } catch (err) {
      console.warn('Backend API /api/quiz/generate unavailable:', err);
      lastQuizFetchError = 'Could not reach the Flashiora AI server.';
    }

    return [];
  }

  /**
   * Start Quiz Session
   */
  async function startQuiz() {
    if (state.isGenerating) return;

    const count = state.selectedQuantity;
    const topic = el.topicSelect ? el.topicSelect.value : state.selectedTopic;

    if (!topic || !userUploadedDocs[topic]) {
      alert('📁 Please upload a PDF or study notes on the Dashboard first to generate an AI Quiz from your material!');
      window.location.href = 'index.html';
      return;
    }

    state.isGenerating = true;

    el.btnStartQuiz.disabled = true;
    el.btnStartQuiz.innerHTML = '<span>Generating AI MCQs...</span><span class="spinner-inline">⏳</span>';

    state.activeQuestions = await fetchQuestions(topic, count);
    if (!state.activeQuestions || state.activeQuestions.length === 0) {
      state.isGenerating = false;
      el.btnStartQuiz.disabled = false;
      el.btnStartQuiz.innerHTML = '<span>Generate &amp; Start Quiz</span><span>🚀</span>';
      alert(`⚠️ Could not generate quiz questions with Gemini AI:\n${lastQuizFetchError || 'Please check your connection and try again.'}`);
      return;
    }
    state.userAnswers = {};
    state.quizStartTime = Date.now();

    const topicName = el.topicSelect?.options[el.topicSelect.selectedIndex]?.text || 'Study Notes';
    if (el.activeTopicBadge) el.activeTopicBadge.textContent = topicName;

    // Trigger notification once per quiz generation
    if (window.FlashioraNotify) {
      window.FlashioraNotify.notify({
        title: 'AI Quiz Ready! 📝',
        message: `Your ${state.activeQuestions.length}-question quiz on "${topicName}" is ready!`,
        link: 'quiz.html',
        icon: '📝',
        dedupeKey: `quiz_ready_${topic}_${state.activeQuestions.length}`
      });
    }

    state.isGenerating = false;
    el.btnStartQuiz.disabled = false;
    el.btnStartQuiz.innerHTML = '<span>Generate &amp; Start Quiz</span><span>🚀</span>';

    // Switch View: Hide setup, show scrollable single-page runner
    el.setupSection.style.display = 'none';
    el.resultSection.style.display = 'none';
    el.runnerSection.style.display = 'flex';
    if (el.validationBanner) {
      el.validationBanner.style.display = 'none';
      el.validationBanner.textContent = '';
    }

    renderAllQuestions();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updateQuizProgress() {
    const total = state.activeQuestions.length;
    const answered = Object.keys(state.userAnswers).length;
    if (el.progressText) {
      el.progressText.textContent = `Answered ${answered} of ${total} Questions`;
    }
    if (el.answeredBar) {
      const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
      el.answeredBar.style.width = `${pct}%`;
    }
  }

  /**
   * Render ALL quiz questions on one scrollable page
   */
  function renderAllQuestions() {
    if (!el.questionsList) return;
    el.questionsList.innerHTML = '';
    const letters = ['A', 'B', 'C', 'D'];

    state.activeQuestions.forEach((q, qIdx) => {
      const card = document.createElement('div');
      card.className = 'quiz-question-card';
      card.id = `quiz-q-card-${qIdx}`;

      const selectedOpt = state.userAnswers[qIdx];
      const isAnswered = selectedOpt !== undefined;

      const optionsHtml = q.options.map((optText, optIdx) => {
        const inputId = `q_${qIdx}_opt_${optIdx}`;
        const checkedAttr = selectedOpt === optIdx ? 'checked' : '';
        return `
          <li class="mcq-option-item">
            <input
              type="radio"
              name="q_option_${qIdx}"
              id="${inputId}"
              class="mcq-option-input"
              value="${optIdx}"
              ${checkedAttr}
            >
            <label for="${inputId}" class="mcq-option-label">
              <span class="mcq-letter-badge">${letters[optIdx]}</span>
              <span>${optText}</span>
            </label>
          </li>
        `;
      }).join('');

      card.innerHTML = `
        <div class="quiz-q-top">
          <span class="badge badge-primary">Question ${qIdx + 1} of ${state.activeQuestions.length}</span>
          <span class="quiz-q-status ${isAnswered ? 'answered' : ''}" id="quiz-q-status-${qIdx}">
            ${isAnswered ? 'Answered ✓' : 'Select an answer'}
          </span>
        </div>
        <h2 class="question-prompt">${q.question}</h2>
        <ul class="mcq-options-list">${optionsHtml}</ul>
      `;

      card.querySelectorAll('.mcq-option-input').forEach(input => {
        input.addEventListener('change', (e) => {
          state.userAnswers[qIdx] = parseInt(e.target.value, 10);
          card.classList.remove('unanswered-error');
          const statusEl = document.getElementById(`quiz-q-status-${qIdx}`);
          if (statusEl) {
            statusEl.className = 'quiz-q-status answered';
            statusEl.textContent = 'Answered ✓';
          }
          if (el.validationBanner && Object.keys(state.userAnswers).length === state.activeQuestions.length) {
            el.validationBanner.style.display = 'none';
          }
          updateQuizProgress();
        });
      });

      el.questionsList.appendChild(card);
    });

    updateQuizProgress();
  }

  /**
   * Validate all questions are answered before allowing submission
   */
  function handleSubmitQuiz() {
    const missingIndices = [];
    state.activeQuestions.forEach((_, idx) => {
      const card = document.getElementById(`quiz-q-card-${idx}`);
      const statusEl = document.getElementById(`quiz-q-status-${idx}`);
      if (state.userAnswers[idx] === undefined) {
        missingIndices.push(idx);
        card?.classList.add('unanswered-error');
        if (statusEl) {
          statusEl.className = 'quiz-q-status missing';
          statusEl.textContent = 'Required';
        }
      } else {
        card?.classList.remove('unanswered-error');
      }
    });

    if (missingIndices.length > 0) {
      const missingNums = missingIndices.map(i => `Q${i + 1}`).join(', ');
      if (el.validationBanner) {
        el.validationBanner.style.display = 'block';
        el.validationBanner.textContent = `⚠️ Please complete all quiz questions before submitting. Unanswered: ${missingNums}`;
      }
      const firstMissingCard = document.getElementById(`quiz-q-card-${missingIndices[0]}`);
      firstMissingCard?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    finishQuiz();
  }

  /**
   * Complete Quiz & Render Comprehensive Result Card
   */
  function finishQuiz() {
    el.runnerSection.style.display = 'none';
    el.resultSection.style.display = 'flex';

    // Calculate score
    let correctCount = 0;
    state.activeQuestions.forEach((q, idx) => {
      if (state.userAnswers[idx] === q.correctIndex) {
        correctCount++;
      }
    });

    const total = state.activeQuestions.length;
    const successRate = total > 0 ? Math.round((correctCount / total) * 100) : 0;

    el.resultPercentage.textContent = `${successRate}%`;
    el.resultFraction.textContent = `${correctCount} of ${total} Correct`;

    // Performance Badges
    if (successRate >= 80) {
      el.resultBadge.className = 'badge badge-success mastery-badge';
      el.resultBadge.textContent = 'Concept Master 🏆';
      el.resultStatusTitle.textContent = 'Outstanding Mastery!';
      el.resultSummaryText.textContent = 'Superb recall! You demonstrated command of these academic concepts.';
    } else if (successRate >= 50) {
      el.resultBadge.className = 'badge badge-warning mastery-badge';
      el.resultBadge.textContent = 'Good Foundation 📚';
      el.resultStatusTitle.textContent = 'Good Effort!';
      el.resultSummaryText.textContent = 'Solid baseline. Review missed questions below with targeted AI explanations.';
    } else {
      el.resultBadge.className = 'badge badge-danger mastery-badge';
      el.resultBadge.textContent = 'Needs Review 🔄';
      el.resultStatusTitle.textContent = 'Conceptual Gaps Detected';
      el.resultSummaryText.textContent = 'Focus on understanding the fundamental mechanics behind each missed question.';
    }

    // Log study activity in streak tracker
    if (window.FlashioraTracker && typeof window.FlashioraTracker.logActivity === 'function') {
      window.FlashioraTracker.logActivity('quiz_session');
    }

    // Render Question Breakdown with "Explain Why" buttons
    renderBreakdownList();

    // Trigger Notification: Quiz Completed
    if (window.FlashioraNotify) {
      window.FlashioraNotify.notify({
        title: 'Quiz Finished! 🏆',
        message: `You scored ${correctCount}/${total} (${successRate}%). Result card saved!`,
        link: 'quiz.html',
        icon: '🏆',
        dedupeKey: `quiz_finished_${state.quizStartTime || Date.now()}`
      });
    }

    // Persist Result Card to Supabase Cloud Database (Module B: ResultCard)
    saveResultCardToSupabase(correctCount, total, successRate);
  }

  /**
   * Persist Result Card to Supabase Cloud Database
   */
  async function saveResultCardToSupabase(correctCount, total, successRate) {
    if (!el.supabaseSaveStatus) return;

    if (!window.FlashioraSupabase || !window.FlashioraSupabase.ResultCard) {
      el.supabaseSaveStatus.textContent = '☁️ Supabase Cloud DB Ready';
      return;
    }

    el.supabaseSaveStatus.textContent = '☁️ Syncing result card to Supabase Cloud...';
    el.supabaseSaveStatus.style.background = 'rgba(99, 102, 241, 0.15)';
    el.supabaseSaveStatus.style.color = 'var(--primary-color)';

    try {
      const selectedDeckId = (el.topicSelect && el.topicSelect.value) ? el.topicSelect.value : (state.selectedTopic || null);
      const topicText = el.topicSelect?.options[el.topicSelect.selectedIndex]?.text || 'General Quiz';
      const questionsPayload = state.activeQuestions.map((q, idx) => ({
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        selectedIndex: state.userAnswers[idx] !== undefined ? state.userAnswers[idx] : null,
        isCorrect: state.userAnswers[idx] === q.correctIndex,
        explanation: q.explanation || null
      }));

      await window.FlashioraSupabase.ResultCard.saveResultCard({
        deckId: selectedDeckId,
        quizTitle: `${topicText} (${total} Qs)`,
        totalQuestions: total,
        score: correctCount,
        percentage: successRate,
        statusTitle: el.resultStatusTitle?.textContent || 'Quiz Completed',
        summaryText: el.resultSummaryText?.textContent || '',
        questionsPayload
      });

      localStorage.setItem('flashiora_last_quiz_sync', String(Date.now()));
      el.supabaseSaveStatus.textContent = '☁️ Result Card Saved & Quiz Mastery Updated ✅';
      el.supabaseSaveStatus.style.background = 'rgba(16, 185, 129, 0.15)';
      el.supabaseSaveStatus.style.color = '#10b981';
    } catch (err) {
      console.warn('Could not save result card to Supabase:', err);
      el.supabaseSaveStatus.textContent = err.message.includes('signed in')
        ? '⚠️ Sign in to save result cards to your Cloud account'
        : '⚠️ Supabase Sync: ' + (err.message || 'Offline');
      el.supabaseSaveStatus.style.background = 'rgba(239, 68, 68, 0.15)';
      el.supabaseSaveStatus.style.color = '#ef4444';
    }
  }

  /**
   * Open Past Result Cards Modal & Fetch from Supabase
   */
  async function openPastResultsModal() {
    if (!el.pastResultsModal || !el.pastResultsList) return;

    el.pastResultsModal.classList.add('active');
    el.pastResultsList.innerHTML = `
      <div style="text-align: center; padding: 2rem; color: var(--text-secondary);">
        <div class="spinner" style="margin: 0 auto 1rem; width: 28px; height: 28px; border: 3px solid rgba(99,102,241,0.2); border-top-color: var(--primary-color); border-radius: 50%; animation: spin 0.8s linear infinite;"></div>
        <p>Fetching saved result cards from Supabase Cloud Database...</p>
      </div>
    `;

    if (!window.FlashioraSupabase || !window.FlashioraSupabase.ResultCard) {
      el.pastResultsList.innerHTML = `
        <div style="text-align: center; padding: 2rem; color: var(--text-secondary);">
          <p>Supabase client not initialized. Please configure Supabase credentials in .env.</p>
        </div>
      `;
      return;
    }

    try {
      const results = await window.FlashioraSupabase.ResultCard.getResultCards(30);

      if (!results || results.length === 0) {
        el.pastResultsList.innerHTML = `
          <div style="text-align: center; padding: 2.5rem; color: var(--text-secondary);">
            <div style="font-size: 2.5rem; margin-bottom: 0.5rem;">📊</div>
            <h4>No Saved Result Cards Found</h4>
            <p style="font-size: 0.85rem; margin-top: 0.4rem;">Complete a quiz while logged in to automatically persist and track your scores in Supabase Cloud!</p>
          </div>
        `;
        return;
      }

      el.pastResultsList.innerHTML = '';
      results.forEach((item) => {
        const itemCard = document.createElement('div');
        itemCard.style.cssText = `
          background: var(--bg-surface);
          border: 1px solid var(--border-color);
          border-radius: 8px;
          padding: 1rem;
          margin-bottom: 0.75rem;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1rem;
        `;

        const dateStr = item.created_at ? new Date(item.created_at).toLocaleString() : 'Recent';
        const pctClass = item.percentage >= 80 ? '#10b981' : (item.percentage >= 50 ? '#f59e0b' : '#ef4444');

        itemCard.innerHTML = `
          <div style="flex: 1;">
            <div style="display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.25rem;">
              <strong style="color: var(--text-primary); font-size: 0.95rem;">${item.quiz_title}</strong>
              <span style="font-size: 0.75rem; padding: 0.15rem 0.5rem; border-radius: 999px; background: rgba(99,102,241,0.12); color: var(--primary-color); font-weight: 600;">
                ${dateStr}
              </span>
            </div>
            <p style="font-size: 0.82rem; color: var(--text-secondary); margin: 0;">
              Score: <strong>${item.score} / ${item.total_questions}</strong> (${item.status_title || 'Completed'})
            </p>
          </div>
          <div style="display: flex; align-items: center; gap: 0.75rem;">
            <div style="font-size: 1.25rem; font-weight: 800; color: ${pctClass};">
              ${item.percentage}%
            </div>
            <button class="btn btn-outline btn-sm btn-delete-result" data-id="${item.id}" title="Delete result" style="padding: 0.35rem 0.65rem; color: #ef4444; border-color: rgba(239,68,68,0.3);">
              🗑️
            </button>
          </div>
        `;

        // Handle delete
        itemCard.querySelector('.btn-delete-result')?.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (confirm('Delete this saved result card from Supabase Cloud?')) {
            try {
              await window.FlashioraSupabase.ResultCard.deleteResultCard(item.id);
              itemCard.remove();
            } catch (err) {
              alert('Failed to delete: ' + err.message);
            }
          }
        });

        el.pastResultsList.appendChild(itemCard);
      });
    } catch (err) {
      el.pastResultsList.innerHTML = `
        <div style="text-align: center; padding: 2rem; color: #ef4444;">
          <p>⚠️ Error fetching result cards: ${err.message}</p>
        </div>
      `;
    }
  }

  /**
   * Render Review Breakdown List
   */
  function renderBreakdownList() {
    el.reviewContainer.innerHTML = '';

    state.activeQuestions.forEach((q, idx) => {
      const userChoice = state.userAnswers[idx];
      const isCorrect = userChoice === q.correctIndex;
      const card = document.createElement('div');
      card.className = 'review-question-card';

      const userPickText = userChoice !== undefined ? q.options[userChoice] : "No answer selected (Time Expired)";
      const correctPickText = q.options[q.correctIndex];

      card.innerHTML = `
        <div class="review-question-header">
          <h4>${idx + 1}. ${q.question}</h4>
          <span class="review-status-pill ${isCorrect ? 'badge-success' : 'badge-danger'}">
            ${isCorrect ? 'Correct ✅' : 'Missed ❌'}
          </span>
        </div>

        <div class="review-answers-grid">
          <div class="user-pick-box ${isCorrect ? '' : 'wrong'}">
            <strong style="display: block; font-size: 0.8rem; margin-bottom: 0.2rem;">Your Choice:</strong>
            <span>${userPickText}</span>
          </div>
          <div class="correct-pick-box">
            <strong style="display: block; font-size: 0.8rem; margin-bottom: 0.2rem;">Correct Answer:</strong>
            <span>${correctPickText}</span>
          </div>
        </div>

        ${!isCorrect ? `
          <div style="display: flex; gap: 0.75rem; align-items: center; margin-top: 0.5rem; flex-wrap: wrap;">
            <button type="button" class="btn-explain-why" data-qindex="${idx}">
              <span>💡 Explain Why (AI Breakdown)</span>
            </button>
            <button type="button" class="btn btn-outline btn-sm btn-quick-flashcard" data-qindex="${idx}">
              <span>+ Convert to SM-2 Card</span>
            </button>
          </div>
        ` : ''}
      `;

      // Attach event listener to "Explain Why" button
      if (!isCorrect) {
        card.querySelector('.btn-explain-why')?.addEventListener('click', () => {
          handleExplainWhy(idx);
        });

        card.querySelector('.btn-quick-flashcard')?.addEventListener('click', (e) => {
          convertToFlashcard(idx, e.currentTarget);
        });
      }

      el.reviewContainer.appendChild(card);
    });
  }

  /**
   * Handle On-Demand AI "Explain Why" Remedial Diagnostic
   */
  async function handleExplainWhy(idx) {
    const q = state.activeQuestions[idx];
    if (!q) return;

    const userChoice = state.userAnswers[idx];

    // Show modal in loading state
    el.modalCorrectReason.textContent = "Analyzing textual evidence with Gemini AI...";
    el.modalWrongReason.textContent = "Diagnosing conceptual trap...";
    el.modalMemoryTip.textContent = "Formulating 1-sentence mnemonic...";
    el.explainModal.classList.add('active');

    // Store current question index on modal for 1-click conversion
    el.explainModal.setAttribute('data-active-q', idx);

    let explanation = q.explanation;
    let errorMsg = '';

    // Fetch from backend API if not already cached
    if (!explanation) {
      try {
        const activeDoc = el.topicSelect?.value ? userUploadedDocs[el.topicSelect.value] : null;
        const res = await fetch('/api/quiz/explain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: q.question,
            options: q.options,
            correctIndex: q.correctIndex,
            selectedIndex: userChoice !== undefined ? userChoice : 0,
            contextText: activeDoc ? activeDoc.text : ''
          })
        });

        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success && data.data) {
          explanation = data.data;
          q.explanation = explanation; // cache on object
        } else {
          errorMsg = data.error || `AI service returned HTTP ${res.status}`;
        }
      } catch (err) {
        console.warn('API /api/quiz/explain unreachable:', err);
        errorMsg = 'Could not reach the Flashiora AI server. Please check your connection and try again.';
      }
    }

    if (!explanation) {
      el.modalCorrectReason.textContent = `⚠️ AI diagnostic unavailable: ${errorMsg}`;
      el.modalWrongReason.textContent = 'Please close and try clicking Explain Why again.';
      el.modalMemoryTip.textContent = 'AI explanation could not be loaded.';
      return;
    }

    // Populate Modal
    el.modalCorrectReason.textContent = explanation.why_correct;
    el.modalWrongReason.textContent = explanation.why_incorrect;
    el.modalMemoryTip.textContent = `"${explanation.memory_rule}"`;

    // Trigger Notification: Explanation Ready
    if (window.FlashioraNotify) {
      window.FlashioraNotify.notify({
        title: 'Explanation Ready! 💡',
        message: `AI diagnostic breakdown for Question #${idx + 1} is ready!`,
        link: 'quiz.html',
        icon: '💡'
      });
    }
  }

  /**
   * Convert Missed MCQ directly into an Active Recall SM-2 Flashcard (Supabase SM2Engine)
   */
  async function convertToFlashcard(idx, triggerBtn) {
    const q = state.activeQuestions[idx];
    if (!q) return;

    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.innerHTML = '<span>Saving to Cloud...</span>';
    }

    try {
      if (window.FlashioraSupabase && window.FlashioraSupabase.SM2Engine) {
        const decks = await window.FlashioraSupabase.SM2Engine.getDecks();
        let targetDeck = decks.length > 0 ? decks[0] : null;

        if (!targetDeck) {
          targetDeck = await window.FlashioraSupabase.SM2Engine.createDeck({
            title: 'Remedial Quiz Review Cards',
            subject: 'General Review',
            description: 'Created automatically from missed quiz questions.'
          });
        }

        if (targetDeck && targetDeck.id) {
          await window.FlashioraSupabase.SM2Engine.createFlashcard({
            deckId: targetDeck.id,
            question: q.question,
            expectedAnswer: q.options[q.correctIndex],
            hint: q.hint || 'Remedial review from MCQ Quiz session.'
          });

          if (triggerBtn) {
            triggerBtn.innerHTML = '<span>✓ Saved to Supabase!</span>';
            triggerBtn.classList.remove('btn-outline');
            triggerBtn.classList.add('btn-success');
          }

          if (window.FlashioraNotify) {
            window.FlashioraNotify.notify({
              title: 'Flashcard Saved! 🎴',
              message: 'Missed MCQ converted into an SM-2 active recall card.',
              link: 'flashcards.html',
              icon: '🎴'
            });
          }
          return;
        }
      }
    } catch (e) {
      console.warn('Could not save flashcard to Supabase:', e);
      if (triggerBtn) {
        triggerBtn.innerHTML = '<span>⚠️ Login to save to Cloud</span>';
      }
    }
  }

  /**
   * Bind DOM Events
   */
  function bindEvents() {
    // Quantity Selectors
    el.qCountBtns.forEach(btn => {
      btn.addEventListener('click', function () {
        el.qCountBtns.forEach(b => b.classList.remove('active'));
        this.classList.add('active');
        state.selectedQuantity = parseInt(this.getAttribute('data-count'), 10);
      });
    });

    // Start Quiz
    el.btnStartQuiz?.addEventListener('click', startQuiz);

    // Submit All Answers (blocks submission until all questions are answered)
    el.btnSubmitQuiz?.addEventListener('click', handleSubmitQuiz);

    // Retake Quiz
    el.btnRetakeQuiz?.addEventListener('click', () => {
      el.resultSection.style.display = 'none';
      el.setupSection.style.display = 'block';
    });

    // Past Result Cards Modal (Supabase ResultCard)
    el.btnViewPastResults?.addEventListener('click', openPastResultsModal);
    el.btnViewAllResults?.addEventListener('click', openPastResultsModal);
    el.btnCloseResultsModal?.addEventListener('click', () => {
      el.pastResultsModal?.classList.remove('active');
    });
    el.pastResultsModal?.addEventListener('click', (e) => {
      if (e.target === el.pastResultsModal) {
        el.pastResultsModal.classList.remove('active');
      }
    });

    // Close Modal
    el.btnCloseModal?.addEventListener('click', () => {
      el.explainModal?.classList.remove('active');
    });

    el.explainModal?.addEventListener('click', (e) => {
      if (e.target === el.explainModal) {
        el.explainModal.classList.remove('active');
      }
    });

    // Convert to card from inside modal
    el.btnConvertToCard?.addEventListener('click', () => {
      const qIdx = parseInt(el.explainModal.getAttribute('data-active-q'), 10);
      if (!isNaN(qIdx)) {
        convertToFlashcard(qIdx, el.btnConvertToCard);
      }
    });
  }

  // Initialize
  document.addEventListener('DOMContentLoaded', async () => {
    initElements();
    bindEvents();
    await loadUploadedQuizSources();

    if (window.FlashioraSupabase && typeof window.FlashioraSupabase.onReady === 'function') {
      window.FlashioraSupabase.onReady(() => {
        loadUploadedQuizSources();
      });
    }
  });

  window.addEventListener('flashiora:user-changed', () => {
    loadUploadedQuizSources();
  });

  // Global Export
  window.FlashioraQuiz = {
    state,
    startQuiz,
    finishQuiz,
    fetchQuestions
  };
})();
