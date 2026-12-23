/**
 * ===================================================================
 * FLASHIORA — 1v1 Room-Code Multiplayer Battle Arena Engine
 * Phase 6: Real-Time Event Sync, Room Code Matchmaking & Victory Podium
 * ===================================================================
 */

(function () {
  'use strict';

  const RENDER_API_BASE = 'https://flashiora-backend.onrender.com';

  function getBattleApiBase() {
    const h = window.location.hostname || '';
    const isLocal = h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
    return isLocal ? '' : RENDER_API_BASE;
  }

  // Game & Connection State
  const state = {
    role: null,           // 'host' | 'guest'
    roomCode: null,
    playerName: (window.FlashioraAuth && window.FlashioraAuth.getUser()?.name) || 'Player',
    opponentName: 'Friend',
    room: null,
    userDocs: {},
    isLoadingDocs: false,
    opponentJoinedHandled: false,
    battleStartedHandled: false,
    battleFinishedHandled: false,
    lastRevealedRound: -1,
    pollInterval: null,
    currentRound: 0,
    roundDuration: 15,    // seconds per question
    timerInterval: null,
    timeRemaining: 15,
    hasAnsweredRound: false,
    questions: [],
    hostScore: 0,
    guestScore: 0,
    sseEventSource: null,
    supabaseClient: null,
    supabaseChannel: null,
    isSupabaseConnected: false
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // DOM Elements Cache
  const el = {};

  function initElements() {
    // Stages
    el.lobbyStage = document.getElementById('battle-lobby-stage');
    el.arenaStage = document.getElementById('battle-arena-stage');
    el.podiumStage = document.getElementById('battle-podium-stage');

    // Lobby Elements
    el.btnGenerateRoom = document.getElementById('btn-generate-room');
    el.hostCodeBox = document.getElementById('host-code-box');
    el.generatedRoomCode = document.getElementById('generated-room-code');
    el.btnCopyCode = document.getElementById('btn-copy-code');
    el.hostWaitingText = document.getElementById('host-waiting-text');
    el.btnStartArena = document.getElementById('btn-start-arena');

    el.joinCodeInput = document.getElementById('join-code-input');
    el.btnJoinRoom = document.getElementById('btn-join-room');
    el.hostNameInput = document.getElementById('host-name-input');
    el.guestNameInput = document.getElementById('guest-name-input');
    el.battleSubjectSelect = document.getElementById('battle-subject-select');
    el.battleDocHint = document.getElementById('battle-doc-hint');

    const authUser = (window.FlashioraAuth && typeof window.FlashioraAuth.getUser === 'function')
      ? window.FlashioraAuth.getUser()
      : null;
    if (authUser?.name) {
      state.playerName = authUser.name;
      if (el.hostNameInput && !el.hostNameInput.value) {
        el.hostNameInput.value = authUser.name;
      }
    }

    // Arena Elements
    el.hostScoreDisplay = document.getElementById('host-score-display');
    el.guestScoreDisplay = document.getElementById('guest-score-display');
    el.hostMeterBar = document.getElementById('host-meter-bar');
    el.guestMeterBar = document.getElementById('guest-meter-bar');
    el.hostNameBadge = document.getElementById('host-name-badge');
    el.guestNameBadge = document.getElementById('guest-name-badge');
    el.hostAvatarBadge = document.getElementById('host-avatar-badge');
    el.guestAvatarBadge = document.getElementById('guest-avatar-badge');

    el.battleTimer = document.getElementById('battle-timer');
    el.roundProgressBadge = document.getElementById('round-progress-badge');
    el.battleQuestionText = document.getElementById('battle-question-text');
    el.battleOptionsGrid = document.getElementById('battle-options-grid');
    el.roundFeedbackNotice = document.getElementById('round-feedback-notice');

    // Podium Elements
    el.podiumTitle = document.getElementById('podium-title');
    el.podiumSubtitle = document.getElementById('podium-subtitle');
    el.podiumHostName = document.getElementById('podium-host-name');
    el.podiumHostScore = document.getElementById('podium-host-score');
    el.podiumHostBadge = document.getElementById('podium-host-badge');
    el.podiumGuestName = document.getElementById('podium-guest-name');
    el.podiumGuestScore = document.getElementById('podium-guest-score');
    el.podiumGuestBadge = document.getElementById('podium-guest-badge');
    el.podiumReviewList = document.getElementById('podium-review-list');
    el.btnPlayRematch = document.getElementById('btn-play-rematch');
    el.btnViewLeaderboard = document.getElementById('btn-view-leaderboard');
    el.btnPodiumLeaderboard = document.getElementById('btn-podium-leaderboard');
    el.leaderboardModal = document.getElementById('leaderboard-modal');
    el.btnCloseLeaderboard = document.getElementById('btn-close-leaderboard');
    el.leaderboardContainer = document.getElementById('leaderboard-table-container');
    el.podiumCloudStatus = document.getElementById('podium-cloud-status');
  }

  /**
   * Initialize Supabase Realtime client (reuse already-initialized FlashioraSupabase client first)
   */
  async function initSupabaseIfAvailable() {
    if (window.FlashioraSupabase && typeof window.FlashioraSupabase.getClient === 'function') {
      const existing = window.FlashioraSupabase.getClient();
      if (existing) {
        state.supabaseClient = existing;
        console.log('⚡ Reusing FlashioraSupabase client for Battle Realtime.');
        return;
      }
    }
    try {
      const res = await fetch(`${getBattleApiBase()}/api/config`);
      if (res.ok) {
        const config = await res.json();
        if (config.supabaseUrl && config.supabaseAnonKey && 
            !config.supabaseUrl.includes('your-project-id') && 
            window.supabase && typeof window.supabase.createClient === 'function') {
          state.supabaseClient = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
          console.log('⚡ Supabase Realtime client initialized for Battle Arena.');
        }
      }
    } catch (e) {
      console.log('Using native Flashiora Realtime SSE + polling engine.');
    }
  }

  /**
   * Reconcile UI state directly from a server room snapshot (works even if SSE/WebSocket is blocked)
   */
  function syncFromRoomSnapshot(room) {
    if (!room) return;
    state.room = room;
    if (Array.isArray(room.questions) && room.questions.length > 0) {
      state.questions = room.questions;
    }

    // 1. Host notices Guest joined
    if (state.role === 'host' && room.guest && !state.opponentJoinedHandled) {
      onOpponentJoined({ guest: room.guest });
    }

    // 2. Battle started transition
    if (room.status === 'in_progress' && !state.battleStartedHandled) {
      onBattleStarted({
        currentRound: room.currentRound || 0,
        roundDuration: room.roundDuration || 15,
        roundStartTime: room.roundStartTime,
        questions: room.questions
      });
    }

    // 3. Score updates
    const hScore = room.host?.score ?? state.hostScore;
    const gScore = room.guest?.score ?? state.guestScore;
    if (state.battleStartedHandled && (hScore !== state.hostScore || gScore !== state.guestScore)) {
      onScoreUpdated({
        role: null,
        hostScore: hScore,
        guestScore: gScore,
        pointsEarned: 0
      });
    }

    // 4. Round reveal when both players submitted for current round
    const subs = room.roundSubmissions || {};
    const curSub = subs[state.currentRound];
    const currentQ = state.questions[state.currentRound];
    if (
      state.battleStartedHandled &&
      !state.battleFinishedHandled &&
      currentQ &&
      curSub &&
      curSub.host !== undefined &&
      curSub.guest !== undefined &&
      state.lastRevealedRound < state.currentRound
    ) {
      onRoundRevealed({
        roundIndex: state.currentRound,
        correctIndex: currentQ.correctIndex,
        explanation: currentQ.explanation,
        submissions: curSub
      });
    }

    // 5. Round advance
    if (
      state.battleStartedHandled &&
      !state.battleFinishedHandled &&
      room.status === 'in_progress' &&
      typeof room.currentRound === 'number' &&
      room.currentRound > state.currentRound
    ) {
      onRoundStarted({
        currentRound: room.currentRound,
        roundDuration: room.roundDuration || state.roundDuration,
        roundStartTime: room.roundStartTime
      });
    }

    // 6. Battle finished
    if (room.status === 'finished' && !state.battleFinishedHandled) {
      onBattleFinished({
        winner: room.winner || (hScore > gScore ? 'host' : (gScore > hScore ? 'guest' : 'tie')),
        hostScore: hScore,
        guestScore: gScore,
        hostId: room.host?.userId || null,
        guestId: room.guest?.userId || null,
        hostName: room.host?.name || 'Host',
        guestName: room.guest?.name || 'Guest',
        subject: room.subject,
        deckId: room.deckId || null,
        questions: room.questions || state.questions,
        hostAnswers: room.host?.answers || [],
        guestAnswers: room.guest?.answers || []
      });
    }
  }

  function stopRoomPolling() {
    if (state.pollInterval) {
      clearInterval(state.pollInterval);
      state.pollInterval = null;
    }
  }

  function startRoomPolling(roomCode) {
    stopRoomPolling();
    const apiBase = getBattleApiBase();
    const pollOnce = async () => {
      if (!roomCode || state.battleFinishedHandled) {
        stopRoomPolling();
        return;
      }
      try {
        const res = await fetch(`${apiBase}/api/battle/state?code=${encodeURIComponent(roomCode)}`, {
          cache: 'no-store'
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data && data.success && data.room) {
          syncFromRoomSnapshot(data.room);
        }
      } catch {}
    };
    pollOnce();
    state.pollInterval = setInterval(pollOnce, 1200);
  }

  /**
   * Connect Realtime Channel (Supabase broadcast + direct SSE + resilient polling fallback)
   */
  function connectRealtimeChannel(roomCode) {
    // 1. Supabase Realtime Broadcast Channel (if configured)
    if (state.supabaseClient) {
      try {
        if (state.supabaseChannel) {
          state.supabaseClient.removeChannel(state.supabaseChannel);
        }
        state.supabaseChannel = state.supabaseClient.channel(`battle-${roomCode}`, {
          config: { broadcast: { self: false } }
        });

        state.supabaseChannel
          .on('broadcast', { event: 'player_joined' }, payload => handleRemoteEvent('player_joined', payload.payload))
          .on('broadcast', { event: 'battle_started' }, payload => handleRemoteEvent('battle_started', payload.payload))
          .on('broadcast', { event: 'score_updated' }, payload => handleRemoteEvent('score_updated', payload.payload))
          .on('broadcast', { event: 'round_revealed' }, payload => handleRemoteEvent('round_revealed', payload.payload))
          .on('broadcast', { event: 'round_started' }, payload => handleRemoteEvent('round_started', payload.payload))
          .on('broadcast', { event: 'battle_finished' }, payload => handleRemoteEvent('battle_finished', payload.payload))
          .subscribe(status => {
            if (status === 'SUBSCRIBED') {
              state.isSupabaseConnected = true;
              console.log(`Supabase Realtime Channel connected to battle-${roomCode}`);
            }
          });
      } catch (err) {
        console.warn('Supabase Realtime subscription error, using SSE + polling.', err);
      }
    }

    // 2. Native Server-Sent Events (SSE) Stream (bypass Vercel proxy to avoid buffering)
    if (state.sseEventSource) {
      state.sseEventSource.close();
    }

    try {
      const apiBase = getBattleApiBase();
      state.sseEventSource = new EventSource(`${apiBase}/api/battle/events?code=${encodeURIComponent(roomCode)}`);

      state.sseEventSource.addEventListener('connected', e => {
        const data = JSON.parse(e.data);
        if (data?.room) syncFromRoomSnapshot(data.room);
      });

      state.sseEventSource.addEventListener('player_joined', e => {
        const parsed = JSON.parse(e.data);
        handleRemoteEvent('player_joined', parsed.data);
      });

      state.sseEventSource.addEventListener('battle_started', e => {
        const parsed = JSON.parse(e.data);
        handleRemoteEvent('battle_started', parsed.data);
      });

      state.sseEventSource.addEventListener('score_updated', e => {
        const parsed = JSON.parse(e.data);
        handleRemoteEvent('score_updated', parsed.data);
      });

      state.sseEventSource.addEventListener('round_revealed', e => {
        const parsed = JSON.parse(e.data);
        handleRemoteEvent('round_revealed', parsed.data);
      });

      state.sseEventSource.addEventListener('round_started', e => {
        const parsed = JSON.parse(e.data);
        handleRemoteEvent('round_started', parsed.data);
      });

      state.sseEventSource.addEventListener('battle_finished', e => {
        const parsed = JSON.parse(e.data);
        handleRemoteEvent('battle_finished', parsed.data);
      });

      state.sseEventSource.onerror = () => {
        // Polling fallback keeps game synchronized seamlessly
      };
    } catch (err) {
      console.warn('SSE unavailable, relying on polling sync:', err);
    }

    // 3. Guaranteed polling fallback so Vercel/mobile networks never stall
    startRoomPolling(roomCode);
  }

  /**
   * Broadcast action to server and apply returned room snapshot immediately
   */
  async function dispatchBattleAction(action, data = {}) {
    try {
      const res = await fetch(`${getBattleApiBase()}/api/battle/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: state.roomCode,
          role: state.role,
          action,
          data
        })
      });

      const result = await res.json().catch(() => null);
      if (result && result.success && result.room) {
        syncFromRoomSnapshot(result.room);
      }
      return result;
    } catch (err) {
      console.error('Failed to dispatch battle action:', action, err);
    }
  }

  /**
   * Handle Inbound Remote Events from Supabase or SSE Stream
   */
  function handleRemoteEvent(eventName, payload) {
    console.log('Battle Event Received:', eventName, payload);

    switch (eventName) {
      case 'player_joined':
        onOpponentJoined(payload);
        break;
      case 'battle_started':
        onBattleStarted(payload);
        break;
      case 'score_updated':
        onScoreUpdated(payload);
        break;
      case 'round_revealed':
        onRoundRevealed(payload);
        break;
      case 'round_started':
        onRoundStarted(payload);
        break;
      case 'battle_finished':
        onBattleFinished(payload);
        break;
    }
  }

  // ==============================================================
  // LOBBY & ROOM SETUP LOGIC
  // ==============================================================

  /**
   * Load authenticated user's uploaded PDFs from Supabase into 1v1 Battle selector
   */
  async function loadUploadedBattleDocuments() {
    if (!el.battleSubjectSelect) return;

    state.isLoadingDocs = true;
    state.userDocs = {};
    el.battleSubjectSelect.disabled = true;
    el.battleSubjectSelect.innerHTML = '<option value="">Loading your uploaded PDFs...</option>';
    if (el.battleDocHint) {
      el.battleDocHint.textContent = 'Fetching your uploaded documents from Supabase Cloud...';
    }

    let loadError = '';
    let userId = null;

    try {
      if (window.FlashioraSupabase && window.FlashioraSupabase.SM2Engine) {
        userId = typeof window.FlashioraSupabase.getUserId === 'function'
          ? await window.FlashioraSupabase.getUserId()
          : null;

        if (userId) {
          const decks = await window.FlashioraSupabase.SM2Engine.getDecks();
          (decks || []).forEach(d => {
            const fileName = (d.source_file_name && d.source_file_name.trim()) || d.title || 'Uploaded Document';
            const title = (d.title && d.title.trim()) || fileName;
            const rawText = (d.raw_text && d.raw_text.trim()) ? d.raw_text : '';
            state.userDocs[d.id] = {
              id: d.id,
              title,
              fileName,
              text: rawText
            };
          });
        }
      }
    } catch (err) {
      console.warn('Could not fetch uploaded PDFs for Battle:', err);
      loadError = err?.message || 'Could not load uploaded documents.';
    }

    state.isLoadingDocs = false;
    el.battleSubjectSelect.disabled = false;

    const docIds = Object.keys(state.userDocs);
    if (loadError) {
      el.battleSubjectSelect.innerHTML = `<option value="">Error loading documents</option>`;
      if (el.battleDocHint) {
        el.battleDocHint.innerHTML = `<span style="color: var(--danger);">⚠️ ${escapeHtml(loadError)}</span>`;
      }
      return;
    }

    if (!userId) {
      el.battleSubjectSelect.innerHTML = '<option value="">Sign in to view your uploaded PDFs</option>';
      if (el.battleDocHint) {
        el.battleDocHint.innerHTML = '<a href="auth.html" style="color: var(--primary); font-weight: 600;">Sign in</a> and upload PDFs on the Dashboard to battle from your notes.';
      }
      return;
    }

    if (docIds.length === 0) {
      el.battleSubjectSelect.innerHTML = '<option value="">No uploaded PDFs yet</option>';
      if (el.battleDocHint) {
        el.battleDocHint.innerHTML = 'No uploaded PDFs found. <a href="index.html" style="color: var(--primary); font-weight: 600;">Upload a PDF on Dashboard</a> first.';
      }
      return;
    }

    el.battleSubjectSelect.innerHTML = docIds.map(id => {
      const doc = state.userDocs[id];
      return `<option value="${escapeHtml(id)}">📄 ${escapeHtml(doc.fileName)}</option>`;
    }).join('');
    el.battleSubjectSelect.value = docIds[0];

    if (el.battleDocHint) {
      el.battleDocHint.textContent = `${docIds.length} uploaded PDF${docIds.length === 1 ? '' : 's'} ready. Battle MCQs are AI-generated from the selected file.`;
    }
  }

  /**
   * Host creates a new battle room
   */
  async function createBattleRoom() {
    if (state.isLoadingDocs) {
      alert('Still loading your uploaded PDFs. Please wait a moment.');
      return;
    }

    const authUser = (window.FlashioraAuth && typeof window.FlashioraAuth.getUser === 'function') ? window.FlashioraAuth.getUser() : null;
    const defaultHost = authUser?.name || 'Host';
    const hostName = el.hostNameInput ? el.hostNameInput.value.trim() || defaultHost : defaultHost;
    const selectedDeckId = el.battleSubjectSelect ? el.battleSubjectSelect.value : '';
    const selectedDoc = selectedDeckId ? state.userDocs[selectedDeckId] : null;

    if (!selectedDoc) {
      alert('Please upload a PDF on the Dashboard and select it here before creating a Battle Room.');
      return;
    }
    if (!selectedDoc.text || selectedDoc.text.trim().length < 40) {
      alert(`The document "${selectedDoc.fileName}" has no extracted text available. Please re-upload it on the Dashboard.`);
      return;
    }

    state.role = 'host';
    state.playerName = hostName;
    state.opponentJoinedHandled = false;
    state.battleStartedHandled = false;
    state.battleFinishedHandled = false;
    state.lastRevealedRound = -1;

    try {
      el.btnGenerateRoom.disabled = true;
      el.btnGenerateRoom.innerHTML = '<span>Generating AI Questions from PDF...</span><span class="spinner-inline">⏳</span>';

      const hostId = (window.FlashioraSupabase && typeof window.FlashioraSupabase.getUserId === 'function')
        ? await window.FlashioraSupabase.getUserId()
        : (authUser?.id || null);

      const res = await fetch(`${getBattleApiBase()}/api/battle/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostName,
          hostId,
          deckId: selectedDoc.id,
          subject: selectedDoc.fileName,
          documentText: selectedDoc.text,
          questionCount: 5
        })
      });

      const data = await res.json();
      if (!data.success) throw new Error(data.error);

      state.roomCode = data.roomCode;
      state.room = data.room;
      state.questions = data.room.questions;

      // Update UI
      if (el.generatedRoomCode) el.generatedRoomCode.textContent = state.roomCode;
      if (el.btnGenerateRoom) el.btnGenerateRoom.style.display = 'none';
      if (el.hostCodeBox) el.hostCodeBox.style.display = 'block';

      // Store in session that this code belongs to the host on this client
      sessionStorage.setItem('flashiora_my_host_code', state.roomCode);

      if (el.hostWaitingText) {
        el.hostWaitingText.innerHTML = `
          <span class="status-indicator-dot pulse"></span>
          <span>Room Code <strong>${state.roomCode}</strong> ready (${escapeHtml(selectedDoc.fileName)}). Waiting for your friend...</span>
        `;
      }

      // Connect Realtime Channel
      connectRealtimeChannel(state.roomCode);

    } catch (err) {
      alert(`Could not create battle room: ${err.message}`);
      el.btnGenerateRoom.disabled = false;
      el.btnGenerateRoom.innerHTML = '<span>Create Room Code</span>';
    }
  }

  /**
   * Guest joins an existing battle room via 6-character code
   */
  async function joinBattleRoom() {
    const rawCode = el.joinCodeInput ? el.joinCodeInput.value.trim().toUpperCase() : '';
    const authUser = (window.FlashioraAuth && typeof window.FlashioraAuth.getUser === 'function') ? window.FlashioraAuth.getUser() : null;
    const guestName = el.guestNameInput ? el.guestNameInput.value.trim() || authUser?.name || 'Guest' : (authUser?.name || 'Guest');

    if (!rawCode || rawCode.length < 5) {
      alert('Please enter a valid 6-character alphanumeric room code (e.g. BTL942 or K8M2P4)!');
      return;
    }

    // Validation: Host cannot enter their own room code in the Join input!
    const myHostCode = sessionStorage.getItem('flashiora_my_host_code');
    if (rawCode === myHostCode || (state.role === 'host' && state.roomCode === rawCode)) {
      alert("⚠️ Error: You cannot join your own room! This code is for your friend to enter. Please share this code with your friend, or enter your friend's room code to join their battle arena.");
      if (el.joinCodeInput) {
        el.joinCodeInput.focus();
        el.joinCodeInput.select();
      }
      return;
    }

    state.role = 'guest';
    state.playerName = guestName;
    state.roomCode = rawCode;
    state.opponentJoinedHandled = false;
    state.battleStartedHandled = false;
    state.battleFinishedHandled = false;
    state.lastRevealedRound = -1;

    try {
      el.btnJoinRoom.disabled = true;
      el.btnJoinRoom.innerHTML = '<span>Connecting to Room...</span><span class="spinner-inline">⏳</span>';

      const guestId = (window.FlashioraSupabase && typeof window.FlashioraSupabase.getUserId === 'function')
        ? await window.FlashioraSupabase.getUserId()
        : (authUser?.id || null);

      const res = await fetch(`${getBattleApiBase()}/api/battle/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode: rawCode, guestName, guestId })
      });

      const data = await res.json();
      if (!data.success) throw new Error(data.error);

      state.room = data.room;
      state.questions = data.room.questions;
      state.opponentName = data.room.host.name || 'Host';

      // Connect Realtime Channel
      connectRealtimeChannel(state.roomCode);

      // Show Waiting State for Guest and immediately trigger battle start
      el.btnJoinRoom.innerHTML = '<span>Connected! Launching Battle... ⚔️</span>';

      setTimeout(async () => {
        const startRes = await dispatchBattleAction('start');
        if (startRes && startRes.success && startRes.room) {
          syncFromRoomSnapshot(startRes.room);
        } else if (!state.battleStartedHandled) {
          alert(`Joined room ${state.roomCode}, but could not launch battle automatically. Ask the host to click Launch Battle.`);
        }
      }, 450);

    } catch (err) {
      alert(`Failed to join room: ${err.message}`);
      el.btnJoinRoom.disabled = false;
      el.btnJoinRoom.innerHTML = '<span>Enter Battle Room</span>';
    }
  }

  /**
   * Called when opponent enters the room code
   */
  function onOpponentJoined(payload) {
    if (state.opponentJoinedHandled) return;
    state.opponentJoinedHandled = true;
    const opponent = payload.guest || payload;
    state.opponentName = opponent.name || 'Friend';

    if (el.hostWaitingText) {
      el.hostWaitingText.innerHTML = `
        <span class="status-indicator-dot success"></span>
        <strong style="color: var(--success);">${state.opponentName}</strong> has entered the arena! Get ready! ⚔️
      `;
    }

    if (el.btnStartArena) {
      el.btnStartArena.classList.remove('btn-secondary');
      el.btnStartArena.classList.add('btn-primary');
      el.btnStartArena.innerHTML = `<span>Launch Battle with ${state.opponentName}!</span> ⚡`;
      el.btnStartArena.disabled = false;
    }

    // Play subtle sound or haptic feedback if available
    console.log(`Opponent ${state.opponentName} joined the battle.`);
  }

  // ==============================================================
  // ARENA & QUESTION SYNCHRONIZATION LOGIC
  // ==============================================================

  /**
   * Battle Starts: Both players enter Arena synchronously
   */
  function onBattleStarted(payload) {
    if (state.battleStartedHandled) return;
    state.battleStartedHandled = true;
    state.currentRound = payload.currentRound || 0;
    state.questions = payload.questions || state.questions;
    state.roundDuration = payload.roundDuration || 15;

    // Switch to Arena Screen
    el.lobbyStage.style.display = 'none';
    el.arenaStage.style.display = 'flex';
    el.podiumStage.style.display = 'none';

    // Set Avatar Badges & Names
    const hostName = state.role === 'host' ? state.playerName : (state.room?.host?.name || 'Host');
    const guestName = state.role === 'guest' ? state.playerName : (state.opponentName || 'Jordan');

    if (el.hostNameBadge) el.hostNameBadge.textContent = `${hostName} ${state.role === 'host' ? '(You)' : ''}`;
    if (el.guestNameBadge) el.guestNameBadge.textContent = `${guestName} ${state.role === 'guest' ? '(You)' : ''}`;
    if (el.hostAvatarBadge) el.hostAvatarBadge.textContent = hostName.slice(0, 2).toUpperCase();
    if (el.guestAvatarBadge) el.guestAvatarBadge.textContent = guestName.slice(0, 2).toUpperCase();

    renderRoundQuestion(state.currentRound);
    startRoundTimer();

    // Log study activity in streak tracker
    if (window.FlashioraTracker && typeof window.FlashioraTracker.logActivity === 'function') {
      window.FlashioraTracker.logActivity('battle_match');
    }
  }

  /**
   * Render question & options for the active round
   */
  function renderRoundQuestion(roundIndex) {
    state.hasAnsweredRound = false;
    const q = state.questions[roundIndex];
    if (!q) return;

    if (el.roundProgressBadge) {
      el.roundProgressBadge.textContent = `Round ${roundIndex + 1} of ${state.questions.length}`;
    }

    if (el.battleQuestionText) {
      el.battleQuestionText.textContent = q.question;
    }

    if (el.roundFeedbackNotice) {
      el.roundFeedbackNotice.style.display = 'none';
      el.roundFeedbackNotice.className = 'round-feedback-notice';
      el.roundFeedbackNotice.innerHTML = '';
    }

    const letters = ['A', 'B', 'C', 'D'];
    el.battleOptionsGrid.innerHTML = q.options.map((opt, idx) => `
      <button 
        type="button" 
        class="btn btn-outline battle-opt-btn" 
        data-index="${idx}"
      >
        <span class="opt-letter">${letters[idx]}.</span>
        <span class="opt-label">${opt}</span>
      </button>
    `).join('');

    // Attach event listeners
    const optButtons = el.battleOptionsGrid.querySelectorAll('.battle-opt-btn');
    optButtons.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const selectedIdx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
        submitAnswer(selectedIdx);
      });
    });
  }

  /**
   * Start 15-second round countdown timer
   */
  function startRoundTimer() {
    clearInterval(state.timerInterval);
    state.timeRemaining = state.roundDuration;

    updateTimerDisplay();

    state.timerInterval = setInterval(() => {
      state.timeRemaining--;
      updateTimerDisplay();

      if (state.timeRemaining <= 0) {
        clearInterval(state.timerInterval);
        onTimerExpired();
      }
    }, 1000);
  }

  function updateTimerDisplay() {
    if (!el.battleTimer) return;
    el.battleTimer.textContent = `${state.timeRemaining}s`;

    if (state.timeRemaining <= 4) {
      el.battleTimer.style.color = 'var(--danger)';
    } else if (state.timeRemaining <= 8) {
      el.battleTimer.style.color = 'var(--warning)';
    } else {
      el.battleTimer.style.color = 'var(--primary)';
    }
  }

  /**
   * Player selects an answer
   */
  function submitAnswer(optionIndex) {
    if (state.hasAnsweredRound) return;
    state.hasAnsweredRound = true;

    // Highlight chosen button
    const buttons = el.battleOptionsGrid.querySelectorAll('.battle-opt-btn');
    buttons.forEach((btn, idx) => {
      btn.disabled = true;
      if (idx === optionIndex) {
        btn.classList.add('selected-choice');
      }
    });

    if (el.roundFeedbackNotice) {
      el.roundFeedbackNotice.style.display = 'block';
      el.roundFeedbackNotice.innerHTML = `
        <span class="spinner-inline">⚡</span>
        <span>Choice submitted! Waiting for opponent...</span>
      `;
    }

    // Dispatch answer to server & Supabase
    dispatchBattleAction('submit_answer', {
      roundIndex: state.currentRound,
      optionIndex: optionIndex,
      timeRemaining: Math.max(0, state.timeRemaining)
    });
  }

  /**
   * When 15s timer runs out: IMMEDIATELY advance to next MCQ without waiting for opponent response
   */
  function onTimerExpired() {
    clearInterval(state.timerInterval);
    state.hasAnsweredRound = true;

    const currentQ = state.questions[state.currentRound];
    const buttons = el.battleOptionsGrid.querySelectorAll('.battle-opt-btn');
    buttons.forEach((b, idx) => {
      b.disabled = true;
      if (currentQ && idx === currentQ.correctIndex) {
        b.classList.add('btn-success');
      }
    });

    if (el.roundFeedbackNotice) {
      el.roundFeedbackNotice.style.display = 'block';
      el.roundFeedbackNotice.className = 'round-feedback-notice incorrect';
      el.roundFeedbackNotice.innerHTML = `
        <strong>⏰ Time's up!</strong>
        <span>${currentQ ? currentQ.explanation : 'Moving directly to the next question...'}</span>
      `;
    }

    // Immediately notify server timeout to advance both players without waiting
    dispatchBattleAction('timeout', {
      roundIndex: state.currentRound
    });

    // Auto-advance locally after 1.8s delay to ensure game never stalls even if network drops
    setTimeout(() => {
      if (state.currentRound < state.questions.length - 1) {
        const nextRound = state.currentRound + 1;
        state.currentRound = nextRound;
        renderRoundQuestion(nextRound);
        startRoundTimer();
      }
    }, 1800);
  }

  /**
   * Broadcasted Live Score Update Handler
   */
  function onScoreUpdated(payload) {
    state.hostScore = payload.hostScore || 0;
    state.guestScore = payload.guestScore || 0;

    // Update displays
    if (el.hostScoreDisplay) el.hostScoreDisplay.textContent = `${state.hostScore.toLocaleString()} pts`;
    if (el.guestScoreDisplay) el.guestScoreDisplay.textContent = `${state.guestScore.toLocaleString()} pts`;

    // Update health meter bars
    const totalScore = Math.max(1, state.hostScore + state.guestScore);
    const hostPercent = Math.round((state.hostScore / totalScore) * 100);
    const guestPercent = 100 - hostPercent;

    if (el.hostMeterBar) el.hostMeterBar.style.width = `${Math.max(10, hostPercent)}%`;
    if (el.guestMeterBar) el.guestMeterBar.style.width = `${Math.max(10, guestPercent)}%`;

    // Floating score alert if this player scored
    if (payload.role === state.role && payload.pointsEarned > 0) {
      showFloatingScorePoints(`+${payload.pointsEarned} pts! ⚡`);
    }
  }

  function showFloatingScorePoints(text) {
    const floatEl = document.createElement('div');
    floatEl.className = 'floating-score-pill';
    floatEl.textContent = text;
    document.body.appendChild(floatEl);

    setTimeout(() => {
      floatEl.classList.add('animate-up');
    }, 10);

    setTimeout(() => {
      floatEl.remove();
    }, 1500);
  }

  /**
   * Reveal Correct Answer & Remedial Explanation for Current Round
   */
  function onRoundRevealed(payload) {
    const rIdx = typeof payload.roundIndex === 'number' ? payload.roundIndex : state.currentRound;
    if (state.lastRevealedRound >= rIdx) return;
    state.lastRevealedRound = rIdx;
    clearInterval(state.timerInterval);

    const { correctIndex, explanation, submissions } = payload;
    const buttons = el.battleOptionsGrid.querySelectorAll('.battle-opt-btn');

    buttons.forEach((btn, idx) => {
      btn.disabled = true;
      if (idx === correctIndex) {
        btn.classList.add('btn-success');
      } else if (btn.classList.contains('selected-choice')) {
        btn.classList.add('btn-danger');
      }
    });

    const isThisPlayerCorrect = (submissions && submissions[state.role]?.isCorrect);

    if (el.roundFeedbackNotice) {
      el.roundFeedbackNotice.style.display = 'block';
      el.roundFeedbackNotice.className = `round-feedback-notice ${isThisPlayerCorrect ? 'correct' : 'incorrect'}`;
      el.roundFeedbackNotice.innerHTML = `
        <strong>${isThisPlayerCorrect ? '🎉 Correct!' : '❌ Missed!'}</strong>
        <span>${explanation}</span>
      `;
    }

    // Auto advance to next round after 2 seconds if not final round
    if (state.currentRound < state.questions.length - 1) {
      setTimeout(() => {
        dispatchBattleAction('next_round', { roundIndex: state.currentRound + 1 });
      }, 2000);
    }
  }

  /**
   * Synchronized Step to Next Round
   */
  function onRoundStarted(payload) {
    if (typeof payload.currentRound !== 'number' || payload.currentRound <= state.currentRound) return;
    state.currentRound = payload.currentRound;
    renderRoundQuestion(state.currentRound);
    startRoundTimer();
  }

  // ==============================================================
  // VICTORY PODIUM & DETAILED REVIEW LOGIC
  // ==============================================================

  /**
   * Battle Concludes: Render Victory Podium & Question Review
   */
  function onBattleFinished(payload) {
    if (state.battleFinishedHandled) return;
    state.battleFinishedHandled = true;
    stopRoomPolling();
    clearInterval(state.timerInterval);

    // Switch screen to Podium
    el.arenaStage.style.display = 'none';
    el.podiumStage.style.display = 'flex';

    const { winner, hostScore, guestScore, questions, hostAnswers, guestAnswers } = payload;
    const isHost = (state.role === 'host');
    const didIWin = (isHost && winner === 'host') || (!isHost && winner === 'guest');
    const isTie = (winner === 'tie');

    // Title & Subtitle
    if (el.podiumTitle) {
      if (isTie) {
        el.podiumTitle.textContent = "IT'S A TIE! 🤝";
        el.podiumTitle.style.color = "var(--warning)";
      } else if (didIWin) {
        el.podiumTitle.textContent = "VICTORY! 🏆";
        el.podiumTitle.style.color = "var(--success)";
      } else {
        el.podiumTitle.textContent = "DEFEAT! 🛡️";
        el.podiumTitle.style.color = "var(--danger)";
      }
    }

    const hostName = payload.hostName || state.room?.host?.name || (isHost ? state.playerName : state.opponentName) || 'Host';
    const guestName = payload.guestName || state.room?.guest?.name || (!isHost ? state.playerName : state.opponentName) || 'Guest';

    if (el.podiumSubtitle) {
      if (isTie) {
        el.podiumSubtitle.textContent = `Both ${hostName} and ${guestName} finished evenly with remarkable knowledge!`;
      } else {
        const winnerName = winner === 'host' ? hostName : guestName;
        const winnerScore = winner === 'host' ? hostScore : guestScore;
        el.podiumSubtitle.innerHTML = `<strong>${escapeHtml(winnerName)}</strong> took the championship with <strong>${winnerScore.toLocaleString()} points</strong>!`;
      }
    }

    // Score comparison box
    if (el.podiumHostName) el.podiumHostName.textContent = `${hostName} (Host)`;
    if (el.podiumHostScore) el.podiumHostScore.textContent = `${hostScore.toLocaleString()} pts`;
    if (el.podiumHostBadge) {
      const hostCorrect = (hostAnswers || []).filter(a => a?.isCorrect).length;
      el.podiumHostBadge.textContent = `${hostCorrect}/${questions.length} Correct`;
    }

    if (el.podiumGuestName) el.podiumGuestName.textContent = `${guestName} (Guest)`;
    if (el.podiumGuestScore) el.podiumGuestScore.textContent = `${guestScore.toLocaleString()} pts`;
    if (el.podiumGuestBadge) {
      const guestCorrect = (guestAnswers || []).filter(a => a?.isCorrect).length;
      el.podiumGuestBadge.textContent = `${guestCorrect}/${questions.length} Correct`;
    }

    // Render Detailed Question-by-Question Review List
    if (el.podiumReviewList) {
      el.podiumReviewList.innerHTML = questions.map((q, idx) => {
        const hAns = hostAnswers ? hostAnswers[idx] : null;
        const gAns = guestAnswers ? guestAnswers[idx] : null;

        const hChoice = (hAns && hAns.optionIndex >= 0) ? q.options[hAns.optionIndex] : 'No Answer (Timed Out)';
        const gChoice = (gAns && gAns.optionIndex >= 0) ? q.options[gAns.optionIndex] : 'No Answer (Timed Out)';
        const correctChoice = q.options[q.correctIndex];

        return `
          <div class="review-item-card">
            <div class="review-item-header">
              <span class="badge badge-primary">Round ${idx + 1}</span>
              <strong style="color: var(--text-primary); font-size: 1rem;">${q.question}</strong>
            </div>

            <div class="review-players-grid">
              <div class="review-player-col ${hAns?.isCorrect ? 'correct' : 'wrong'}">
                <span class="col-player-title">${hostName} (Host):</span>
                <span>${hChoice} ${hAns?.isCorrect ? '✅' : '❌'}</span>
              </div>
              <div class="review-player-col ${gAns?.isCorrect ? 'correct' : 'wrong'}">
                <span class="col-player-title">${guestName} (Guest):</span>
                <span>${gChoice} ${gAns?.isCorrect ? '✅' : '❌'}</span>
              </div>
            </div>

            <div class="review-correct-box">
              <span class="correct-tag">✓ Correct Answer:</span>
              <strong>${correctChoice}</strong>
              <p class="review-explanation-text">${q.explanation}</p>
            </div>
          </div>
        `;
      }).join('');
    }

    // Persist Match Record and Update Leaderboard in Supabase (Module D: BattlePodium)
    persistBattleToSupabase({
      winner,
      hostId: payload.hostId || state.room?.host?.userId || null,
      guestId: payload.guestId || state.room?.guest?.userId || null,
      subject: payload.subject || state.room?.subject || 'Uploaded PDF',
      hostName,
      guestName,
      hostScore,
      guestScore,
      questions,
      hostAnswers,
      guestAnswers,
      didIWin,
      myScore: isHost ? hostScore : guestScore
    });
  }

  /**
   * Persist Battle Session and Leaderboard to Supabase Cloud Database
   */
  async function persistBattleToSupabase({
    winner,
    hostId,
    guestId,
    subject,
    hostName,
    guestName,
    hostScore,
    guestScore,
    questions,
    hostAnswers,
    guestAnswers,
    didIWin,
    myScore
  }) {
    if (!el.podiumCloudStatus) return;

    if (!window.FlashioraSupabase || !window.FlashioraSupabase.BattlePodium) {
      el.podiumCloudStatus.textContent = '☁️ Supabase BattlePodium Unavailable';
      return;
    }

    el.podiumCloudStatus.textContent = '☁️ Saving match record to Supabase Cloud...';
    el.podiumCloudStatus.style.background = 'rgba(99, 102, 241, 0.15)';
    el.podiumCloudStatus.style.color = 'var(--primary-color)';

    try {
      const currentUserId = typeof window.FlashioraSupabase.getUserId === 'function'
        ? await window.FlashioraSupabase.getUserId()
        : null;

      if (!currentUserId) {
        el.podiumCloudStatus.textContent = '⚠️ Sign in to save your match & update the Leaderboard';
        el.podiumCloudStatus.style.background = 'rgba(245, 158, 11, 0.16)';
        el.podiumCloudStatus.style.color = '#b45309';
        return;
      }

      const winnerName = winner === 'tie' ? 'Tie' : (winner === 'host' ? hostName : guestName);

      await window.FlashioraSupabase.BattlePodium.saveBattleRecord({
        roomCode: state.roomCode || 'MATCH',
        subject: subject || 'Uploaded PDF',
        role: state.role || 'host',
        hostId,
        guestId,
        hostName,
        guestName,
        hostScore,
        guestScore,
        winnerName,
        totalRounds: questions?.length || 4,
        matchData: {
          winner,
          hostAnswers,
          guestAnswers
        }
      });

      // Update authenticated player's points, matches_played, matches_won & win_rate in leaderboard
      await window.FlashioraSupabase.BattlePodium.updateUserPoints(myScore || 0, didIWin, {
        playerName: state.playerName
      });

      el.podiumCloudStatus.textContent = '☁️ Match Record & Leaderboard Saved to Supabase Cloud ✅';
      el.podiumCloudStatus.style.background = 'rgba(16, 185, 129, 0.15)';
      el.podiumCloudStatus.style.color = '#10b981';

      if (el.leaderboardModal && el.leaderboardModal.style.display === 'flex') {
        openLeaderboardModal();
      }
    } catch (err) {
      console.warn('Could not persist battle session to Supabase:', err);
      el.podiumCloudStatus.textContent = '⚠️ Battle Sync: ' + (err.message || 'Offline');
      el.podiumCloudStatus.style.background = 'rgba(239, 68, 68, 0.15)';
      el.podiumCloudStatus.style.color = '#ef4444';
    }
  }

  /**
   * Open Global Leaderboard Modal from Supabase Cloud Database
   */
  async function openLeaderboardModal() {
    if (!el.leaderboardModal || !el.leaderboardContainer) return;

    el.leaderboardModal.style.display = 'flex';
    el.leaderboardContainer.innerHTML = `
      <div style="text-align: center; padding: 2rem; color: var(--text-secondary);">
        <div class="spinner" style="margin: 0 auto 1rem; width: 28px; height: 28px; border: 3px solid rgba(99,102,241,0.2); border-top-color: var(--primary-color); border-radius: 50%; animation: spin 0.8s linear infinite;"></div>
        <p>Fetching rankings from Supabase Cloud Database...</p>
      </div>
    `;

    if (!window.FlashioraSupabase || !window.FlashioraSupabase.BattlePodium) {
      el.leaderboardContainer.innerHTML = `
        <div style="text-align: center; padding: 2rem; color: var(--text-secondary);">
          <p>Supabase client not initialized. Configure your Supabase credentials in .env.</p>
        </div>
      `;
      return;
    }

    try {
      const currentUserId = typeof window.FlashioraSupabase.getUserId === 'function'
        ? await window.FlashioraSupabase.getUserId()
        : null;
      const leaderboard = await window.FlashioraSupabase.BattlePodium.getLeaderboard(25);

      if (!leaderboard || leaderboard.length === 0) {
        el.leaderboardContainer.innerHTML = `
          <div style="text-align: center; padding: 2.5rem; color: var(--text-secondary);">
            <div style="font-size: 2.5rem; margin-bottom: 0.5rem;">⚔️</div>
            <h4>No Battle Records Yet</h4>
            <p style="font-size: 0.85rem; margin-top: 0.4rem;">Complete your first 1v1 multiplayer quiz battle to claim the #1 spot on the Supabase leaderboard!</p>
          </div>
        `;
        return;
      }

      el.leaderboardContainer.innerHTML = `
        <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 0.88rem;">
          <thead>
            <tr style="border-bottom: 2px solid var(--border-color); color: var(--text-secondary);">
              <th style="padding: 0.75rem 0.5rem;">Rank</th>
              <th style="padding: 0.75rem 0.5rem;">Scholar</th>
              <th style="padding: 0.75rem 0.5rem; text-align: right;">Points</th>
              <th style="padding: 0.75rem 0.5rem; text-align: center;">Wins</th>
              <th style="padding: 0.75rem 0.5rem; text-align: right;">Win %</th>
            </tr>
          </thead>
          <tbody>
            ${leaderboard.map((row, idx) => {
              const rankIcons = ['🥇', '🥈', '🥉'];
              const rankDisplay = idx < 3 ? rankIcons[idx] : `#${idx + 1}`;
              const matchesPlayed = Number(row.matches_played) || 0;
              const matchesWon = Number(row.matches_won) || 0;
              const winPct = matchesPlayed > 0
                ? Math.round((matchesWon / matchesPlayed) * 100)
                : Math.round(Number(row.win_rate) || 0);
              const name = (row.username && row.username.trim()) || `Scholar ${idx + 1}`;
              const isMe = Boolean(currentUserId && row.user_id && row.user_id === currentUserId);

              return `
                <tr style="border-bottom: 1px solid var(--border-color); ${isMe ? 'background: rgba(16,185,129,0.09); font-weight: 700;' : (idx === 0 ? 'background: rgba(99,102,241,0.06); font-weight: 600;' : '')}">
                  <td style="padding: 0.75rem 0.5rem; font-size: 1.05rem;">${rankDisplay}</td>
                  <td style="padding: 0.75rem 0.5rem;">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                      <div style="width: 28px; height: 28px; flex-shrink: 0; border-radius: 50%; background: var(--primary); color: white; display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 700;">
                        ${escapeHtml(name.substring(0, 2).toUpperCase())}
                      </div>
                      <span style="color: var(--text-primary); font-weight: 600;">
                        ${escapeHtml(name)}${isMe ? ' <span style="font-size:0.74rem; color: var(--primary);">(You)</span>' : ''}
                      </span>
                    </div>
                  </td>
                  <td style="padding: 0.75rem 0.5rem; text-align: right; color: var(--primary); font-weight: 700;">
                    ${(Number(row.total_points) || 0).toLocaleString()}
                  </td>
                  <td style="padding: 0.75rem 0.5rem; text-align: center; color: var(--text-secondary);">
                    ${matchesWon} / ${matchesPlayed}
                  </td>
                  <td style="padding: 0.75rem 0.5rem; text-align: right; font-weight: 600; color: ${winPct >= 60 ? '#10b981' : 'var(--text-secondary)'};">
                    ${winPct}%
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    } catch (err) {
      el.leaderboardContainer.innerHTML = `
        <div style="text-align: center; padding: 2rem; color: #ef4444;">
          <p>⚠️ Error fetching leaderboard: ${escapeHtml(err.message)}</p>
        </div>
      `;
    }
  }

  /**
   * Bind DOM Click & Input Listeners
   */
  function bindEvents() {
    // Leaderboard Modal (Supabase BattlePodium)
    el.btnViewLeaderboard?.addEventListener('click', openLeaderboardModal);
    el.btnPodiumLeaderboard?.addEventListener('click', openLeaderboardModal);
    el.btnCloseLeaderboard?.addEventListener('click', () => {
      if (el.leaderboardModal) el.leaderboardModal.style.display = 'none';
    });
    el.leaderboardModal?.addEventListener('click', (e) => {
      if (e.target === el.leaderboardModal) {
        el.leaderboardModal.style.display = 'none';
      }
    });

    el.btnGenerateRoom?.addEventListener('click', createBattleRoom);
    el.btnJoinRoom?.addEventListener('click', joinBattleRoom);

    el.btnCopyCode?.addEventListener('click', () => {
      const code = el.generatedRoomCode?.textContent;
      if (code) {
        navigator.clipboard.writeText(code).then(() => {
          el.btnCopyCode.textContent = 'Copied! ✅';
          setTimeout(() => el.btnCopyCode.textContent = 'Copy', 2000);
        });
      }
    });

    el.btnStartArena?.addEventListener('click', () => {
      dispatchBattleAction('start');
    });

    // Auto-uppercase room code input
    el.joinCodeInput?.addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase();
    });

    // Rematch button
    el.btnPlayRematch?.addEventListener('click', () => {
      location.reload();
    });

    // Keyboard Shortcuts Navigation for 1v1 Battle Arena (1-4 or A-D)
    document.addEventListener('keydown', (e) => {
      // Don't trigger if typing in an input
      if (['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;

      if (el.arenaStage && el.arenaStage.style.display !== 'none' && !state.hasAnsweredRound) {
        const keyMap = {
          '1': 0, 'a': 0, 'A': 0,
          '2': 1, 'b': 1, 'B': 1,
          '3': 2, 'c': 2, 'C': 2,
          '4': 3, 'd': 3, 'D': 3
        };

        if (keyMap[e.key] !== undefined) {
          e.preventDefault();
          submitAnswer(keyMap[e.key]);
        }
      }
    });
  }

  // Initialize
  document.addEventListener('DOMContentLoaded', () => {
    initElements();
    bindEvents();
    initSupabaseIfAvailable();
    loadUploadedBattleDocuments();

    if (window.FlashioraSupabase && typeof window.FlashioraSupabase.onReady === 'function') {
      window.FlashioraSupabase.onReady(() => {
        loadUploadedBattleDocuments();
      });
    }

    window.addEventListener('flashiora:user-changed', () => {
      loadUploadedBattleDocuments();
    });
  });

  // Global Export
  window.FlashioraBattle = {
    state,
    createBattleRoom,
    joinBattleRoom,
    submitAnswer
  };

})();
