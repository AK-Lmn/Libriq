import { Storage } from '../../storage.js';
import { Utils } from '../../utils.js';
import { LibriqFirebase } from '../../firebase-client.js';
import { resolveAccountDisplayName } from '../../accountDisplayName.js';
import { initialAuthMode } from '../../shared/authMode.js';
import { MIN_PASSWORD_LENGTH, newPasswordProblem } from '../../shared/passwordPolicy.js';
import { showFieldErrors, clearFieldErrors } from '../../shared/fieldErrors.js';
import { STORAGE_KEYS } from '../../shared/storageKeys.js';
import { Navigation } from '../../navigation.js';
import { mountShelf, shelfNow } from './sessionShelf.js';
import { authCopy, renderSession } from './sessionView.js';

export function renderSessionChoicePage() {
  const main = document.getElementById('mainContent');
  if (!main) {
    console.error('[LibriQ] Missing #mainContent while rendering session choice page.');
    return;
  }
  window.LibriqSessionFallback?.close?.();
  main.hidden = false;
  const firebase = LibriqFirebase.getState();
  if (!Navigation.shouldRenderSessionScreen?.(firebase)) {
    if (localStorage.getItem(STORAGE_KEYS.DEBUG_SYNC) === '1') {
      console.debug('[LibriQ][SyncDebug][Nav] session screen blocked', {
        reason: Navigation.isConfirmedSignedOut?.(firebase) ? 'not on session screen' : Navigation.getSessionScreenSuppressionReason?.(firebase),
        hasUser: Boolean(firebase.user),
        restoringSession: Boolean(firebase.restoringSession),
        signedOutConfirmed: Boolean(firebase.signedOutConfirmed),
        ready: Boolean(firebase.ready),
        currentPage: Navigation.currentPage,
      });
    }
    if (firebase.user || firebase.restoringSession) {
      Navigation.goTo('dashboard');
      return;
    }
    if (Navigation.currentPage !== 'session') {
      Navigation.goTo('dashboard');
      return;
    }
  }
  const sessionContext = LibriqFirebase.getSessionContext();
  const hasUser = Boolean(firebase.user);
  const accountName = getDisplayNameForAccount(firebase.user);
  const loading = !firebase.ready || firebase.restoringSession;
  const inAppBrowser = Boolean(sessionContext.isInAppBrowser);
  const authUnavailable = !firebase.available || (typeof navigator !== 'undefined' && navigator.onLine === false);
  const offlineCheckDelayMs = 900;
  const offlineStabilityMs = 1400;

  if (!window.LibriqSessionFallback) {
    window.LibriqSessionFallback = {
      timer: null,
      lastRequestedAt: 0,
      dismissAt: 0,
      modalVisible: false,
    };
  }
  const fallbackState = window.LibriqSessionFallback;

  // A redraw (an account check finishing, say) keeps what you had typed and where you were.
  const formBefore = document.getElementById('emailAuthForm');
  const kept = formBefore && { mode: formBefore.dataset.authMode, email: document.getElementById('sessionEmailInput')?.value || '' };
  const arriving = !main.querySelector('.session-room');
  const { ring, front, picked } = shelfNow();

  main.innerHTML = renderSession({
    form: !loading && !hasUser && Boolean(firebase.initialized && firebase.available),
    accountName: !loading && hasUser ? accountName : '',
    unavailable: !loading && !firebase.available,
    inAppBrowser,
    ring,
    front,
    picked,
    utils: Utils,
  });

  const fallbackModal = document.getElementById('sessionFallbackModal');
  const sessionRoom = main.querySelector('.session-room');
  const continueOffline = () => {
    hideFallback();
    Navigation.setSessionPreference('offline');
    window.LibriqSyncBeta?.pauseForOffline?.();
    Navigation.goTo('dashboard');
  };
  const hideFallback = () => {
    const modal = fallbackModal;
    if (!modal) return;
    Utils.hide(modal);
    sessionRoom?.removeAttribute('inert');
    fallbackState.modalVisible = false;
    fallbackState.dismissAt = Date.now();
  };
  const showFallback = (reason = 'network') => {
    const modal = fallbackModal;
    if (!modal?.isConnected) return;
    const serviceUnavailable = reason === 'service' || !firebase.available;
    document.getElementById('sessionFallbackTitle').textContent = serviceUnavailable ? 'Sign in isn’t working right now' : 'No connection';
    document.getElementById('sessionFallbackCopy').textContent = serviceUnavailable
      ? 'LibriQ can’t reach the account service. Try again in a moment. If you’ve used LibriQ on this device, your books here still open, and sync later.'
      : 'LibriQ needs the internet to sign you in. If you’ve used it on this device, your books here still open, and sync when you’re back online.';
    Utils.show(modal);
    sessionRoom?.setAttribute('inert', '');
    fallbackState.modalVisible = true;
    fallbackState.dismissAt = 0;
  };
  const clearFallbackTimer = () => {
    if (fallbackState.timer) {
      window.clearTimeout(fallbackState.timer);
      fallbackState.timer = null;
    }
  };
  const shouldShowBlockingOffline = () => {
    if (Navigation.currentPage !== 'session') return false;
    if (typeof navigator === 'undefined') return false;
    if (navigator.onLine !== false) return false;
    if (document.visibilityState && document.visibilityState !== 'visible') return false;
    if (Navigation.getSessionPreference?.() === 'offline') return false;
    if (Navigation.getCurrentSessionMode?.() === 'offline') return false;
    return true;
  };
  const scheduleFallback = (reason = 'network') => {
    fallbackState.lastRequestedAt = Date.now();
    clearFallbackTimer();
    if (!shouldShowBlockingOffline()) {
      hideFallback();
      return;
    }
    fallbackState.timer = window.setTimeout(() => {
      fallbackState.timer = null;
      if (!shouldShowBlockingOffline()) {
        hideFallback();
        return;
      }
      if (Date.now() - fallbackState.lastRequestedAt < offlineStabilityMs) return;
      showFallback();
    }, offlineCheckDelayMs);
  };
  const reconcileFallback = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
      clearFallbackTimer();
      hideFallback();
      // Coming back from a password app must not wipe the form.
      if (!document.getElementById('emailAuthForm')) renderSessionChoicePage();
      return;
    }
    scheduleFallback('recheck');
  };
  const showAuthError = (message) => {
    const errorEl = document.getElementById('sessionAuthError');
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.hidden = false;
  };
  // Point the flagged fields at the form-level error so it is read with them.
  const AUTH_FIELDS = ['sessionEmailInput', 'sessionPasswordInput', 'sessionResetEmailInput'];
  const flagAuthFields = (err, { reset = false } = {}) => {
    const code = String(err?.code || '').toLowerCase();
    const email = document.getElementById(reset ? 'sessionResetEmailInput' : 'sessionEmailInput');
    const password = reset ? null : document.getElementById('sessionPasswordInput');
    const fields = [];
    if (/invalid-email|missing-email|email-already-in-use/.test(code)) fields.push(email);
    else if (/weak-password|missing-password/.test(code)) fields.push(password);
    else if (/wrong-password|invalid-credential|user-not-found|invalid-login/.test(code)) fields.push(email, password);
    showFieldErrors(fields.filter(Boolean).map(input => [input, { describedById: 'sessionAuthError' }]));
  };
  const clearAuthError = () => {
    clearFieldErrors(AUTH_FIELDS.map(id => document.getElementById(id)).filter(Boolean));
    const errorEl = document.getElementById('sessionAuthError');
    if (!errorEl) return;
    errorEl.textContent = '';
    errorEl.hidden = true;
    const statusEl = document.getElementById('sessionAuthStatus');
    if (statusEl) { statusEl.textContent = ''; statusEl.hidden = true; }
  };
  const retryAuth = () => {
    const currentFb = LibriqFirebase.getState();
    if (!currentFb?.available && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      scheduleFallback('retry');
      return;
    }
    renderSessionChoicePage();
  };
  const getCurrentEmail = () => String(document.getElementById('sessionEmailInput')?.value || document.getElementById('sessionResetEmailInput')?.value || '').trim();
  const showResetMode = () => {
    const resetEmail = document.getElementById('sessionResetEmailInput');
    const currentEmail = getCurrentEmail();
    clearAuthError();
    if (resetEmail && currentEmail) resetEmail.value = currentEmail;
    Navigation.setEmailAuthMode?.('reset');
    resetEmail?.focus();
  };
  const showSigninMode = () => {
    Navigation.setEmailAuthMode?.('signin');
    clearAuthError();
    document.getElementById('sessionEmailInput')?.focus();
  };

  if (!firebase.initialized) {
    hideFallback();
  } else if (authUnavailable && !loading) {
    if (!firebase.available) showFallback('service');
    else scheduleFallback('initial');
  } else {
    hideFallback();
  }

  document.getElementById('googleContinueBtn')?.addEventListener('click', () => {
    Navigation.setSessionPreference('google');
    window.LibriqSyncBeta?.maybeAutoEnable?.('account-continue');
    Navigation.goTo('dashboard');
  });

  document.getElementById('googleSignInBtn')?.addEventListener('click', async () => {
    try {
      await LibriqFirebase.signInWithGoogle();
      Navigation.setSessionPreference('google');
      window.LibriqSyncBeta?.maybeAutoEnable?.('google-sign-in');
      Utils.toast('Sync is on. Your books will update across signed-in devices.', 'success');
      Navigation.goTo('dashboard');
    } catch (err) {
      console.warn('[Libriq] Google sign-in failed:', {
        code: err?.code || '',
        message: err?.message || '',
        details: err?.details || null,
      });
      const message = getFriendlyAuthError(err, 'google');
      if (isAuthNetworkError(err)) {
        showFallback();
      } else {
        Utils.toast(message, getAuthToastType(err));
      }
    }
  });

  document.getElementById('sessionModeSwitch')?.addEventListener('click', event => {
    clearAuthError();
    Navigation.setEmailAuthMode?.(event.currentTarget.dataset.authMode);
  });

  document.getElementById('forgotPasswordLink')?.addEventListener('click', () => {
    const email = String(document.getElementById('sessionEmailInput')?.value || '').trim();
    if (email && document.getElementById('sessionResetEmailInput')) {
      document.getElementById('sessionResetEmailInput').value = email;
    }
    showResetMode();
  });

  document.getElementById('sessionResetBackBtn')?.addEventListener('click', () => {
    showSigninMode();
  });

  document.getElementById('sessionResetSubmit')?.addEventListener('click', async () => {
    const email = String(document.getElementById('sessionResetEmailInput')?.value || '').trim();
    const submit = document.getElementById('sessionResetSubmit');
    const label = submit?.querySelector('span');
    clearAuthError();
    submit?.setAttribute('disabled', '');
    submit?.setAttribute('aria-busy', 'true');
    if (label) label.textContent = 'Sending reset link…';
    try {
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw Object.assign(new Error('Enter a valid email address.'), { code: 'auth/invalid-email' });
      }
      await LibriqFirebase.sendPasswordResetToEmail(email);
      Utils.toast('Password reset email sent if an account exists for that address.', 'success');
      showSigninMode();
      const statusEl = document.getElementById('sessionAuthStatus');
      if (statusEl) {
        statusEl.textContent = 'Password reset email sent if an account exists for that address. Check your inbox before signing in.';
        statusEl.hidden = false;
      }
    } catch (err) {
      const code = String(err?.code || '').toLowerCase();
      const message = code.includes('invalid-email')
        ? 'Enter a valid email address.'
        : code.includes('too-many-requests')
          ? 'Please wait before trying again.'
          : code.includes('network-request-failed')
            ? 'Check your connection and try again.'
            : 'Something went wrong. Please try again.';
      showAuthError(message);
      flagAuthFields(err, { reset: true });
    } finally {
      submit?.removeAttribute('disabled');
      submit?.removeAttribute('aria-busy');
      if (label) label.textContent = 'Email me a link';
    }
  });

  document.getElementById('emailAuthForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearAuthError();
    const form = event.currentTarget;
    const authTrigger = document.activeElement;
    const mode = form?.getAttribute('data-auth-mode') === 'signup' ? 'signup' : 'signin';
    const email = document.getElementById('sessionEmailInput')?.value || '';
    const password = document.getElementById('sessionPasswordInput')?.value || '';
    const submit = document.getElementById('emailAuthSubmit');
    const label = submit?.querySelector('span');
    submit?.setAttribute('disabled', '');
    form?.setAttribute('aria-busy', 'true');
    if (label) label.textContent = mode === 'signup' ? 'Creating your account…' : 'Signing you in…';
    try {
      if (mode === 'signup') {
        const problem = newPasswordProblem(password);
        if (problem) throw Object.assign(new Error(problem), { code: 'auth/weak-password' });
        await LibriqFirebase.createAccountWithEmail(email, password);
      } else {
        await LibriqFirebase.signInWithEmail(email, password);
      }
      Navigation.setSessionPreference('account');
      window.LibriqSyncBeta?.maybeAutoEnable?.(mode === 'signup' ? 'email-sign-up' : 'email-sign-in');
      Utils.toast('Sync is on. Your books will update across signed-in devices.', 'success');
      Navigation.goTo('dashboard');
    } catch (err) {
      console.warn('[Libriq] Email auth failed:', { code: err?.code || '', message: err?.message || '' });
      const message = getFriendlyAuthError(err, mode);
      if (isAuthNetworkError(err)) {
        submit?.removeAttribute('disabled');
        authTrigger?.focus?.({ preventScroll: true });
        showFallback();
      }
      showAuthError(message);
      if (!isAuthNetworkError(err)) flagAuthFields(err);
    } finally {
      submit?.removeAttribute('disabled');
      form?.removeAttribute('aria-busy');
      if (label) label.textContent = authCopy(mode).submit;
    }
  });

  document.getElementById('authRetryBtn')?.addEventListener('click', retryAuth);
  document.getElementById('sessionServiceRetryBtn')?.addEventListener('click', retryAuth);
  document.getElementById('fallbackOfflineBtn')?.addEventListener('click', continueOffline);
  document.getElementById('sessionFallbackClose')?.addEventListener('click', hideFallback);
  document.getElementById('sessionFallbackModal')?.addEventListener('dialog:close', () => {
    sessionRoom?.removeAttribute('inert');
    fallbackState.modalVisible = false;
    fallbackState.dismissAt = Date.now();
  });

  document.getElementById('switchAccountBtn')?.addEventListener('click', async () => {
    try {
      await LibriqFirebase.signOut();
      Navigation.setSessionPreference('prompt');
      Navigation.clearAccountResume?.();
    } catch (err) {
      const code = String(err?.code || err?.message || '');
      const cancelled = code.includes('popup-closed-by-user') || code.includes('popup-blocked');
      Utils.toast(cancelled ? 'Sign-out was cancelled.' : 'Could not switch accounts right now.', 'error');
    }
  });

  if (document.getElementById('emailAuthForm')) {
    Navigation.setEmailAuthMode?.(initialAuthMode({ inAppBrowser, storage: localStorage }));
    if (kept) {
      Navigation.setEmailAuthMode?.(kept.mode);
      document.getElementById('sessionEmailInput').value = kept.email;
    }
  }

  mountShelf(main.querySelector('.session-page'), { arriving });

  fallbackState.reconcile = reconcileFallback;
  fallbackState.schedule = scheduleFallback;
  fallbackState.close = () => { clearFallbackTimer(); hideFallback(); };
  if (!fallbackState.listenersAttached) {
    window.addEventListener('online', () => fallbackState.reconcile());
    window.addEventListener('offline', () => fallbackState.schedule('offline-event'));
    document.addEventListener('visibilitychange', () => fallbackState.reconcile());
    window.addEventListener('libriq:page-changed', event => {
      if (event.detail?.page !== 'session') fallbackState.close();
    });
    fallbackState.listenersAttached = true;
  }
}

