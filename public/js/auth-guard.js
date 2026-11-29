/**
 * ===================================================================
 * FLASHIORA — Universal Authentication Guard & Session Manager
 * Phase 7: Authentication Gating for Uploads, Study Sessions & Profile
 * ===================================================================
 */

(function () {
  'use strict';

  const USER_STORAGE_KEY = 'flashiora_user';

  const Auth = {
    /**
     * Get currently signed in user object from localStorage
     */
    getUser() {
      try {
        const raw = localStorage.getItem(USER_STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },

    /**
     * Set signed in user
     */
    setUser(userObj) {
      if (!userObj) {
        localStorage.removeItem(USER_STORAGE_KEY);
      } else {
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(userObj));
      }
      this.updateNavbar();
      window.dispatchEvent(new CustomEvent('flashiora:user-changed', { detail: userObj || null }));
    },

    /**
     * Check if a valid session exists
     */
    isAuthenticated() {
      const user = this.getUser();
      return Boolean(user && user.loggedIn !== false);
    },

    /**
     * Guard function: requires authentication before performing an action
     * Returns true if allowed, or redirects to auth.html and returns false
     */
    requireAuth(actionDescription = 'perform this action') {
      if (this.isAuthenticated()) {
        return true;
      }

      // Store intended destination
      sessionStorage.setItem('flashiora_redirect_after_login', window.location.href);

      // Show alert and redirect
      alert(`⚠️ Authentication Required: Please sign in or create an account first to ${actionDescription}.`);
      window.location.href = 'auth.html';
      return false;
    },

    /**
     * Sign out user from Supabase and redirect to auth.html
     */
    async signOut() {
      if (window.FlashioraSupabase && window.FlashioraSupabase.Auth) {
        try {
          await window.FlashioraSupabase.Auth.signOut();
        } catch (e) {
          console.warn('Supabase sign out:', e);
        }
      }
      localStorage.removeItem(USER_STORAGE_KEY);
      alert('You have been signed out successfully.');
      window.location.href = 'auth.html';
    },

    /**
     * Automatically update the top navbar and all page greetings with real user profile
     */
    updateNavbar() {
      const user = this.getUser();
      const userMenus = document.querySelectorAll('.user-profile-menu');
      const greetingElements = document.querySelectorAll('.user-greeting-name');
      const heroGreeting = document.getElementById('hero-greeting-heading');
      const hostNameInput = document.getElementById('host-name-input');
      const readerGreeting = document.getElementById('reader-user-greeting');

      const displayName = (user && user.name) ? user.name : null;

      // 1. Update all greeting spans on current page
      if (displayName) {
        greetingElements.forEach(el => {
          el.textContent = displayName;
        });

        if (heroGreeting) {
          heroGreeting.innerHTML = `Hello, <span class="user-greeting-name" style="color: var(--primary);">${displayName}</span>! Ready to Study? 🚀`;
        }

        if (hostNameInput && !hostNameInput.value) {
          hostNameInput.value = displayName;
        }

        if (readerGreeting) {
          readerGreeting.textContent = displayName;
        }
      } else {
        greetingElements.forEach(el => {
          el.textContent = 'Scholar';
        });
        if (heroGreeting) {
          heroGreeting.innerHTML = `Hello, <span class="user-greeting-name" style="color: var(--primary);">Scholar</span>! Ready to Study? 🚀`;
        }
      }

      // 2. Update Navbars
      userMenus.forEach(menu => {
        if (displayName) {
          const initials = user.initials || displayName.slice(0, 2).toUpperCase();
          menu.href = '#';
          menu.innerHTML = `
            <div class="user-avatar" style="background: var(--primary); color: #fff;">${initials}</div>
            <span style="font-weight: 700;">${displayName}</span>
            <button type="button" class="btn-signout-nav" title="Sign Out" style="background: none; border: none; cursor: pointer; font-size: 1rem; margin-left: 0.35rem; color: var(--text-muted);">🚪</button>
          `;

          const signoutBtn = menu.querySelector('.btn-signout-nav');
          signoutBtn?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (confirm('Are you sure you want to sign out?')) {
              Auth.signOut();
            }
          });
        } else {
          menu.href = 'auth.html';
          menu.innerHTML = `
            <span class="btn btn-primary btn-sm" style="padding: 0.35rem 0.85rem; font-size: 0.85rem;">Sign In / Sign Up</span>
          `;
        }
      });
    }
  };

  // Run on page load and resolve Supabase Session
  document.addEventListener('DOMContentLoaded', () => {
    Auth.updateNavbar();

    // Check live Supabase session (resolves Google OAuth token from URL immediately)
    if (window.FlashioraSupabase && typeof window.FlashioraSupabase.onReady === 'function') {
      window.FlashioraSupabase.onReady(async (client) => {
        try {
          if (!client) return;
          const { data: { session } } = await client.auth.getSession();
          if (session?.user) {
            const u = session.user;
            const displayName = u.user_metadata?.full_name || u.user_metadata?.name || u.user_metadata?.username || u.email?.split('@')[0] || 'Scholar';
            Auth.setUser({
              id: u.id,
              name: displayName,
              email: u.email,
              initials: displayName.slice(0, 2).toUpperCase(),
              loggedIn: true,
              loginAt: Date.now()
            });
          }
        } catch (e) {
          console.warn('Session resolve:', e);
        }
        Auth.updateNavbar();
      });
    }
  });

  window.FlashioraAuth = Auth;
})();
