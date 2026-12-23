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
    el.btnUpdateExplanation = document.getElementById('btn-re-explain');

    el.docTitleBadge = document.getElementById('doc-title-badge');
    el.contentArea = document.getElementById('explanation-content-area');

    el.chatThreadSection = document.getElementById('chat-thread-section');
    el.chatForm = document.getElementById('chat-form');
    el.chatInput = document.getElementById('chat-input');
    el.chatMessages = document.getElementById('chat-messages');

    el.btnCopyText = document.getElementById('btn-copy-explanation');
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

  function getActiveDoc() {
    return state.selectedDocKey ? DOCUMENTS[state.selectedDocKey] : null;
  }

  /**
   * Show ready placeholder without automatically firing Gemini or spam notifications
   */
  function renderReadyState() {
    const doc = getActiveDoc();
    if (!doc) {
      if (el.docTitleBadge) el.docTitleBadge.textContent = 'No Document Uploaded';
      if (el.contentArea) {
        el.contentArea.innerHTML = `
          <div style="text-align: center; padding: 3rem 1.5rem;">
            <span style="font-size: 3rem; display: block; margin-bottom: 0.75rem;">📄</span>
            <h3 style="margin-bottom: 0.5rem;">No Uploaded Documents Yet</h3>
            <p style="color: var(--text-muted); max-width: 460px; margin: 0 auto 1.5rem;">
              Upload a PDF or study notes on the Dashboard first, then choose it below and click <strong>Explain PDF</strong>.
            </p>
            <a href="index.html" class="btn btn-primary">Upload Notes on Dashboard →</a>
          </div>
        `;
      }
      return;
    }

    if (el.docTitleBadge) el.docTitleBadge.textContent = doc.title;
    if (el.contentArea) {
      el.contentArea.innerHTML = `
        <div style="text-align: center; padding: 3rem 1.25rem; max-width: 580px; margin: 0 auto;">
          <span style="font-size: 2.75rem; display: block; margin-bottom: 0.75rem;">📖</span>
          <h2 style="margin-bottom: 0.5rem;">${doc.title}</h2>
          <p style="color: var(--text-secondary); margin-bottom: 0.75rem;">
            Choose your language in the box below and click <strong>Explain PDF ✨</strong> whenever you are ready, or ask any question about this document.
          </p>
        </div>
      `;
    }
  }

  function renderExplanationError(errorMessage) {
    el.contentArea.innerHTML = `
      <div style="text-align: center; padding: 2.5rem 1.5rem; background: rgba(239, 68, 68, 0.08); border: 1.5px solid rgba(239, 68, 68, 0.35); border-radius: var(--radius-lg);">
        <span style="font-size: 2.5rem; display: block; margin-bottom: 0.75rem;">⚠️</span>
        <h3 style="color: #ef4444; margin-bottom: 0.5rem;">AI Explanation Unavailable</h3>
        <p style="color: var(--text-secondary); max-width: 520px; margin: 0 auto 1.25rem;">
          ${errorMessage}
        </p>
        <button type="button" id="btn-retry-explain" class="btn btn-primary btn-sm">
          <span>Retry AI Explanation ✨</span>
        </button>
      </div>
    `;
    document.getElementById('btn-retry-explain')?.addEventListener('click', updateExplanation);
  }

  /**
   * Fetch and render multi-language explanation from backend Gemini AI API
   */
  async function updateExplanation() {
    if (state.isExplaining) return;

    const doc = getActiveDoc();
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
    const style = state.selectedStyle || 'eli5';

    state.selectedLanguage = lang;

    // Update Badge
    if (el.docTitleBadge) el.docTitleBadge.textContent = doc.title;

    // Button loading
    const langLabel = el.langSelect?.options[el.langSelect.selectedIndex]?.text?.split(' ')[0] || 'AI';
    el.btnUpdateExplanation.disabled = true;
    el.btnUpdateExplanation.innerHTML = `<span>Synthesizing in ${langLabel}...</span><span class="spinner-inline">⏳</span>`;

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

    let errorMsg = '';
    try {
      const authHeaders = (window.FlashioraSupabase && typeof window.FlashioraSupabase.getAuthHeaders === 'function')
        ? await window.FlashioraSupabase.getAuthHeaders()
        : {};
      const response = await fetch('/api/reader/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          text: doc.text,
          title: doc.title,
          language: lang,
          style: style
        })
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success && data.htmlContent) {
        renderExplanationContent(data.htmlContent, lang);
        finishExplanation(true);
        return;
      }
      errorMsg = data.error || `AI explanation failed (HTTP ${response.status}).`;
    } catch (err) {
      console.warn('API /api/reader/explain error:', err);
      errorMsg = 'Could not reach the Flashiora AI server. Please check your connection and try again.';
    }

    renderExplanationError(errorMsg);
    finishExplanation(false);
  }

  function finishExplanation(succeeded = true) {
    state.isExplaining = false;
    el.btnUpdateExplanation.disabled = false;
    el.btnUpdateExplanation.innerHTML = '<span>Explain PDF</span><span>✨</span>';

    if (!succeeded) return;

    // Log study activity in streak tracker
    if (window.FlashioraTracker && typeof window.FlashioraTracker.logActivity === 'function') {
      window.FlashioraTracker.logActivity('reader_session');
    }

    // Trigger Notification once per doc/language explanation
    if (window.FlashioraNotify) {
      const doc = getActiveDoc();
      const langName = state.selectedLanguage === 'ur' ? 'Roman Urdu' : 'English';
      window.FlashioraNotify.notify({
        title: 'Explanation Ready! 📖',
        message: `Your explanation for "${doc?.title || 'Document'}" (${langName}) is ready to read!`,
        link: 'reader.html',
        icon: '📖',
        dedupeKey: `reader_explain_${state.selectedDocKey || 'doc'}_${state.selectedLanguage}`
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
   * Detect whether a user prompt explicitly requests Roman Urdu
   */
  function detectQuestionLanguage(questionText, explicitLang = null) {
    if (explicitLang === 'ur' || explicitLang === 'en') return explicitLang;
    if (/\b(roman\s*urdu|urdu\s*mein|samjha(?:yein|o|en)|batayein|batao|asaan\s*alfaaz|kya\s*hai|kaise\s*hota|ka\s*matlab)\b/i.test(questionText || '')) {
      return 'ur';
    }
    return el.langSelect ? el.langSelect.value : state.selectedLanguage;
  }

  /**
   * Interactive Document Q&A Chat Handler
   */
  async function handleAskQuestion(questionText, overrideLang = null) {
    if (!questionText || state.isAsking) return;
    state.isAsking = true;

    const effectiveLanguage = detectQuestionLanguage(questionText, overrideLang);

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

    const doc = getActiveDoc();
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
    let errorText = '';

    try {
      const authHeaders = (window.FlashioraSupabase && typeof window.FlashioraSupabase.getAuthHeaders === 'function')
        ? await window.FlashioraSupabase.getAuthHeaders()
        : {};
      const res = await fetch('/api/reader/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          question: questionText,
          documentText: doc.text,
          language: effectiveLanguage
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.answer) {
        aiAnswer = data.answer;
      } else {
        errorText = data.error || `AI tutor error (HTTP ${res.status}).`;
      }
    } catch (err) {
      console.warn('API /api/reader/ask error:', err);
      errorText = 'Could not reach the Flashiora AI server. Please check your connection and try again.';
    }

    // 3. Replace Typing Indicator with AI Response or Real Error
    document.getElementById('ai-typing-indicator')?.remove();
    if (aiAnswer) {
      appendChatBubble('ai', aiAnswer);
      if (window.FlashioraTracker && typeof window.FlashioraTracker.logActivity === 'function') {
        window.FlashioraTracker.logActivity('reader_qa');
      }
    } else {
      appendChatBubble('ai', `⚠️ ${errorText}`);
    }
    state.isAsking = false;
  }

  /**
   * Safely convert raw AI markdown (asterisks, bold headings, bullets, numbered lists)
   * into clean, structured HTML with zero stray "*" characters.
   */
  function formatAiResponseHtml(rawText) {
    let text = String(rawText || '').trim();
    if (!text) return '';

    // Escape HTML first to prevent XSS
    text = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // Normalize inline markdown bullets like ": * **Heading:**" or ". * **Heading:**" into newlines
    text = text
      .replace(/\r\n/g, '\n')
      .replace(/([:.;!?])\s+\*\s+(?=\*\*|[A-Z])/g, '$1\n* ')
      .replace(/\s+\*\s+\*\*/g, '\n* **');

    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    const blocks = [];
    let currentList = null;

    const formatInline = (s) => s
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
      .replace(/\*/g, '');

    const flushList = () => {
      if (currentList && currentList.items.length > 0) {
        const tag = currentList.type;
        blocks.push(`<${tag} class="ai-formatted-list">${currentList.items.map(i => `<li>${formatInline(i)}</li>`).join('')}</${tag}>`);
      }
      currentList = null;
    };

    for (const line of lines) {
      const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
      const numMatch = line.match(/^\d+[.)]\s+(.*)$/);
      const headingMatch = line.match(/^#{1,4}\s+(.*)$/);

      if (bulletMatch) {
        if (!currentList || currentList.type !== 'ul') {
          flushList();
          currentList = { type: 'ul', items: [] };
        }
        currentList.items.push(bulletMatch[1]);
      } else if (numMatch) {
        if (!currentList || currentList.type !== 'ol') {
          flushList();
          currentList = { type: 'ol', items: [] };
        }
        currentList.items.push(numMatch[1]);
      } else if (headingMatch) {
        flushList();
        blocks.push(`<h4 class="ai-formatted-heading">${formatInline(headingMatch[1])}</h4>`);
      } else {
        flushList();
        blocks.push(`<p>${formatInline(line)}</p>`);
      }
    }
    flushList();

    return blocks.join('');
  }

  function appendChatBubble(sender, text) {
    if (el.chatThreadSection) {
      el.chatThreadSection.style.display = 'block';
    }
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble ${sender}`;

    if (sender === 'ai') {
      bubble.innerHTML = `<div class="ai-bubble-label">Flashiora AI</div><div class="ai-bubble-content">${formatAiResponseHtml(text)}</div>`;
    } else {
      bubble.textContent = text;
    }

    el.chatMessages.appendChild(bubble);
    bubble.scrollIntoView({ behavior: 'smooth', block: 'end' });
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

    const doc = getActiveDoc();
    const html = el.contentArea.innerHTML;

    if (!doc || !html || html.includes('skeleton-line') || html.includes('AI Explanation Unavailable')) {
      alert('Please generate a valid AI explanation before saving.');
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

    // Document Selector (updates ready view without auto-explaining)
    el.docSelect?.addEventListener('change', (e) => {
      state.selectedDocKey = e.target.value;
      if (el.chatMessages) el.chatMessages.innerHTML = '';
      if (el.chatThreadSection) el.chatThreadSection.style.display = 'none';
      renderReadyState();
    });

    // Language Selector (updates selected language; user clicks Explain PDF to synthesize)
    el.langSelect?.addEventListener('change', (e) => {
      state.selectedLanguage = e.target.value;
    });

    // Chat form submit
    el.chatForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = el.chatInput.value.trim();
      if (q) handleAskQuestion(q);
    });

    // Quick Chips (always follow selected "Explain In" dropdown language)
    el.quickChips?.forEach(chip => {
      chip.addEventListener('click', (e) => {
        const selectedLang = el.langSelect ? el.langSelect.value : state.selectedLanguage;
        const btn = e.currentTarget;
        const text = selectedLang === 'ur'
          ? (btn.getAttribute('data-ask-ur') || btn.getAttribute('data-ask-en') || btn.getAttribute('data-ask'))
          : (btn.getAttribute('data-ask-en') || btn.getAttribute('data-ask'));
        if (text) handleAskQuestion(text, selectedLang);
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

  // Initialize (load documents cleanly without auto-explaining)
  document.addEventListener('DOMContentLoaded', async () => {
    initElements();
    bindEvents();
    await loadUploadedDocuments();
    renderReadyState();

    if (window.FlashioraSupabase && typeof window.FlashioraSupabase.onReady === 'function') {
      window.FlashioraSupabase.onReady(async () => {
        await loadUploadedDocuments();
        if (!state.isExplaining && (!el.contentArea?.innerHTML || el.contentArea.innerHTML.includes('No Uploaded Documents') || el.contentArea.innerHTML.includes('Explain PDF ✨'))) {
          renderReadyState();
        }
      });
    }
  });

  window.addEventListener('flashiora:user-changed', async () => {
    await loadUploadedDocuments();
    renderReadyState();
  });

  // Global Export
  window.FlashioraReader = {
    state,
    updateExplanation,
    askQuestion: handleAskQuestion
  };
})();
