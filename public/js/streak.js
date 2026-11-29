/* ===================================================================
   STREAK.JS — Real-Time, User-Specific Consistency & Activity Tracker
   Tracks consecutive active days and renders dynamic calendar boxes:
   - Green (#92c65a / #4f7732) for active days
   - White / light surface for inactive days
   - Supports Tomorrow / Upcoming, Week, and Month filters
   - Scoped per user ID + real-time Supabase SM-2 schedule sync
   =================================================================== */

(function () {
  'use strict';

  function getUserId() {
    try {
      const user = (window.FlashioraAuth && typeof window.FlashioraAuth.getUser === 'function')
        ? window.FlashioraAuth.getUser()
        : JSON.parse(localStorage.getItem('flashiora_user') || 'null');
      if (user && user.id) return user.id;
      if (user && user.email) return user.email.replace(/[^a-zA-Z0-9]/g, '_');
    } catch (e) {
      // ignore
    }
    return 'guest';
  }

  function getStorageKey() {
    return `flashiora_activity_log_${getUserId()}`;
  }

  function getStatsKey() {
    return `flashiora_streak_stats_${getUserId()}`;
  }

  // Helper: Format Date to YYYY-MM-DD
  function formatDateKey(d) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  // Load user-specific activity records (no fake demo seed)
  function getActivityLog() {
    const key = getStorageKey();
    let log = {};
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        log = JSON.parse(raw) || {};
      }
    } catch (e) {
      console.warn('Failed to parse activity log, resetting', e);
      log = {};
    }

    // For signed-in users, record today's active check-in automatically
    const userId = getUserId();
    if (userId !== 'guest') {
      const todayKey = formatDateKey(new Date());
      if (!log[todayKey]) {
        log[todayKey] = { count: 1, minutes: 5, action: 'login_checkin' };
        localStorage.setItem(key, JSON.stringify(log));
      }
    }

    return log;
  }

  // Record an active study event today
  function logTodayActivity(actionType = 'study_session') {
    const key = getStorageKey();
    const log = getActivityLog();
    const todayKey = formatDateKey(new Date());

    if (!log[todayKey]) {
      log[todayKey] = { count: 0, minutes: 0 };
    }
    log[todayKey].count += 1;
    log[todayKey].minutes += 5;
    log[todayKey].lastAction = actionType;
    localStorage.setItem(key, JSON.stringify(log));

    updateStreakStats();
    renderStreakComponent();
  }

  // Calculate real current streak, best streak, and total active days
  function calculateStreak() {
    const log = getActivityLog();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayKey = formatDateKey(today);

    let currentStreak = 0;
    const checkDate = new Date(today);

    // If today has activity, count backwards from today; otherwise check yesterday to keep streak alive
    if (!log[todayKey] || log[todayKey].count <= 0) {
      checkDate.setDate(checkDate.getDate() - 1);
    }

    while (true) {
      const key = formatDateKey(checkDate);
      if (log[key] && log[key].count > 0) {
        currentStreak++;
        checkDate.setDate(checkDate.getDate() - 1);
      } else {
        break;
      }
    }

    // Preserve historical best streak for this user
    let savedBest = 0;
    try {
      const saved = JSON.parse(localStorage.getItem(getStatsKey()) || '{}');
      savedBest = saved.bestStreak || 0;
    } catch (e) {
      savedBest = 0;
    }

    const totalActiveDays = Object.keys(log).filter(k => log[k] && log[k].count > 0).length;
    const bestStreak = Math.max(currentStreak, savedBest);

    return {
      currentStreak,
      bestStreak,
      isActiveToday: !!(log[todayKey] && log[todayKey].count > 0),
      totalActiveDays
    };
  }

  function updateStreakStats() {
    const stats = calculateStreak();
    localStorage.setItem(getStatsKey(), JSON.stringify(stats));
    return stats;
  }

  // Generate boxes based on view scope: 'week', 'month', 'upcoming'
  function generateActivityDays(scope = 'month') {
    const log = getActivityLog();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const days = [];

    if (scope === 'week') {
      const currentDay = today.getDay();
      const diffToMonday = (currentDay === 0 ? -6 : 1) - currentDay;
      const monday = new Date(today);
      monday.setDate(today.getDate() + diffToMonday);

      for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        const key = formatDateKey(d);
        const isPastOrToday = d <= today;
        const isToday = d.getTime() === today.getTime();
        const isTomorrow = d.getTime() === (today.getTime() + 86400000);
        const isActive = isPastOrToday && log[key] && log[key].count > 0;

        days.push({
          date: d,
          key,
          dayNum: d.getDate(),
          dayName: d.toLocaleDateString('en-US', { weekday: 'short' }),
          isActive,
          isToday,
          isTomorrow,
          isFuture: d > today,
          details: log[key] || null
        });
      }
    } else if (scope === 'upcoming') {
      for (let i = 0; i < 7; i++) {
        const d = new Date(today);
        d.setDate(today.getDate() + i);
        const key = formatDateKey(d);
        const isToday = i === 0;
        const isTomorrow = i === 1;
        const isActive = isToday && log[key] && log[key].count > 0;

        days.push({
          date: d,
          key,
          dayNum: d.getDate(),
          dayName: isToday ? 'Today' : (isTomorrow ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short' })),
          isActive,
          isToday,
          isTomorrow,
          isFuture: i > 0,
          scheduledGoal: isTomorrow ? 'Tomorrow Review' : (i > 1 ? 'Scheduled Review' : 'Active Today')
        });
      }
    } else {
      const year = today.getFullYear();
      const month = today.getMonth();
      const firstDay = new Date(year, month, 1);
      const lastDay = new Date(year, month + 1, 0);

      const leadingBlanks = (firstDay.getDay() + 6) % 7;
      for (let b = 0; b < leadingBlanks; b++) {
        days.push({ isBlank: true });
      }

      for (let dayNum = 1; dayNum <= lastDay.getDate(); dayNum++) {
        const d = new Date(year, month, dayNum);
        const key = formatDateKey(d);
        const isPastOrToday = d <= today;
        const isToday = d.getTime() === today.getTime();
        const isTomorrow = d.getTime() === (today.getTime() + 86400000);
        const isActive = isPastOrToday && log[key] && log[key].count > 0;

        days.push({
          date: d,
          key,
          dayNum,
          dayName: d.toLocaleDateString('en-US', { weekday: 'narrow' }),
          isActive,
          isToday,
          isTomorrow,
          isFuture: d > today,
          details: log[key] || null
        });
      }
    }

    return days;
  }

  // Asynchronously fetch real tomorrow SM-2 due count from Supabase
  async function syncTomorrowDueStatus() {
    const el = document.getElementById('streak-tomorrow-status');
    if (!el) return;

    try {
      if (window.FlashioraSupabase && window.FlashioraSupabase.SM2Engine) {
        const decks = await window.FlashioraSupabase.SM2Engine.getDecks();
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const tomorrowStr = formatDateKey(tomorrow);
        let dueTomorrow = 0;

        (decks || []).forEach(d => {
          (d.flashcards || []).forEach(c => {
            if (c.next_review_date && c.next_review_date <= tomorrowStr) {
              dueTomorrow++;
            }
          });
        });

        el.textContent = dueTomorrow > 0 ? `${dueTomorrow} Cards Due` : 'All Clear 👍';
      }
    } catch (e) {
      // Keep default status if offline
    }
  }

  // Render the Streak & Activity Container into the DOM
  function renderStreakComponent() {
    const container = document.getElementById('streak-tracker-container');
    if (!container) return;

    const stats = calculateStreak();
    const currentScope = container.getAttribute('data-scope') || 'month';
    const dayData = generateActivityDays(currentScope);

    const activeInView = dayData.filter(d => !d.isBlank && d.isActive).length;
    const totalDaysInView = dayData.filter(d => !d.isBlank && !d.isFuture).length || 1;
    const completionPct = Math.round((activeInView / totalDaysInView) * 100);

    const now = new Date();
    const monthName = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

    container.innerHTML = `
      <div class="streak-card">
        <!-- Streak Top Summary Bar -->
        <div class="streak-head">
          <div class="streak-badge-group">
            <div class="streak-flame-icon">🔥</div>
            <div>
              <div class="streak-days-counter">
                <span class="count-num">${stats.currentStreak}</span>
                <span class="count-label">Day Streak!</span>
              </div>
              <p class="streak-sub">
                ${stats.isActiveToday
                  ? '✅ <strong>Active Today!</strong> Streak safely preserved.'
                  : '⚠️ <strong>Study today</strong> to start or maintain your streak!'}
              </p>
            </div>
          </div>

          <!-- View Controls: Week / Month / Tomorrow & Upcoming -->
          <div class="streak-scope-picker" role="tablist" aria-label="Activity Timeframe">
            <button type="button" class="scope-btn ${currentScope === 'week' ? 'active' : ''}" data-set-scope="week">
              This Week
            </button>
            <button type="button" class="scope-btn ${currentScope === 'month' ? 'active' : ''}" data-set-scope="month">
              ${monthName}
            </button>
            <button type="button" class="scope-btn ${currentScope === 'upcoming' ? 'active' : ''}" data-set-scope="upcoming">
              Tomorrow &amp; Ahead
            </button>
          </div>
        </div>

        <!-- Consistency Stats Row -->
        <div class="streak-metrics-strip">
          <div class="metric-item">
            <span class="metric-label">Consistency Rate</span>
            <strong class="metric-val text-green">${completionPct}%</strong>
          </div>
          <div class="metric-divider"></div>
          <div class="metric-item">
            <span class="metric-label">Best Streak</span>
            <strong class="metric-val">${stats.bestStreak} Days</strong>
          </div>
          <div class="metric-divider"></div>
          <div class="metric-item">
            <span class="metric-label">Total Active Days</span>
            <strong class="metric-val text-green">${stats.totalActiveDays} Days</strong>
          </div>
          <div class="metric-divider"></div>
          <div class="metric-item">
            <span class="metric-label">Tomorrow Status</span>
            <strong id="streak-tomorrow-status" class="metric-val text-amber">All Clear 👍</strong>
          </div>
        </div>

        <!-- Activity Grid / Calendar Boxes -->
        <div class="streak-grid-wrapper">
          <div class="activity-boxes-grid ${currentScope}">
            ${dayData.map(d => {
              if (d.isBlank) {
                return `<div class="day-box blank" aria-hidden="true"></div>`;
              }

              let statusClass = 'box-inactive';
              let tooltip = `${d.key}: No activity recorded (Inactive)`;

              if (d.isActive) {
                statusClass = 'box-active';
                tooltip = `${d.key}: Active! Completed review sessions.`;
              } else if (d.isFuture) {
                statusClass = d.isTomorrow ? 'box-tomorrow' : 'box-future';
                tooltip = d.isTomorrow ? `Tomorrow: Scheduled review goal ready!` : `${d.key}: Upcoming scheduled review`;
              }

              if (d.isToday) {
                statusClass += ' is-today-highlight';
              }

              return `
                <div class="day-box ${statusClass}" title="${tooltip}" tabindex="0">
                  <span class="box-num">${d.dayNum}</span>
                  ${currentScope !== 'month' ? `<span class="box-dayname">${d.dayName}</span>` : ''}
                  ${d.isActive ? `<span class="box-check">✓</span>` : ''}
                  ${d.isTomorrow ? `<span class="box-badge">TMRW</span>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Color Legend -->
        <div class="streak-legend">
          <div class="legend-item">
            <span class="legend-swatch box-active">✓</span>
            <span>Active Day (Green)</span>
          </div>
          <div class="legend-item">
            <span class="legend-swatch box-inactive"></span>
            <span>Inactive Day (White)</span>
          </div>
          <div class="legend-item">
            <span class="legend-swatch is-today-ring"></span>
            <span>Today</span>
          </div>
          <div class="legend-item">
            <span class="legend-swatch box-tomorrow"></span>
            <span>Tomorrow (Upcoming Target)</span>
          </div>
        </div>
      </div>
    `;

    // Attach click listeners to scope buttons
    container.querySelectorAll('[data-set-scope]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const targetScope = e.currentTarget.getAttribute('data-set-scope');
        container.setAttribute('data-scope', targetScope);
        renderStreakComponent();
      });
    });

    syncTomorrowDueStatus();
  }

  // Initialize on DOM ready and re-render whenever auth user changes
  document.addEventListener('DOMContentLoaded', () => {
    updateStreakStats();
    renderStreakComponent();

    if (window.FlashioraSupabase && typeof window.FlashioraSupabase.onReady === 'function') {
      window.FlashioraSupabase.onReady(() => {
        updateStreakStats();
        renderStreakComponent();
      });
    }
  });

  window.addEventListener('flashiora:user-changed', () => {
    updateStreakStats();
    renderStreakComponent();
  });

  // Expose global Flashiora Tracker API
  window.FlashioraTracker = {
    logActivity: logTodayActivity,
    getStreak: calculateStreak,
    render: renderStreakComponent
  };
})();
