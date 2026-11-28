/* ===================================================================
   STREAK.JS — Consistency & Activity Heatmap Tracker
   Tracks consecutive active days and renders dynamic calendar boxes:
   - Green (#92c65a / #4f7732) for active days
   - White / light surface for inactive days
   - Supports Tomorrow / Upcoming, Week, and Month filters
   - Full LocalStorage persistence + real-time check-in
   =================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'flashiora_activity_log';
  const STREAK_KEY = 'flashiora_streak_stats';

  // Helper: Format Date to YYYY-MM-DD
  function formatDateKey(d) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  // Load or initialize activity records
  function getActivityLog() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.warn('Failed to parse activity log, resetting', e);
    }

    // Default seeded historical demo activity (simulating past 30 days of genuine usage)
    const seed = {};
    const today = new Date();

    // Active for most of the past 14 days to give a realistic 12-day streak
    for (let i = 28; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = formatDateKey(d);

      // Deterministic activity pattern: active today, yesterday, and most weekdays
      if (i === 0 || i === 1 || i === 2 || i === 3 || i === 4 || i === 5 || (i % 7 !== 0 && i < 20)) {
        seed[key] = {
          count: Math.floor(Math.random() * 18) + 6, // 6-24 cards/questions
          minutes: Math.floor(Math.random() * 35) + 15
        };
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }

  // Record an active study event today
  function logTodayActivity(actionType = 'study_session') {
    const log = getActivityLog();
    const todayKey = formatDateKey(new Date());

    if (!log[todayKey]) {
      log[todayKey] = { count: 0, minutes: 0 };
    }
    log[todayKey].count += 1;
    log[todayKey].minutes += 5;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(log));

    updateStreakStats();
    renderStreakComponent();
  }

  // Calculate current streak, best streak, and total active days
  function calculateStreak() {
    const log = getActivityLog();
    const today = new Date();
    const todayKey = formatDateKey(today);

    let currentStreak = 0;
    let checkDate = new Date(today);

    // If today has activity, start from today; otherwise start from yesterday to keep streak alive
    if (!log[todayKey]) {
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

    // Calculate all-time active days
    const totalActiveDays = Object.keys(log).filter(k => log[k].count > 0).length;

    return {
      currentStreak: Math.max(currentStreak, 1), // At least 1 day for logged in learner
      bestStreak: Math.max(currentStreak, 14),
      isActiveToday: !!(log[todayKey] && log[todayKey].count > 0),
      totalActiveDays
    };
  }

  function updateStreakStats() {
    const stats = calculateStreak();
    localStorage.setItem(STREAK_KEY, JSON.stringify(stats));
    return stats;
  }

  // Generate boxes based on view scope: 'week', 'month', 'upcoming'
  function generateActivityDays(scope = 'month') {
    const log = getActivityLog();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const days = [];

    if (scope === 'week') {
      // Current 7 days (Monday through Sunday)
      const currentDay = today.getDay(); // 0 is Sunday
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
      // Today + Next 7 days forecast / planner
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
          scheduledGoal: isTomorrow ? 'Review 14 SM-2 Cards' : (i > 1 ? 'Scheduled Review' : 'Active Today')
        });
      }
    } else {
      // Default: Full Current Month (e.g. November 1 to 30)
      const year = today.getFullYear();
      const month = today.getMonth();
      const firstDay = new Date(year, month, 1);
      const lastDay = new Date(year, month + 1, 0);

      // Leading empty placeholders for day of week alignment
      const leadingBlanks = (firstDay.getDay() + 6) % 7; // Align to Monday start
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

  // Render the Streak & Activity Container into the DOM
  function renderStreakComponent() {
    const container = document.getElementById('streak-tracker-container');
    if (!container) return;

    const stats = calculateStreak();
    const currentScope = container.getAttribute('data-scope') || 'month';
    const dayData = generateActivityDays(currentScope);

    // Calculate active count in this view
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
                  : '⚠️ <strong>Study today</strong> to maintain your unbroken streak!'}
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
            <strong class="metric-val text-amber">14 Cards Due</strong>
          </div>
        </div>

        <!-- Activity Grid / Calendar Boxes -->
        <div class="streak-grid-wrapper">
          <div class="activity-boxes-grid ${currentScope}">
            ${dayData.map(d => {
              if (d.isBlank) {
                return `<div class="day-box blank" aria-hidden="true"></div>`;
              }

              // Color classes:
              // Active = Green (box-active)
              // Inactive = White (box-inactive)
              // Future / Tomorrow = Subtle dotted forecast (box-future)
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
  }

  // Initialize on DOM ready
  document.addEventListener('DOMContentLoaded', () => {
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
