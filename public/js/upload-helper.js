/**
 * ===================================================================
 * FLASHIORA — Shared PDF/Text Upload & AI Deck Creation Helper
 * Used by Dashboard (index.html) and Uploaded Decks (decks.html).
 * ===================================================================
 */
(function () {
  'use strict';

  const RENDER_API_BASE = 'https://flashiora-backend.onrender.com';

  function isLocalHost() {
    const h = window.location.hostname || '';
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  }

  async function postWithBackendFallback(apiPath, fetchOptions) {
    let primaryErr = null;
    let res = null;
    let parsed = null;

    try {
      res = await fetch(apiPath, fetchOptions);
      const raw = await res.text();
      try {
        parsed = raw ? JSON.parse(raw) : {};
      } catch {
        parsed = null;
      }

      // If Vercel rewrite proxy returned 502/504/413 or HTML gateway page, retry direct Render backend
      const shouldRetryDirect = !isLocalHost() && (res.status >= 502 || res.status === 413 || !parsed);
      if (!shouldRetryDirect) {
        return { res, data: parsed || { success: false, error: `Server returned HTTP ${res.status}` } };
      }
    } catch (err) {
      primaryErr = err;
    }

    if (!isLocalHost()) {
      const directRes = await fetch(`${RENDER_API_BASE}${apiPath}`, fetchOptions);
      const directRaw = await directRes.text();
      let directJson = null;
      try {
        directJson = directRaw ? JSON.parse(directRaw) : {};
      } catch {
        directJson = { success: false, error: `Backend returned non-JSON response (HTTP ${directRes.status}).` };
      }
      return { res: directRes, data: directJson };
    }

    throw primaryErr || new Error('Could not reach the local Flashiora server. Please ensure the server is running.');
  }

  async function uploadDocumentFile(file) {
    const formData = new FormData();
    formData.append('pdf', file);

    const authHeaders = (window.FlashioraSupabase && typeof window.FlashioraSupabase.getAuthHeaders === 'function')
      ? await window.FlashioraSupabase.getAuthHeaders()
      : {};

    const { res, data } = await postWithBackendFallback('/api/upload', {
      method: 'POST',
      headers: authHeaders,
      body: formData
    });

    if (!res.ok || !data || !data.success) {
      throw new Error(data?.error || `Upload failed (HTTP ${res?.status || 'Error'}).`);
    }

    const extracted = data.data || data;
    const meta = extracted.metadata || extracted;
    const extractedText = extracted.text || '';
    const pageCount = meta.pages || 1;
    const charCount = meta.charCount || extractedText.length || 0;
    const fileHash = meta.fileHash || '';

    let createdCardCount = 0;
    let fcErrorMsg = '';
    let createdDeck = null;

    if (window.FlashioraSupabase && window.FlashioraSupabase.SM2Engine) {
      try {
        createdDeck = await window.FlashioraSupabase.SM2Engine.createDeck({
          title: file.name.replace(/\.[^/.]+$/, ''),
          subject: 'Uploaded Study Notes',
          description: `Uploaded from ${file.name} (${pageCount} pages, ${charCount} characters${meta.ocrUsed ? ', AI OCR extracted' : ''})`,
          sourceFileName: file.name,
          charCount,
          pageCount,
          rawText: extractedText
        });
      } catch (cloudErr) {
        console.error('Could not save uploaded deck to Supabase:', cloudErr);
        const errMsg = cloudErr?.message || 'Cloud database error';
        if (window.FlashioraNotify) {
          window.FlashioraNotify.notify({
            title: 'Cloud Save Failed ⚠️',
            message: `"${file.name}" was read, but could not be saved: ${errMsg}`,
            icon: '⚠️'
          });
        }
        const err = new Error(`Cloud save failed: ${errMsg}`);
        err.isCloudSaveError = true;
        throw err;
      }

      if (createdDeck && createdDeck.id && extractedText.trim().length > 20) {
        try {
          const { res: fcRes, data: fcData } = await postWithBackendFallback('/api/flashcards/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({
              text: extractedText,
              title: createdDeck.title,
              count: 6,
              fileHash
            })
          });

          if (fcRes.ok && fcData && fcData.success && Array.isArray(fcData.flashcards) && fcData.flashcards.length > 0) {
            for (const card of fcData.flashcards) {
              await window.FlashioraSupabase.SM2Engine.createFlashcard({
                deckId: createdDeck.id,
                question: card.question,
                expectedAnswer: card.expected_answer,
                hint: card.hint || ''
              });
              createdCardCount++;
            }
          } else {
            fcErrorMsg = fcData?.error || `AI service returned HTTP ${fcRes.status}`;
          }
        } catch (fcErr) {
          console.warn('Auto flashcard generation failed:', fcErr);
          fcErrorMsg = fcErr?.message || 'Could not reach AI flashcard service.';
        }
      }
    }

    if (window.FlashioraTracker && typeof window.FlashioraTracker.logActivity === 'function') {
      window.FlashioraTracker.logActivity('deck_upload');
    }

    if (window.FlashioraNotify) {
      window.FlashioraNotify.notify({
        title: fcErrorMsg ? 'Document Saved (AI Pending) ⚠️' : 'Document Ready! 📁',
        message: fcErrorMsg
          ? `"${file.name}" uploaded, but AI flashcard generation failed: ${fcErrorMsg}`
          : `"${file.name}" uploaded with ${createdCardCount} AI flashcards created!`,
        link: 'decks.html',
        icon: fcErrorMsg ? '⚠️' : '📁'
      });
    }

    return {
      deck: createdDeck,
      createdCardCount,
      fcErrorMsg
    };
  }

  window.FlashioraUploader = {
    uploadDocumentFile
  };
})();
