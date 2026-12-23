/**
 * ===================================================================
 * FLASHIORA — Universal Notification System & Floating Toaster
 * Real-time notification bell in navbar with persistent history
 * ===================================================================
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'flashiora_notifications';
  const DEDUPE_STORAGE_KEY = 'flashiora_notif_dedupe_v1';
  const MAX_NOTIFS = 25;
  const DEFAULT_DEDUPE_MS = 5 * 60 * 1000;

  function getDedupeMap() {
    try {
      const raw = sessionStorage.getItem(DEDUPE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveDedupeMap(map) {
    try {
      const now = Date.now();
      const pruned = {};
      for (const [k, ts] of Object.entries(map)) {
        if (now - ts < 30 * 60 * 1000) pruned[k] = ts;
      }
      sessionStorage.setItem(DEDUPE_STORAGE_KEY, JSON.stringify(pruned));
    } catch {}
  }

  const FlashioraNotify = {
    /**
     * Get all notifications from localStorage
     */
    getAll() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
      } catch (e) {
        return [];
      }
    },

    /**
     * Save notifications array
     */
    saveAll(notifs) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(notifs.slice(0, MAX_NOTIFS)));
      } catch (e) {
        console.error('Error saving notifications:', e);
      }
      this.updateNavbarBadge();
    },

    /**
     * Trigger a new notification once (deduplicated to prevent repeat spam)
     * @param {Object} opts { title, message, link, icon, type, dedupeKey, cooldownMs }
     */
    notify({ title = 'Notification', message = '', link = null, icon = '🔔', type = 'info', dedupeKey = null, cooldownMs = DEFAULT_DEDUPE_MS }) {
      const key = dedupeKey || `${title}|${message}|${link || ''}`;
      const now = Date.now();
      const dedupeMap = getDedupeMap();
      if (dedupeMap[key] && (now - dedupeMap[key]) < cooldownMs) {
        return null;
      }
      dedupeMap[key] = now;
      saveDedupeMap(dedupeMap);

      const notifs = this.getAll();
      // Remove duplicate unread entry with same title+message so the dropdown stays clean
      const filtered = notifs.filter(n => !(n.title === title && n.message === message));
      const newNotif = {
        id: 'notif_' + now + '_' + Math.floor(Math.random() * 1000),
        title,
        message,
        link,
        icon,
        type,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        date: new Date().toLocaleDateString(),
        unread: true
      };

      filtered.unshift(newNotif);
      this.saveAll(filtered);

      // 1. Show interactive floating toast banner
      this.showToast(newNotif);

      // 2. Render dropdown if open
      this.renderList();
      return newNotif;
    },

    /**
     * Display floating toast banner (max 2 visible at once)
     */
    showToast(notif) {
      let toastContainer = document.getElementById('flashiora-toast-container');
      if (!toastContainer) {
        toastContainer = document.createElement('div');
        toastContainer.id = 'flashiora-toast-container';
        toastContainer.className = 'flashiora-toast-container';
        document.body.appendChild(toastContainer);
      }

      while (toastContainer.children.length >= 2) {
        toastContainer.firstElementChild?.remove();
      }

      const toast = document.createElement('div');
      toast.className = 'flashiora-toast';
      toast.innerHTML = `
        <div class="toast-icon">${notif.icon}</div>
        <div class="toast-body">
          <div class="toast-title">${notif.title}</div>
          <div class="toast-msg">${notif.message}</div>
        </div>
        <button class="toast-close" title="Close">&times;</button>
      `;

      if (notif.link) {
        toast.style.cursor = 'pointer';
        toast.addEventListener('click', (e) => {
          if (!e.target.classList.contains('toast-close')) {
            window.location.href = notif.link;
          }
        });
      }

      toast.querySelector('.toast-close').addEventListener('click', (e) => {
        e.stopPropagation();
        toast.classList.add('hide');
        setTimeout(() => toast.remove(), 300);
      });

      toastContainer.appendChild(toast);

      // Auto dismiss after 5 seconds
      setTimeout(() => {
        if (toast.parentElement) {
          toast.classList.add('hide');
          setTimeout(() => toast.remove(), 300);
        }
      }, 5000);
    },

    /**
     * Clear all notifications
     */
    clearAll() {
      localStorage.removeItem(STORAGE_KEY);
      this.updateNavbarBadge();
      this.renderList();
    },

    /**
     * Mark all as read
     */
    markAllAsRead() {
      const notifs = this.getAll();
      notifs.forEach(n => n.unread = false);
      this.saveAll(notifs);
    },

    /**
     * Mount notification bell and dropdown into the top navbar
     */
    mountNavbar() {
      const navActions = document.querySelector('.nav-actions');
      if (!navActions) return;

      // Avoid duplicate mounting
      if (document.getElementById('nav-notifications-wrapper')) return;

      const wrapper = document.createElement('div');
      wrapper.id = 'nav-notifications-wrapper';
      wrapper.className = 'notifications-dropdown-wrapper';
      wrapper.innerHTML = `
        <button type="button" id="btn-notifications-toggle" class="notifications-bell-btn" title="View Notifications" aria-label="Notifications">
          <span>🔔</span>
          <span id="notifications-count-badge" class="notifications-badge" style="display: none;">0</span>
        </button>
        <div id="notifications-menu" class="notifications-menu" style="display: none;">
          <div class="notifications-menu-header">
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <span style="font-size: 1.15rem;">🔔</span>
              <span style="font-weight: 700; font-size: 0.95rem; color: var(--text-primary);">Notifications</span>
            </div>
            <button type="button" id="btn-clear-all-notifs" class="btn-clear-notifs">Clear All</button>
          </div>
          <div id="notifications-menu-list" class="notifications-menu-list"></div>
        </div>
      `;

      // Insert right before theme-toggle-btn or as first item in nav-actions
      const themeBtn = navActions.querySelector('#theme-toggle-btn');
      if (themeBtn) {
        navActions.insertBefore(wrapper, themeBtn);
      } else {
        navActions.prepend(wrapper);
      }

      // Bind events
      const toggleBtn = wrapper.querySelector('#btn-notifications-toggle');
      const menu = wrapper.querySelector('#notifications-menu');
      const clearBtn = wrapper.querySelector('#btn-clear-all-notifs');

      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = menu.style.display !== 'none';
        menu.style.display = isOpen ? 'none' : 'block';
        if (!isOpen) {
          this.markAllAsRead();
          this.renderList();
        }
      });

      clearBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.clearAll();
      });

      // Close dropdown when clicking outside
      document.addEventListener('click', (e) => {
        if (!wrapper.contains(e.target)) {
          menu.style.display = 'none';
        }
      });

      this.updateNavbarBadge();
    },

    /**
     * Update the red count badge on the bell
     */
    updateNavbarBadge() {
      const badge = document.getElementById('notifications-count-badge');
      if (!badge) return;

      const notifs = this.getAll();
      const unreadCount = notifs.filter(n => n.unread).length;

      if (unreadCount > 0) {
        badge.textContent = unreadCount > 9 ? '9+' : unreadCount;
        badge.style.display = 'flex';
        badge.classList.add('pulse');
      } else {
        badge.style.display = 'none';
        badge.classList.remove('pulse');
      }
    },

    /**
     * Render the list inside the dropdown menu
     */
    renderList() {
      const listEl = document.getElementById('notifications-menu-list');
      if (!listEl) return;

      const notifs = this.getAll();

      if (notifs.length === 0) {
        listEl.innerHTML = `
          <div class="notifications-empty">
            <span style="font-size: 2.2rem; display: block; margin-bottom: 0.5rem;">🔕</span>
            <strong style="color: var(--text-primary); font-size: 0.9rem;">No Notifications Yet</strong>
            <p style="font-size: 0.8rem; color: var(--text-muted); margin: 0.35rem 0 0;">
              Your generated AI quizzes, flashcards, and explanations will appear here!
            </p>
          </div>
        `;
        return;
      }

      listEl.innerHTML = notifs.map(n => `
        <div class="notif-item ${n.unread ? 'unread' : ''}" data-link="${n.link || ''}">
          <div class="notif-item-icon">${n.icon}</div>
          <div class="notif-item-content">
            <div class="notif-item-title">${n.title}</div>
            <div class="notif-item-msg">${n.message}</div>
            <div class="notif-item-time">${n.time}</div>
          </div>
        </div>
      `).join('');

      // Add click listeners to items with links
      listEl.querySelectorAll('.notif-item').forEach(item => {
        const link = item.getAttribute('data-link');
        if (link) {
          item.addEventListener('click', () => {
            window.location.href = link;
          });
        }
      });
    }
  };

  // Mount on DOM ready
  document.addEventListener('DOMContentLoaded', () => {
    FlashioraNotify.mountNavbar();
  });

  window.FlashioraNotify = FlashioraNotify;
})();