function isAuthNetworkError(err) {
  const code = String(err?.code || err?.message || '').toLowerCase();
  return code.includes('network-request-failed') || code.includes('unavailable') || code.includes('failed to fetch') || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

function getAuthToastType(err) {
  const code = String(err?.code || err?.message || '').toLowerCase();
  if (code.includes('popup-closed-by-user')) return 'info';
  if (code.includes('popup-blocked') || code.includes('disallowed')) return 'warning';
  return 'error';
}

function getFriendlyAuthError(err, mode = 'signin') {
  const code = String(err?.code || err?.message || '').toLowerCase();
  if (code.includes('invalid-email')) return 'Enter a valid email address.';
  if (code.includes('wrong-password') || code.includes('invalid-credential') || code.includes('user-not-found')) return 'The email or password does not look right.';
  if (code.includes('weak-password')) return `Choose a stronger password with at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (code.includes('email-already-in-use') || code.includes('account-exists-with-different-credential')) return 'An account already exists for that email. Try signing in instead.';
  if (code.includes('missing-password')) return 'Enter your password to continue.';
  if (code.includes('network-request-failed') || code.includes('unavailable') || code.includes('failed to fetch')) return 'LibriQ cannot reach account services right now.';
  if (code.includes('unauthorized-domain')) return 'This domain is not authorized for account sign-in yet.';
  if (code.includes('invalid-api-key')) return 'Account sign-in is not configured correctly for this build.';
  if (code.includes('configuration-not-found')) return 'Account setup is incomplete for this build.';
  if (code.includes('popup-blocked')) return 'Your browser blocked the sign-in popup.';
  if (code.includes('popup-closed-by-user')) return 'Sign-in was cancelled.';
  if (code.includes('disallowed-useragent')) return 'Google sign-in may not work inside this app browser. Open LibriQ in Chrome or Safari.';
  if (mode === 'signup') return 'Could not create the account right now.';
  return 'Could not sign in right now.';
}

export function getDisplayNameForAccount(user) {
  return resolveAccountDisplayName(Storage.getProfile(), user);
}

export function _friendlyAuthMessage(err) {
  const code = String(err?.code || '').trim();
  const map = {
    'auth/too-many-requests': 'Please wait before trying again.',
    'auth/requires-recent-login': 'For security, please sign in again and retry.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/user-disabled': 'This account is disabled.',
    'auth/network-request-failed': 'Check your connection and try again.',
  };
  try { console.warn('[LibriQ] Auth action failed:', code || 'unknown'); } catch {}
  return map[code] || 'Something went wrong. Please try again.';
}
