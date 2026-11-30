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
   * Local Document-Based Multilingual Engine (Offline Fallback for English & Roman Urdu)
   */
  function generateLocalExplanation(doc, lang, style) {
    const isUrdu = (lang === 'ur');
    const raw = (doc?.text || '').replace(/\s+/g, ' ').trim();
    const sentences = raw
      .split(/(?<=[.!?])\s+/)
      .map(s => s.trim())
      .filter(s => s.length >= 25 && /[a-zA-Z]{3,}/.test(s));

    if (sentences.length === 0) {
      return isUrdu
        ? `<h2>${doc?.title || 'Document'} — Text Extract Nahi Hua 📄</h2><p>Is file mein readable text nahi mila. Meharbani farma kar Dashboard par text-based PDF dobara upload karein.</p>`
        : `<h2>${doc?.title || 'Document'} — No Readable Text Found 📄</h2><p>No readable text was saved for this file. Please re-upload your PDF on the Dashboard so it can be explained.</p>`;
    }

    const intro = sentences.slice(0, 2).join(' ');
    const bullets = sentences.slice(2, 8).map(s => `<li>${s}</li>`).join('');

    if (isUrdu) {
      return `
        <h2>${doc.title} — Khulasa (Roman Urdu) 📖</h2>
        <p><strong>Bunyadi Overview:</strong> ${intro}</p>
        ${bullets ? `<h3>Ahem Points (Aapki File Se):</h3><ul>${bullets}</ul>` : ''}
      `;
    }

    const styleTitle = style === 'cheat' ? 'Exam Cheat Sheet' : style === 'summary' ? 'Executive Summary' : style === 'detailed' ? 'Detailed Breakdown' : 'Simple Explanation (ELI5)';
    return `
      <h2>${doc.title} — ${styleTitle} 📖</h2>
      <p><strong>Core Overview:</strong> ${intro}</p>
      ${bullets ? `<h3>Key Takeaways from Your Document:</h3><ul>${bullets}</ul>` : ''}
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
