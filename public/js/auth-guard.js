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
     * Automatically update the top navbar with real user profile or Sign In button
     */
    updateNavbar() {
      const user = this.getUser();
      const userMenus = document.querySelectorAll('.user-profile-menu');

      userMenus.forEach(menu => {
        if (user && user.name) {
          const initials = user.initials || user.name.slice(0, 2).toUpperCase();
          menu.href = '#';
          menu.innerHTML = `
            <div class="user-avatar" style="background: var(--primary); color: #fff;">${initials}</div>
            <span style="font-weight: 700;">${user.name}</span>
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

  // Run on page load
  document.addEventListener('DOMContentLoaded', () => {
    Auth.updateNavbar();
  });

  window.FlashioraAuth = Auth;
})();
