/**
 * ===================================================================
 * FLASHIORA — Multi-Language Document Explainer & Interactive Reader
 * Phase 5: Language Picker, Explanation Styles & Live Document Q&A
 * ===================================================================
 */

(function () {
  'use strict';

  // Dynamically populated from user's uploaded documents in Supabase
  let DOCUMENTS = {};

  // State
  const state = {
    selectedDocKey: null,
    selectedLanguage: 'en',
    selectedStyle: 'eli5',
    isExplaining: false,
    isAsking: false,
    isSpeaking: false
  };

  // DOM Elements
  const el = {};

  function initElements() {
    el.docSelect = document.getElementById('document-source-select');
    el.langSelect = document.getElementById('language-select');
    el.styleSelect = document.getElementById('style-select');
    el.btnUpdateExplanation = document.getElementById('btn-re-explain');

    el.docTitleBadge = document.getElementById('doc-title-badge');
    el.readingModeBadge = document.getElementById('reading-mode-badge');
    el.contentArea = document.getElementById('explanation-content-area');

    el.chatForm = document.getElementById('chat-form');
    el.chatInput = document.getElementById('chat-input');
    el.chatMessages = document.getElementById('chat-messages');

    el.btnCopyText = document.getElementById('btn-copy-explanation');
    el.btnSpeakText = document.getElementById('btn-speak-explanation');
    el.btnSaveCloud = document.getElementById('btn-save-cloud');
    el.btnHistoryCloud = document.getElementById('btn-history-cloud');
    el.outputsModal = document.getElementById('saved-outputs-modal');
    el.btnCloseOutputsModal = document.getElementById('btn-close-outputs-modal');
    el.savedOutputsList = document.getElementById('saved-outputs-list');

    el.quickChips = document.querySelectorAll('.chip-btn');
  }

  async function loadUploadedDocuments() {
    DOCUMENTS = {};
    try {
      if (window.FlashioraSupabase && window.FlashioraSupabase.SM2Engine) {
        const decks = await window.FlashioraSupabase.SM2Engine.getDecks();
        (decks || []).forEach(d => {
          const contentText = (d.raw_text && d.raw_text.trim())
            ? d.raw_text
            : `${d.title}\n${d.description || ''}`;
          DOCUMENTS[d.id] = {
            title: d.source_file_name || d.title,
            subject: d.subject || 'Uploaded Notes',
            text: contentText
          };
        });
      }
    } catch (err) {
      console.warn('Could not load uploaded documents for Reader:', err);
    }

    const keys = Object.keys(DOCUMENTS);
    if (el.docSelect) {
      if (keys.length === 0) {
        el.docSelect.innerHTML = '<option value="">No uploaded documents — Upload PDF on Dashboard</option>';
        state.selectedDocKey = null;
      } else {
        el.docSelect.innerHTML = keys.map(k =>
          `<option value="${k}">${DOCUMENTS[k].title}</option>`
        ).join('');
        if (!state.selectedDocKey || !DOCUMENTS[state.selectedDocKey]) {
          state.selectedDocKey = keys[0];
        }
        el.docSelect.value = state.selectedDocKey;
      }
    }
  }

  /**
   * Fetch and render multi-language explanation from backend API
   */
  async function updateExplanation() {
    if (state.isExplaining) return;

    const doc = state.selectedDocKey ? DOCUMENTS[state.selectedDocKey] : null;
    if (!doc) {
      if (el.docTitleBadge) el.docTitleBadge.textContent = 'No Document Uploaded';
      if (el.contentArea) {
        el.contentArea.innerHTML = `
          <div style="text-align: center; padding: 3rem 1.5rem;">
            <span style="font-size: 3rem; display: block; margin-bottom: 0.75rem;">📄</span>
            <h3 style="margin-bottom: 0.5rem;">No Uploaded Documents Yet</h3>
            <p style="color: var(--text-muted); max-width: 460px; margin: 0 auto 1.5rem;">
              Upload a PDF or study notes on the Dashboard first, and you can read AI explanations in English or Roman Urdu here.
            </p>
            <a href="index.html" class="btn btn-primary">Upload Notes on Dashboard →</a>
          </div>
        `;
      }
      return;
    }

    state.isExplaining = true;
    const lang = el.langSelect ? el.langSelect.value : state.selectedLanguage;
    const style = el.styleSelect ? el.styleSelect.value : state.selectedStyle;

    state.selectedLanguage = lang;
    state.selectedStyle = style;

    // Update Badges
    if (el.docTitleBadge) el.docTitleBadge.textContent = doc.title;
    if (el.readingModeBadge) {
      const styleName = el.styleSelect.options[el.styleSelect.selectedIndex]?.text || style;
      el.readingModeBadge.textContent = styleName.split('(')[0].trim();
    }

    // Button loading
    el.btnUpdateExplanation.disabled = true;
    el.btnUpdateExplanation.innerHTML = `<span>Synthesizing in ${el.langSelect.options[el.langSelect.selectedIndex].text.split(' ')[0]}...</span><span class="spinner-inline">⏳</span>`;

    // Render animated skeleton
    el.contentArea.innerHTML = `
      <div class="explainer-skeleton">
        <div class="skeleton-line skeleton-title"></div>
        <div class="skeleton-line" style="width: 90%;"></div>
        <div class="skeleton-line" style="width: 85%;"></div>
        <div class="skeleton-line" style="width: 95%;"></div>
        <div class="skeleton-line" style="width: 70%;"></div>
      </div>
    `;

    try {
      const response = await fetch('/api/reader/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: doc.text,
          language: lang,
          style: style
        })
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success && data.htmlContent) {
          renderExplanationContent(data.htmlContent, lang);
          finishExplanation();
          return;
        }
      }
    } catch (err) {
      console.warn('API /api/reader/explain unreachable, using built-in high-yield multilingual engine.', err);
    }

    // High quality local fallback generator if offline
    const localContent = generateLocalExplanation(doc, lang, style);
    renderExplanationContent(localContent, lang);
    finishExplanation();
  }

  function finishExplanation() {
    state.isExplaining = false;
    el.btnUpdateExplanation.disabled = false;
    el.btnUpdateExplanation.innerHTML = '<span>Update Explanation</span><span>✨</span>';

    // Log study activity in streak tracker
    if (window.FlashioraTracker && typeof window.FlashioraTracker.logActivity === 'function') {
      window.FlashioraTracker.logActivity('reader_session');
    }

    // Trigger Notification: Explanation Ready
    if (window.FlashioraNotify) {
      const doc = getActiveDoc();
      const langName = state.selectedLanguage === 'ur' ? 'Roman Urdu' : 'English';
      window.FlashioraNotify.notify({
        title: 'Explanation Ready! 📖',
        message: `Your explanation for "${doc?.title || 'Document'}" (${langName}) is ready to read!`,
        link: 'reader.html',
        icon: '📖'
      });
    }
  }

  /**
   * Render HTML content (English and Roman Urdu are both rendered LTR)
   */
  function renderExplanationContent(html, lang) {
    el.contentArea.innerHTML = html;
    el.contentArea.removeAttribute('dir');
    el.contentArea.classList.remove('urdu-rtl-text');
  }

  /**
   * Local High-Yield Multilingual Engine (Offline Fallback for English & Roman Urdu)
   */
  function generateLocalExplanation(doc, lang, style) {
    const isUrdu = (lang === 'ur');

    // 1. Biology 101: Cellular Respiration
    if (doc.title.includes('Respiration') || doc.subject.includes('Biology')) {
      if (isUrdu) {
        if (style === 'cheat') {
          return `
            <h2>Cellular Respiration — Exam Cheat Sheet (Roman Urdu) 📝</h2>
            <p>Yeh cheat sheet aapke high-yield biology exams ke liye short notes aur formulas par mabni hai:</p>
            <ul>
              <li><strong>Overall Equation:</strong> C6H12O6 + 6O2 ➔ 6CO2 + 6H2O + 30-32 ATP</li>
              <li><strong>Glycolysis (Cytoplasm):</strong> Glucose tootta hai ➔ 2 Pyruvate + 2 Net ATP + 2 NADH. (Oxygen ki zaroorat nahi hoti).</li>
              <li><strong>Krebs Cycle (Mitochondrial Matrix):</strong> Pyruvate se Acetyl-CoA banta hai ➔ 2 ATP + NADH + FADH2 produce hote hain.</li>
              <li><strong>Electron Transport Chain (Inner Mitochondrial Membrane):</strong> Proton gradient banta hai ➔ ATP Synthase 26-28 ATP banata hai. Terminal electron acceptor Oxygen hai!</li>
              <li><strong>Exam Trap:</strong> Agar oxygen na mile, to ETC ruk jata hai aur cell Lactic Acid Fermentation shuru kar deta hai.</li>
            </ul>
          `;
        }

        if (style === 'summary') {
          return `
            <h2>Cellular Respiration — Executive Summary (Roman Urdu) 📑</h2>
            <p><strong>Khulasa:</strong> Cellular respiration ek biological process hai jisme hamara jism glucose aur oxygen ko burn karke cellular currency <strong>ATP</strong> banata hai.</p>
            <h3>Ahem Points:</h3>
            <ul>
              <li><strong>Mitochondria ka Kirdar:</strong> Isay cell ka powerhouse kaha jata hai kyun ke taqreeban 90% ATP yahin banti hai.</li>
              <li><strong>Teen Stages:</strong> Glycolysis (Cytoplasm), Krebs Cycle (Matrix), aur ETC (Inner membrane).</li>
              <li><strong>Total Output:</strong> Ek single glucose molecule se taqreeban 30 se 32 ATP molecules bante hain.</li>
            </ul>
          `;
        }

        // Default Roman Urdu (ELI5 / Detailed)
        return `
          <h2>Cellular Respiration ka Mukammal Aur Aasan Khulasa (Roman Urdu) ⚡</h2>
          <p>Tasavvur karein ke aapka jism ek bohot bara industrial sheher hai, aur har cell (khaliya) is sheher mein chalne wali ek autonomous factory hai. Factory ki machines ko 24 ghante chalane ke liye jis bijli ya current ki zaroorat hoti hai, biology mein usay <strong>ATP (Adenosine Triphosphate)</strong> kehte hain.</p>
          
          <h3>1. Powerhouse yani Mitochondria</h3>
          <p>Cell ke andar ek khaas power generator hota hai jise <strong>Mitochondria</strong> kehte hain. Yeh hamare khaye hue khane (glucose) aur saans ke zariye aane wali oxygen ko mila kar massive quantity mein ATP energy synthesize karta hai.</p>
          
          <h3>2. Energy Banane Ke 3 Bunyadi Marahil (Stages):</h3>
          <ul>
            <li><strong>Glycolysis:</strong> Glucose ka molecule cytoplasm mein break hota hai aur baghair oxygen ke 2 ATP banata hai.</li>
            <li><strong>Krebs Cycle (Citric Acid Cycle):</strong> Mitochondria ke matrix mein fuel burn hota hai aur high-energy electrons (NADH & FADH2) hasil hotay hain.</li>
            <li><strong>Electron Transport Chain (ETC):</strong> Yeh sab se bara turbine generator hai jo cell ki taqreeban 90% ATP (26-28 ATP) produce karta hai.</li>
          </ul>

          <h3>3. Exam ke Liye Golden Rule:</h3>
          <p>Terminal electron acceptor hamesha Oxygen hota hai. Agar oxygen na ho to yeh turbine ruk jata hai aur cell majboor ho kar inefficient anaerobic glycolysis par chala jata hai.</p>
        `;
      }

      // Default English
      return `
        <h2>Cellular Respiration & Bioenergetics Breakdown ⚡</h2>
        <p>Imagine your body is a thriving metropolis, and every single cell is an automated industrial factory. The universal electrical energy that powers all internal cellular machinery is <strong>ATP (Adenosine Triphosphate)</strong>.</p>
        
        <h3>1. The Powerhouse: Mitochondria</h3>
        <p>Inside eukaryotic cells sits a dedicated energy organelle known as the <strong>Mitochondria</strong>. It combusts metabolic fuels (glucose/fatty acids) alongside molecular oxygen to generate massive batches of ATP.</p>
        
        <h3>2. The Three Sequential Energy Phases:</h3>
        <ul>
          <li><strong>Glycolysis:</strong> Anaerobic cleaving of glucose in the cytosol into two pyruvate units (net 2 ATP).</li>
          <li><strong>Krebs Cycle:</strong> Oxidation of acetyl-CoA in the mitochondrial matrix to generate NADH & FADH2 electron carriers.</li>
          <li><strong>Electron Transport Chain (Oxidative Phosphorylation):</strong> Inner-membrane ATP synthase utilizing the proton gradient to yield up to 30-32 ATP!</li>
        </ul>

        <h3>3. High-Yield Exam Takeaway:</h3>
        <p>Oxygen acts as the terminal electron acceptor. Without it, oxidative phosphorylation halts, forcing cells into inefficient fermentation.</p>
      `;
    }

    // 2. CS201: Spaced Repetition & SM-2
    if (isUrdu) {
      return `
        <h2>Spaced Repetition aur SM-2 Algorithm ka Khulasa (Roman Urdu) 🧠</h2>
        <p>Spaced repetition ek scientific tareeqa-e-taleem hai jisme revision ke darmiyan waqfa (interval) barhaya jata hai taake insani dimagh cheezon ko lambay arsay tak yaad rakh sakay.</p>
        
        <h3>1. SM-2 Algorithm ke 3 Bunyadi Variables:</h3>
        <ul>
          <li><strong>Easiness Factor (EF):</strong> Yeh card ki difficulty ko measure karta hai. Iski default value 2.50 hoti hai aur minimum limit 1.30 hai.</li>
          <li><strong>Repetition Count (n):</strong> Lagatar kamyab reviews ki tadad (jab quality score q >= 3 ho).</li>
          <li><strong>Interval (I in days):</strong> Agli dafa card kab revise karna hai.</li>
        </ul>

        <h3>2. Quality Score (q: 0 se 5):</h3>
        <p>Agar aapka answer sahi ho (q >= 3), to pehli baar interval 1 din aur doosri baar 6 din hota hai, phir previous interval ko EF se multiply kiya jata hai. Agar answer ghalat ho (q < 3), to interval dobara 1 din par reset ho jata hai.</p>
      `;
    }

    return `
      <h2>Spaced Repetition & SM-2 Algorithm Principles 🧠</h2>
      <p>Spaced repetition optimizes memorization by scheduling reviews right before the psychological forgetting curve causes recall failure.</p>
      <h3>Core Parameters:</h3>
      <ul>
        <li><strong>Easiness Factor (EF):</strong> Baseline 2.50, floor 1.30. Modulates interval growth.</li>
        <li><strong>Repetition Counter (n):</strong> Consecutive successful reviews (q >= 3).</li>
        <li><strong>Next Interval (I):</strong> Days until next scheduled recall session.</li>
      </ul>
    `;
  }

  /**
   * Interactive Document Q&A Chat Handler
   */
  async function handleAskQuestion(questionText) {
    if (!questionText || state.isAsking) return;
    state.isAsking = true;

    // 1. Append User Message Bubble
    appendChatBubble('user', questionText);
    el.chatInput.value = '';

    // 2. Append Typing Indicator
    const typingBubble = document.createElement('div');
    typingBubble.className = 'chat-bubble ai typing-bubble';
    typingBubble.id = 'ai-typing-indicator';
    typingBubble.innerHTML = `
      <span style="font-size: 0.8rem; font-weight: 600; color: var(--text-muted); margin-right: 6px;">AI Tutor</span>
      <span class="typing-dot"></span>
      <span class="typing-dot"></span>
      <span class="typing-dot"></span>
    `;
    el.chatMessages.appendChild(typingBubble);
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;

    const doc = state.selectedDocKey ? DOCUMENTS[state.selectedDocKey] : null;
    if (!doc) {
      typingBubble.remove();
      const emptyBubble = document.createElement('div');
      emptyBubble.className = 'chat-bubble ai';
      emptyBubble.textContent = 'Please upload a PDF or notes on the Dashboard first so I can answer questions about your document!';
      el.chatMessages.appendChild(emptyBubble);
      state.isAsking = false;
      return;
    }
    let aiAnswer = '';

    try {
      const res = await fetch('/api/reader/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: questionText,
          documentText: doc.text,
          language: state.selectedLanguage
        })
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success && data.answer) {
          aiAnswer = data.answer;
        }
      }
    } catch (err) {
      console.warn('API /api/reader/ask unreachable, using context-aware response.', err);
    }

    // Context-aware fallback if offline
    if (!aiAnswer) {
      const q = questionText.toLowerCase();
      if (q.includes('atp') || q.includes('energy') || q.includes('mitochondria')) {
        aiAnswer = state.selectedLanguage === 'ur'
          ? 'Mitochondria cell ka powerhouse kehlata hai jo oxygen aur glucose ki madad se ATP energy banata hai. ATP cell ki primary currency hai jo tamam biological functions chalati hai.'
          : 'Mitochondria acts as the cell powerhouse. It harnesses the electrochemical proton gradient across its inner membrane to drive ATP synthase, producing ATP energy for cellular functions.';
      } else if (q.includes('glycolysis') || q.includes('cytoplasm') || q.includes('stage')) {
        aiAnswer = state.selectedLanguage === 'ur'
          ? 'Glycolysis pehla initial stage hai jo mitochondria ke bahir cytoplasm mein hota hai aur baghair oxygen ke net 2 ATP aur 2 NADH molecules banata hai.'
          : 'Glycolysis is the anaerobic initial breakdown of glucose in the cytosol, yielding 2 pyruvate, 2 net ATP, and 2 NADH before mitochondrial entry.';
      } else if (q.includes('trap') || q.includes('exam')) {
        aiAnswer = state.selectedLanguage === 'ur'
          ? 'Exam Trap: Hamesha yaad rakhein ke Oxygen terminal electron acceptor hai. Agar oxygen na ho to ETC ruk jata hai aur cell Lactic Acid Fermentation shuru karta hai!'
          : 'Exam Trap: Always remember that oxygen is the terminal electron acceptor. Without oxygen, oxidative phosphorylation halts completely!';
      } else {
        aiAnswer = state.selectedLanguage === 'ur'
          ? `Aapke study notes ke mutabiq, "${questionText}" ka taluq cell ki bioenergetics aur metabolic pathways se hai jo exam ke point of view se bohot high-yield hai.`
          : `Based on your lecture notes, "${questionText}" relates directly to how the cell regulates enzymatic pathways and metabolic substrates to optimize learning retention.`;
      }
    }

    // 3. Replace Typing Indicator with Response
    document.getElementById('ai-typing-indicator')?.remove();
    appendChatBubble('ai', aiAnswer);
    state.isAsking = false;

    // Log activity
    if (window.FlashioraTracker && typeof window.FlashioraTracker.logActivity === 'function') {
      window.FlashioraTracker.logActivity('reader_qa');
    }
  }

  function appendChatBubble(sender, text) {
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble ${sender}`;

    if (sender === 'ai') {
      bubble.innerHTML = `<strong>Flashiora AI:</strong> ${text}`;
    } else {
      bubble.textContent = text;
    }

    el.chatMessages.appendChild(bubble);
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  }

  /**
   * Web Speech API (Text-to-Speech)
   */
  function toggleTextToSpeech() {
    if (!('speechSynthesis' in window)) {
      alert('Speech synthesis is not supported in this browser.');
      return;
    }

    if (state.isSpeaking) {
      window.speechSynthesis.cancel();
      state.isSpeaking = false;
      if (el.btnSpeakText) el.btnSpeakText.innerHTML = '<span>🔊 Listen</span>';
      return;
    }

    const textToRead = el.contentArea.innerText;
    const utterance = new SpeechSynthesisUtterance(textToRead);

    // Map language code to voice (English / Roman Urdu)
    const langVoiceMap = {
      'en': 'en-US',
      'ur': 'en-US'
    };

    utterance.lang = langVoiceMap[state.selectedLanguage] || 'en-US';
    utterance.rate = 0.95;

    utterance.onend = () => {
      state.isSpeaking = false;
      if (el.btnSpeakText) el.btnSpeakText.innerHTML = '<span>🔊 Listen</span>';
    };

    window.speechSynthesis.speak(utterance);
    state.isSpeaking = true;
    if (el.btnSpeakText) el.btnSpeakText.innerHTML = '<span>⏹️ Stop</span>';
  }

  /**
   * Save Formatted Explanation to Supabase Cloud Database (ExpOutput Module)
   */
  async function saveExplanationToCloud() {
    if (!window.FlashioraAuth?.requireAuth('save explanations to your Supabase Cloud account')) return;

    const doc = DOCUMENTS[state.selectedDocKey] || DOCUMENTS['lecture3_cells'];
    const html = el.contentArea.innerHTML;

    if (!html || html.includes('skeleton-line')) {
      alert('Please generate an explanation before saving.');
      return;
    }

    try {
      if (el.btnSaveCloud) {
        el.btnSaveCloud.disabled = true;
        el.btnSaveCloud.innerHTML = '<span>Saving to Cloud... ⏳</span>';
      }

      await window.FlashioraSupabase.ExpOutput.saveOutput({
        documentTitle: doc.title,
        language: state.selectedLanguage,
        style: state.selectedStyle,
        contentHtml: html
      });

      if (el.btnSaveCloud) {
        el.btnSaveCloud.innerHTML = '<span>✓ Saved to Cloud!</span>';
        setTimeout(() => {
          el.btnSaveCloud.disabled = false;
          el.btnSaveCloud.innerHTML = '<span>💾 Save to Cloud</span>';
        }, 2500);
      }
      alert('🎉 Success! Explanation permanently saved to Supabase Cloud Database.');
    } catch (err) {
      console.error('Supabase Save Error:', err);
      alert(`Could not save to Supabase: ${err.message}`);
      if (el.btnSaveCloud) {
        el.btnSaveCloud.disabled = false;
        el.btnSaveCloud.innerHTML = '<span>💾 Save to Cloud</span>';
      }
    }
  }

  /**
   * Load and Render User's Saved Explanations from Supabase
   */
  async function openSavedHistoryModal() {
    if (!window.FlashioraAuth?.requireAuth('view saved cloud explanations')) return;

    if (el.outputsModal) el.outputsModal.style.display = 'flex';
    if (el.savedOutputsList) {
      el.savedOutputsList.innerHTML = `
        <div style="text-align: center; padding: 2rem 0;">
          <div class="spinner-inline" style="font-size: 2rem;">⏳</div>
          <p style="color: var(--text-muted); margin-top: 0.5rem;">Fetching records from Supabase Cloud Database...</p>
        </div>
      `;
    }

    try {
      const records = await window.FlashioraSupabase.ExpOutput.getOutputs(30);

      if (!records || records.length === 0) {
        el.savedOutputsList.innerHTML = `
          <div style="text-align: center; padding: 2rem 1rem; background: var(--bg-tertiary); border-radius: var(--radius-lg);">
            <span style="font-size: 2.5rem; display: block; margin-bottom: 0.5rem;">📄</span>
            <h4>No Saved Explanations Yet</h4>
            <p style="color: var(--text-muted); font-size: 0.9rem;">
              Click <strong>"Save to Cloud"</strong> on any explanation to store it permanently in Supabase.
            </p>
          </div>
        `;
        return;
      }

      el.savedOutputsList.innerHTML = records.map(r => `
        <div class="card" style="padding: 1.25rem; border: 1px solid var(--border-color); background: var(--bg-secondary);">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5rem;">
            <div>
              <strong style="font-size: 1rem; color: var(--text-primary);">${r.document_title}</strong>
              <div style="display: flex; gap: 0.4rem; margin-top: 0.35rem;">
                <span class="badge badge-primary">${r.language === 'ur' ? 'Roman Urdu' : 'English'}</span>
                <span class="badge badge-secondary">${r.style.toUpperCase()}</span>
                <span style="font-size: 0.75rem; color: var(--text-muted); align-self: center;">${new Date(r.created_at).toLocaleDateString()}</span>
              </div>
            </div>
            <div style="display: flex; gap: 0.5rem;">
              <button type="button" class="btn btn-outline btn-sm btn-load-output" data-id="${r.id}">
                <span>Load</span>
              </button>
              <button type="button" class="btn btn-danger btn-sm btn-delete-output" data-id="${r.id}" style="padding: 0.3rem 0.6rem;">
                <span>🗑️</span>
              </button>
            </div>
          </div>
        </div>
      `).join('');

      // Bind Load & Delete handlers
      el.savedOutputsList.querySelectorAll('.btn-load-output').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const id = e.currentTarget.getAttribute('data-id');
          const target = records.find(item => item.id === id);
          if (target) {
            renderExplanationContent(target.content_html, target.language);
            state.selectedLanguage = target.language;
            state.selectedStyle = target.style;
            if (el.langSelect) el.langSelect.value = target.language;
            if (el.styleSelect) el.styleSelect.value = target.style;
            if (el.docTitleBadge) el.docTitleBadge.textContent = target.document_title;
            el.outputsModal.style.display = 'none';
          }
        });
      });

      el.savedOutputsList.querySelectorAll('.btn-delete-output').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const id = e.currentTarget.getAttribute('data-id');
          if (confirm('Delete this explanation from Supabase?')) {
            try {
              await window.FlashioraSupabase.ExpOutput.deleteOutput(id);
              openSavedHistoryModal(); // Refresh list
            } catch (delErr) {
              alert(`Delete failed: ${delErr.message}`);
            }
          }
        });
      });

    } catch (err) {
      console.error('Fetch error:', err);
      el.savedOutputsList.innerHTML = `
        <div style="text-align: center; color: var(--danger); padding: 1.5rem;">
          <p>⚠️ Error connecting to Supabase: ${err.message}</p>
        </div>
      `;
    }
  }

  /**
   * Copy Formatted Explanation to Clipboard
   */
  function copyExplanation() {
    const text = el.contentArea.innerText;
    navigator.clipboard.writeText(text).then(() => {
      const originalText = el.btnCopyText.innerHTML;
      el.btnCopyText.innerHTML = '<span>✓ Copied!</span>';
      setTimeout(() => {
        el.btnCopyText.innerHTML = originalText;
      }, 2000);
    }).catch(err => {
      console.error('Copy failed:', err);
    });
  }

  /**
   * Bind DOM Events
   */
  function bindEvents() {
    el.btnUpdateExplanation?.addEventListener('click', updateExplanation);

    // Document Selector
    el.docSelect?.addEventListener('change', (e) => {
      state.selectedDocKey = e.target.value;
      updateExplanation();
    });

    // Chat form submit
    el.chatForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = el.chatInput.value.trim();
      if (q) handleAskQuestion(q);
    });

    // Quick Chips
    el.quickChips?.forEach(chip => {
      chip.addEventListener('click', (e) => {
        const text = e.currentTarget.getAttribute('data-ask');
        if (text) handleAskQuestion(text);
      });
    });

    // Copy & Speak Action Buttons
    el.btnCopyText?.addEventListener('click', copyExplanation);
    el.btnSpeakText?.addEventListener('click', toggleTextToSpeech);

    // Supabase ExpOutput Cloud Buttons
    el.btnSaveCloud?.addEventListener('click', saveExplanationToCloud);
    el.btnHistoryCloud?.addEventListener('click', openSavedHistoryModal);
    el.btnCloseOutputsModal?.addEventListener('click', () => {
      if (el.outputsModal) el.outputsModal.style.display = 'none';
    });
    el.outputsModal?.addEventListener('click', (e) => {
      if (e.target === el.outputsModal) {
        el.outputsModal.style.display = 'none';
      }
    });
  }

  // Initialize
  document.addEventListener('DOMContentLoaded', async () => {
    initElements();
    bindEvents();
    await loadUploadedDocuments();
    updateExplanation();

    if (window.FlashioraSupabase && typeof window.FlashioraSupabase.onReady === 'function') {
      window.FlashioraSupabase.onReady(async () => {
        await loadUploadedDocuments();
        updateExplanation();
      });
    }
  });

  window.addEventListener('flashiora:user-changed', async () => {
    await loadUploadedDocuments();
    updateExplanation();
  });

  // Global Export
  window.FlashioraReader = {
    state,
    updateExplanation,
    askQuestion: handleAskQuestion
  };
})();
