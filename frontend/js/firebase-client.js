import { isReturningReader } from './shared/authMode.js';
import { hasSavedSignIn, mayRetrySignIn, signInFound } from './shared/savedSignIn.js';
import { runWhenIdleAfterLoad } from './shared/afterLoad.js';
import { Storage } from './storage.js';
import { deleteAccountOnServer } from './services/serverAccountDelete.js';
import { STORAGE_KEYS } from './shared/storageKeys.js';

let initializeApp;
let getApp;
let getApps;
let createUserWithEmailAndPassword;
let getAuth;
let GoogleAuthProvider;
let onAuthStateChanged;
let reload;
let signInWithEmailAndPassword;
let signInWithPopup;
let deleteUser;
let EmailAuthProvider;
let reauthenticateWithCredential;
let reauthenticateWithPopup;
let signOut;
let sendEmailVerification;
let sendPasswordResetEmail;
let verifyBeforeUpdateEmail;
let getFirestore;
let doc;
let collection;
let query;
let orderBy;
let limit;
let onSnapshot;
let setDoc;
let getDoc;
let deleteDoc;
let getDocs;
let runTransaction;
let firebaseSdkPromise = null;
let firebaseSdkReady = false;

const state = {
  available: false,
  initialized: false,
  ready: false,
  user: null,
  error: null,
  restoringSession: false,
  signedOutConfirmed: false,
};

const listeners = new Set();
let config = {};
let hasConfig = false;
let runtimePrepared = false;

let app = null;
let auth = null;
let firestore = null;
let authListener = null;
let testUser = null;
let testFirestore = null;
let initRetryTimer = null;
let initRetryStartedAt = 0;
let manualSignOutPending = false;
let TEST_MODE = false;
const INIT_RETRY_TIMEOUT_MS = 3500;
const INIT_RETRY_INTERVAL_MS = 75;
const AUTH_READY_TIMEOUT_MS = 1500;
const PENDING_KINDS = ['activity', 'profile', 'goals', 'streak'];
const AUTH_SIGN_OUT_GRACE_MS = 2500;
let activityOnlineListenerAttached = false;
let authNullTimer = null;
// True while a first-time visitor already has the sign-in page and the SDK is still on its way.
let signedOutEarly = false;
let profileSyncHydrating = false;
let goalsSyncHydrating = false;
let streakSyncHydrating = false;

// A hung SDK request (captive portal, flaky mobile data) used to leave the
// app waiting on the boot screen forever. After this long, the load counts
// as failed: init() shows the "sign-in unavailable" fallback, and the next
// attempt starts a fresh load.
export const SDK_LOAD_TIMEOUT_MS = 20_000;

export function withSdkTimeout(promise, ms = SDK_LOAD_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Firebase SDK did not load within ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function loadFirebaseSdk() {
  if (firebaseSdkReady) return;
  if (!firebaseSdkPromise) {
    firebaseSdkPromise = withSdkTimeout(Promise.all([
      import('../vendor/firebase-app.js'),
      import('../vendor/firebase-auth.js'),
      import('../vendor/firebase-firestore.js'),
    ])).then(([appSdk, authSdk, firestoreSdk]) => {
      ({ initializeApp, getApp, getApps } = appSdk);
      ({
        createUserWithEmailAndPassword,
        getAuth,
        GoogleAuthProvider,
        onAuthStateChanged,
        reload,
        signInWithEmailAndPassword,
        signInWithPopup,
        deleteUser,
        EmailAuthProvider,
        reauthenticateWithCredential,
        reauthenticateWithPopup,
        signOut,
        sendEmailVerification,
        sendPasswordResetEmail,
        verifyBeforeUpdateEmail,
      } = authSdk);
      ({ getFirestore, doc, collection, query, orderBy, limit, onSnapshot, setDoc, getDoc, deleteDoc, getDocs, runTransaction } = firestoreSdk);
      firebaseSdkReady = true;
    });
  }
  return firebaseSdkPromise.catch((err) => {
    firebaseSdkPromise = null;
    throw err;
  });
}

// Optional Firebase App Check. Only runs when a reCAPTCHA Enterprise site key is
// configured; any failure is logged and never blocks sign-in.
// It starts after the page loads: reCAPTCHA is ~360 KB that the first screen
// doesn't need. That is only safe while App Check is not enforced for Auth and
// Firestore (Nov 2026: Firestore "Unenforced", Auth "Monitoring"). If
// enforcement is turned on, initialise it immediately again.
function initAppCheck(firebaseApp, siteKey) {
  const key = String(siteKey || '').trim();
  if (!key || TEST_MODE) return;
  runWhenIdleAfterLoad(() => {
    import('../vendor/firebase-app-check.js')
      .then(({ initializeAppCheck, ReCaptchaEnterpriseProvider }) => {
        initializeAppCheck(firebaseApp, {
          provider: new ReCaptchaEnterpriseProvider(key),
          isTokenAutoRefreshEnabled: true,
        });
      })
      .catch((err) => {
        console.warn('[Libriq] App Check unavailable:', err);
      });
  });
}

function prepareRuntime() {
  if (runtimePrepared) return;
  const runtimeLocation = globalThis.location || { hostname: '', search: '' };
  config = window.LibriqConfig?.firebase || {};
  hasConfig = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId']
    .every(key => String(config[key] || '').trim());
  TEST_MODE = Boolean(
    (runtimeLocation.hostname === 'localhost' || runtimeLocation.hostname === '127.0.0.1') &&
    (new URLSearchParams(runtimeLocation.search).get(STORAGE_KEYS.E2E_TEST_MODE) === '1' || globalThis.localStorage?.getItem(STORAGE_KEYS.E2E_TEST_MODE) === '1')
  );
  dropUnownedPending();
  runtimePrepared = true;
}

function getTestApiBase() {
  return `${location.origin}/__libriq_test_api`;
}

async function testFetch(path, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${getTestApiBase()}${path}`, {
      signal: controller.signal,
      headers: { 'content-type': 'application/json', ...(init.headers || {}) },
      ...init,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(text || `Test API request failed: ${res.status}`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function detectInAppBrowser(ua = navigator.userAgent || '', platform = navigator.platform || '') {
  const value = `${ua} ${platform}`.toLowerCase();
  const has = (needle) => value.includes(needle);

  const isWebView = (
    has('wv') ||
    has('; wv') ||
    has('webview') ||
    has('instagram') ||
    has('fbav') ||
    has('fban') ||
    has('fbios') ||
    has('messenger') ||
    has('line/') ||
    has('tiktok') ||
    has('trill') ||
    has('bytedance') ||
    has('micromessenger') ||
    (has('android') && has('version/') && !has('chrome/')) ||
    (has('android') && has('safari') && !has('chrome/') && !has('crios')) ||
    (has('iphone') && has('applewebkit') && !has('safari')) ||
    (has('ipad') && has('applewebkit') && !has('safari'))
  );

  const hints = [];
  if (has('tiktok') || has('trill') || has('bytedance')) hints.push('tiktok');
  if (has('instagram')) hints.push('instagram');
  if (has('fbav') || has('fban') || has('fbios')) hints.push('facebook');
  if (has('messenger')) hints.push('messenger');
  if (has('line/')) hints.push('line');
  if (has('micromessenger')) hints.push('wechat');
  if (isWebView && !hints.length) hints.push('webview');

  return {
    isInAppBrowser: isWebView,
    hints,
    userAgent: ua,
  };
}

function emit() {
  listeners.forEach(fn => {
    try {
      fn({ ...state });
    } catch (err) {
      console.warn('[Libriq] Firebase listener error:', err);
    }
  });
  window.dispatchEvent(new CustomEvent('libriq:auth-changed', { detail: { ...state } }));
}

function setState(next) {
  Object.assign(state, next);
  emit();
}

function getVisibleUser() {
  if (TEST_MODE) return testUser;
  return auth?.currentUser || state.user || null;
}

function defer() {
  prepareRuntime();
  if (TEST_MODE) return init();
  setState({
    available: hasConfig,
    initialized: false,
    ready: true,
    user: null,
    restoringSession: false,
    signedOutConfirmed: true,
  });
  return state;
}

async function ensureInitialized() {
  prepareRuntime();
  if (TEST_MODE) {
    init();
    return;
  }
  if (!hasConfig) throw new Error('Firebase is unavailable.');
  await loadFirebaseSdk();
  init();
}

function isFirstVisit() {
  try {
    return !isReturningReader(localStorage) && !localStorage.getItem(STORAGE_KEYS.SESSION_PREF);
  } catch {
    return false; // storage blocked: let Firebase say
  }
}

function init() {
  prepareRuntime();
  if ((state.initialized && !signedOutEarly) || authListener || app || initRetryTimer) return state;

  if (TEST_MODE) {
    app = { name: 'libriq-test-app' };
    testFirestore = createTestFirestore();
    firestore = testFirestore;
    const storedUid = localStorage.getItem('libriq_e2e_test_uid') || '';
    if (storedUid) {
      testUser = {
        uid: storedUid,
        displayName: localStorage.getItem('libriq_e2e_test_display_name') || storedUid,
        email: localStorage.getItem('libriq_e2e_test_email') || `${storedUid}@example.com`,
        photoURL: '',
        providerData: [{ providerId: 'password' }],
        emailVerified: false,
      };
      Storage.setActiveAccountUid?.(testUser.uid);
    } else {
      Storage.clearActiveAccountScope?.();
    }
    state.available = true;
    state.initialized = true;
    state.ready = true;
    state.error = null;
    state.user = testUser;
    state.restoringSession = false;
    state.signedOutConfirmed = !testUser;
    attachTestModeSyncListeners();
    installTestHooks();
    emit();
    return state;
  }

  if (!hasConfig) {
    if ((globalThis.location?.hostname === 'localhost' || globalThis.location?.hostname === '127.0.0.1') && !initRetryTimer) {
      initRetryStartedAt = initRetryStartedAt || Date.now();
      initRetryTimer = window.setInterval(() => {
        runtimePrepared = false;
        prepareRuntime();
        if (hasConfig) {
          window.clearInterval(initRetryTimer);
          initRetryTimer = null;
          initRetryStartedAt = 0;
          init();
          return;
        }
        if (Date.now() - initRetryStartedAt > INIT_RETRY_TIMEOUT_MS) {
          window.clearInterval(initRetryTimer);
          initRetryTimer = null;
          initRetryStartedAt = 0;
          setState({ available: false, initialized: true, ready: true, user: null });
        }
      }, INIT_RETRY_INTERVAL_MS);
      return state;
    }

    setState({ available: false, initialized: true, ready: true, user: null });
    return state;
  }

  if (initRetryTimer) {
    window.clearInterval(initRetryTimer);
    initRetryTimer = null;
    initRetryStartedAt = 0;
  }

  if (!firebaseSdkReady) {
    if (signedOutEarly) return state;
    // Nobody has signed in on this device, so there is no session to restore and no
    // reason to keep a first-time visitor waiting for the SDK.
    signedOutEarly = isFirstVisit();
    if (signedOutEarly) {
      setState({ available: true, initialized: true, ready: true, user: null, restoringSession: false, signedOutConfirmed: true });
    } else {
      state.available = true;
      state.ready = false;
      state.restoringSession = true;
    }
    loadFirebaseSdk()
      .then(() => init())
      .catch((err) => {
        signedOutEarly = false;
        console.warn('[Libriq] Firebase SDK load failed:', err);
        setState({ available: false, initialized: true, ready: true, user: null, restoringSession: false, signedOutConfirmed: true, error: err });
      });
    return state;
  }

  try {
    const { appCheckSiteKey, ...firebaseOptions } = config;
    const isNewApp = !getApps().length;
    app = isNewApp ? initializeApp(firebaseOptions) : getApp();
    if (isNewApp) initAppCheck(app, appCheckSiteKey);
    auth = getAuth(app);
    try {
      firestore = getFirestore(app);
    } catch (firestoreErr) {
      firestore = null;
      console.warn('[Libriq] Firestore unavailable:', firestoreErr);
    }
    state.available = true;
    state.initialized = true;
    if (!signedOutEarly) state.ready = false;
    state.error = null;

  if (!authListener) {
    authListener = onAuthStateChanged(auth, async (user) => {
      const alreadyShown = signedOutEarly && !user;
      signedOutEarly = false;
      // The sign-in page is up and right. Announcing it again would redraw it under someone typing.
      if (alreadyShown) return;
      const nextUser = user?.uid ? {
        uid: user.uid,
        displayName: user.displayName || '',
        email: user.email || '',
        photoURL: user.photoURL || '',
        emailVerified: Boolean(user.emailVerified),
        metadata: user.metadata ? {
          creationTime: user.metadata.creationTime || null,
          lastSignInTime: user.metadata.lastSignInTime || null,
        } : null,
        providerData: Array.isArray(user.providerData) ? user.providerData.map(provider => ({
          providerId: provider?.providerId || '',
          email: provider?.email || '',
          displayName: provider?.displayName || '',
          photoURL: provider?.photoURL || '',
        })) : [],
      } : null;

      if (user?.uid) {
        manualSignOutPending = false;
        signInFound(sessionStorage);
        Storage.setActiveAccountUid?.(user.uid);
        if (authNullTimer) {
          window.clearTimeout(authNullTimer);
          authNullTimer = null;
        }
        setState({
          ready: true,
          restoringSession: false,
          signedOutConfirmed: false,
          user: nextUser,
        });
        syncActivityFromCloud(user.uid);
        syncProfileFromCloud(user.uid);
        syncGoalsFromCloud(user.uid);
        syncStreakFromCloud(user.uid);
        return;
      }

      const hasVisibleUser = Boolean(state.user?.uid);
      if (manualSignOutPending) {
        manualSignOutPending = false;
        state.restoringSession = false;
        state.signedOutConfirmed = true;
        if (authNullTimer) {
          window.clearTimeout(authNullTimer);
          authNullTimer = null;
        }
        Storage.clearActiveAccountScope?.();
        setState({ ready: true, available: true, user: null, restoringSession: false, signedOutConfirmed: true });
        return;
      }

      if (hasVisibleUser) {
        state.restoringSession = true;
        state.signedOutConfirmed = false;
        if (authNullTimer) window.clearTimeout(authNullTimer);
        authNullTimer = window.setTimeout(() => {
          authNullTimer = null;
          if (auth?.currentUser?.uid) return;
          state.restoringSession = false;
          state.signedOutConfirmed = true;
          setState({ ready: true, available: true, user: null, restoringSession: false, signedOutConfirmed: true });
          Storage.clearActiveAccountScope?.();
        }, AUTH_SIGN_OUT_GRACE_MS);
        setState({
          ready: true,
          restoringSession: true,
          signedOutConfirmed: false,
          user: state.user,
        });
        return;
      }

      // Busy storage looks the same to Firebase as nobody being signed in.
      if (await hasSavedSignIn(firebaseOptions.apiKey, app.name) && !auth.currentUser && mayRetrySignIn(sessionStorage)) {
        location.reload();
        return;
      }
      if (auth.currentUser) return; // signed in meanwhile

      state.restoringSession = false;
      state.signedOutConfirmed = true;
      Storage.clearActiveAccountScope?.();
      setState({ ready: true, user: null, restoringSession: false, signedOutConfirmed: true });
    });
  }
    if (!activityOnlineListenerAttached) {
      activityOnlineListenerAttached = true;
      window.addEventListener?.('online', () => {
        const current = getCurrentUser();
        if (current?.uid) {
          syncActivityFromCloud(current.uid);
          syncProfileFromCloud(current.uid);
          syncGoalsFromCloud(current.uid);
          syncStreakFromCloud(current.uid);
        }
      });
    }
    if (!window.__libriqProfileSyncListenerAttached) {
      window.__libriqProfileSyncListenerAttached = true;
      window.addEventListener?.('libriq:profile:updated', (event) => {
        if (profileSyncHydrating) return;
        const current = getCurrentUser();
        if (!current?.uid) return;
        queueProfileSync(event?.detail || Storage.getProfile?.());
      });
    }
    if (!window.__libriqGoalsSyncListenerAttached) {
      window.__libriqGoalsSyncListenerAttached = true;
      window.addEventListener?.('libriq:goals:updated', (event) => {
        if (goalsSyncHydrating) return;
        const current = getCurrentUser();
        if (!current?.uid) return;
        queueGoalsSync(event?.detail || Storage.getGoals?.());
      });
    }
    if (!window.__libriqStreakSyncListenerAttached) {
      window.__libriqStreakSyncListenerAttached = true;
      window.addEventListener?.('libriq:streak:updated', (event) => {
        if (streakSyncHydrating) return;
        const current = getCurrentUser();
        if (!current?.uid) return;
        queueStreakSync(event?.detail || Storage.getStreak?.());
      });
    }
  } catch (err) {
    console.warn('[Libriq] Firebase init failed:', err);
    setState({ available: false, initialized: true, ready: true, user: null, error: err });
  }

  return state;
}

function attachTestModeSyncListeners() {
  if (!TEST_MODE || window.__libriqTestSupplementalSyncListenersAttached) return;
  window.__libriqTestSupplementalSyncListenersAttached = true;

  window.addEventListener?.('libriq:profile:updated', event => {
    if (profileSyncHydrating || !getCurrentUser()?.uid) return;
    queueProfileSync(event?.detail || Storage.getProfile?.());
  });
  window.addEventListener?.('libriq:goals:updated', event => {
    if (goalsSyncHydrating || !getCurrentUser()?.uid) return;
    queueGoalsSync(event?.detail || Storage.getGoals?.());
  });
  window.addEventListener?.('libriq:streak:updated', event => {
    if (streakSyncHydrating || !getCurrentUser()?.uid) return;
    queueStreakSync(event?.detail || Storage.getStreak?.());
  });
  window.addEventListener?.('online', () => {
    const current = getCurrentUser();
    if (!current?.uid) return;
    syncActivityFromCloud(current.uid);
    syncProfileFromCloud(current.uid);
    syncGoalsFromCloud(current.uid);
    syncStreakFromCloud(current.uid);
  });
}

async function signInWithGoogle() {
  await ensureInitialized();
  if (TEST_MODE) {
    testUser = {
      uid: localStorage.getItem('libriq_e2e_test_uid') || 'test-uid',
      displayName: localStorage.getItem('libriq_e2e_test_display_name') || 'E2E Reader',
      email: localStorage.getItem('libriq_e2e_test_email') || 'e2e@example.com',
      photoURL: '',
      providerData: [{ providerId: 'google.com' }],
      emailVerified: false,
    };
    Storage.setActiveAccountUid?.(testUser.uid);
      setState({ ready: true, user: testUser, available: true });
    return { user: testUser };
  }
  if (!state.available || !auth) {
    throw new Error('Firebase is unavailable.');
  }

  const sessionContext = detectInAppBrowser();
  if (sessionContext.isInAppBrowser) {
    const error = new Error('Google sign-in may not work inside this app browser.');
    error.code = 'auth/disallowed-useragent';
    error.details = sessionContext;
    throw error;
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}

async function signInWithEmail(email, password) {
  await ensureInitialized();
  if (TEST_MODE) {
    const normalizedEmail = String(email || '').trim();
    testUser = {
      uid: localStorage.getItem('libriq_e2e_test_uid') || `email-${normalizedEmail || 'reader'}`,
      displayName: normalizedEmail.split('@')[0] || 'Reader',
      email: normalizedEmail,
      photoURL: '',
      providerData: [{ providerId: 'password', email: normalizedEmail }],
      emailVerified: false,
    };
    Storage.setActiveAccountUid?.(testUser.uid);
    setState({ ready: true, user: testUser, available: true });
    return { user: testUser };
  }
  if (!state.available || !auth) {
    const error = new Error('Firebase is unavailable.');
    error.code = 'auth/network-request-failed';
    throw error;
  }
  return signInWithEmailAndPassword(auth, String(email || '').trim(), password);
}

async function createAccountWithEmail(email, password) {
  await ensureInitialized();
  if (TEST_MODE) return signInWithEmail(email, password);
  if (!state.available || !auth) {
    const error = new Error('Firebase is unavailable.');
    error.code = 'auth/network-request-failed';
    throw error;
  }
  return createUserWithEmailAndPassword(auth, String(email || '').trim(), password);
}

function getUserEmailAuthInfo(user = null) {
  const providers = Array.isArray(user?.providerData) ? user.providerData : [];
  const hasPasswordProvider = providers.some(provider => provider?.providerId === 'password');
  return {
    email: String(user?.email || '').trim(),
    emailVerified: Boolean(user?.emailVerified),
    hasPasswordProvider,
    providers: providers.map(provider => provider?.providerId).filter(Boolean),
    hasEmail: Boolean(String(user?.email || '').trim()),
  };
}

async function refreshCurrentUser() {
  if (TEST_MODE) return getCurrentUser();
  const current = auth?.currentUser || (await getCurrentAuthUser({ waitForReady: true }));
  if (!current) return null;
  await reload(current);
  setState({
    user: current ? {
      uid: current.uid,
      displayName: current.displayName || '',
      email: current.email || '',
      photoURL: current.photoURL || '',
    } : null,
  });
  return getCurrentUser();
}

async function sendVerificationEmailToCurrentUser() {
  if (TEST_MODE && testUser?.email) {
    testUser = { ...testUser, emailVerified: true };
    setState({ user: testUser });
    return true;
  }
  const current = auth?.currentUser || (await getCurrentAuthUser({ waitForReady: true }));
  if (!current?.email) {
    const error = new Error('No email address is available for this account.');
    error.code = 'auth/invalid-email';
    throw error;
  }
  await sendEmailVerification(current);
  return true;
}

async function sendPasswordResetToEmail(email) {
  const normalizedEmail = String(email || '').trim();
  if (!normalizedEmail) {
    const error = new Error('Enter a valid email address.');
    error.code = 'auth/invalid-email';
    throw error;
  }
  await ensureInitialized();
  if (TEST_MODE) return true;
  await sendPasswordResetEmail(auth, normalizedEmail);
  return true;
}

async function requestEmailChange(newEmail) {
  const normalizedEmail = String(newEmail || '').trim();
  if (!normalizedEmail) {
    const error = new Error('Enter a valid email address.');
    error.code = 'auth/invalid-email';
    throw error;
  }
  if (TEST_MODE && testUser) {
    testUser = { ...testUser, email: normalizedEmail };
    setState({ user: testUser });
    return true;
  }
  const current = auth?.currentUser || (await getCurrentAuthUser({ waitForReady: true }));
  if (!current) {
    const error = new Error('Firebase is unavailable.');
    error.code = 'auth/network-request-failed';
    throw error;
  }
  return verifyBeforeUpdateEmail(current, normalizedEmail);
}

async function signOutUser() {
  if (TEST_MODE) {
    testUser = null;
    localStorage.removeItem('libriq_e2e_test_uid');
    localStorage.removeItem('libriq_e2e_test_email');
    localStorage.removeItem('libriq_e2e_test_display_name');
    Storage.clearActiveAccountScope?.();
    setState({ user: null, ready: true, available: true, restoringSession: false, signedOutConfirmed: true });
    return;
  }
  if (!state.available || !auth) {
    throw new Error('Firebase is unavailable.');
  }
  manualSignOutPending = true;
  state.restoringSession = false;
  state.signedOutConfirmed = true;
  if (authNullTimer) {
    window.clearTimeout(authNullTimer);
    authNullTimer = null;
  }
  return signOut(auth);
}

function getFirestoreClient() {
  return firestore;
}

function getCurrentUser() {
  if (TEST_MODE) return testUser;
  const current = getVisibleUser();
  return current ? {
    uid: current.uid,
    displayName: current.displayName || '',
    email: current.email || '',
    photoURL: current.photoURL || '',
    emailVerified: Boolean(current.emailVerified),
    metadata: current.metadata ? {
      creationTime: current.metadata.creationTime || current.metadata.createdAt || null,
      lastSignInTime: current.metadata.lastSignInTime || current.metadata.lastLoginAt || null,
    } : null,
    providerData: Array.isArray(current.providerData) ? current.providerData.map(provider => ({
      providerId: provider?.providerId || '',
      email: provider?.email || '',
      displayName: provider?.displayName || '',
      photoURL: provider?.photoURL || '',
    })) : [],
  } : null;
}

function _waitForAuthReady(timeoutMs = AUTH_READY_TIMEOUT_MS) {
  if (TEST_MODE) return Promise.resolve(true);
  if (state.ready || !auth) return Promise.resolve(Boolean(state.ready));
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const poll = () => {
      if (state.ready || auth?.currentUser || Date.now() - startedAt >= timeoutMs) {
        resolve(Boolean(state.ready || auth?.currentUser));
        return;
      }
      window.setTimeout(poll, 50);
    };
    poll();
  });
}

async function getCurrentAuthUser(options = {}) {
  const waitForReady = options?.waitForReady !== false;
  if (waitForReady) {
    await _waitForAuthReady(options?.timeoutMs);
  }
  if (TEST_MODE) return testUser;
  return getVisibleUser();
}

async function getCurrentUserIdToken(forceRefresh = false) {
  if (TEST_MODE) return localStorage.getItem('libriq_e2e_test_id_token') || null;
  const current = await getCurrentAuthUser({ waitForReady: true });
  if (!current?.getIdToken) return null;
  try {
    return await current.getIdToken(forceRefresh);
  } catch (err) {
    console.warn('[Libriq] Firebase token retrieval failed:', err);
    return null;
  }
}

function getActivityCollectionPath(uid) {
  return uid ? `users/${uid}/activity` : null;
}

function getProfileDocPath(uid) {
  return uid ? `users/${uid}/profile/current` : null;
}

function getGoalsDocPath(uid) {
  return uid ? `users/${uid}/goals/current` : null;
}

function getStreakDocPath(uid) {
  return uid ? `users/${uid}/streak/current` : null;
}

function logActivityDebug(message, details = {}) {
  if (!TEST_MODE && !window.location?.hostname?.includes('localhost') && !window.location?.hostname?.includes('127.0.0.1')) return;
  try {
    console.debug(`[LibriQ] ${message}`, details);
  } catch {
    console.debug(`[LibriQ] ${message}`);
  }
}

// Changes that did not reach the cloud wait under the account they belong to, so the next
// reader on this device never sends them, and removing the account's data removes them too.
const pendingKey = (kind, uid) => `libriq:users:${uid}:pending_${kind}_sync`;
// Nobody signed in: nothing waits. What was added stays in the signed-out library.
const pendingOwner = user => user?.uid || Storage.getActiveAccountUid?.() || null;

function readPending(kind, uid) {
  if (!uid) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(pendingKey(kind, uid)) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    console.warn(`[LibriQ] Pending ${kind} read failed:`, err);
    return null;
  }
}

function writePending(kind, uid, value) {
  if (!uid) return;
  try {
    if (!value || typeof value !== 'object') localStorage.removeItem(pendingKey(kind, uid));
    else localStorage.setItem(pendingKey(kind, uid), JSON.stringify(value));
  } catch (err) {
    console.warn(`[LibriQ] Pending ${kind} write failed:`, err);
  }
}

// Older versions kept one list for the whole device, with no owner. Sending it could put one
// reader's changes in another's account, so it is dropped.
function dropUnownedPending() {
  try {
    PENDING_KINDS.forEach(kind => globalThis.localStorage?.removeItem?.(`libriq_pending_${kind}_sync`));
  } catch { /* storage blocked */ }
}

function getPendingActivityQueue(uid) {
  const queue = readPending('activity', uid);
  return Array.isArray(queue) ? queue.filter(Boolean) : [];
}

function setPendingActivityQueue(uid, events) {
  writePending('activity', uid, events.length ? events.slice(-100) : null);
}

function addPendingActivityEvent(uid, event) {
  const queue = getPendingActivityQueue(uid);
  if (!queue.some(item => item?.id === event.id)) setPendingActivityQueue(uid, [...queue, event]);
}

function hasActiveUser() {
  return TEST_MODE ? Boolean(testUser?.uid) : Boolean(getVisibleUser()?.uid);
}

function sanitizeActivityEvent(event) {
  if (!event || typeof event !== 'object') return null;
  const timestamp = event.createdAt || event.timestamp || new Date().toISOString();
  return {
    id: String(event.id || `act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`),
    type: String(event.type || 'unknown'),
    timestamp,
    createdAt: event.createdAt || timestamp,
    updatedAt: event.updatedAt || event.timestamp || timestamp,
    bookId: event.bookId || null,
    bookTitle: event.bookTitle || null,
    bookAuthor: event.bookAuthor || null,
    coverUrl: event.coverUrl || null,
    status: event.status || null,
    message: event.message || event.label || null,
    payload: event.payload && typeof event.payload === 'object' ? event.payload : {},
    sourceDeviceId: event.sourceDeviceId || event.deviceId || null,
    pending: Boolean(event.pending),
  };
}

function sanitizeProfile(profile) {
  if (!profile || typeof profile !== 'object') return null;
  const displayName = String(profile.displayName || profile.name || '').trim() || 'Reader';
  const bio = String(profile.bio || '').trim();
  const avatar = String(profile.avatar || profile.photoURL || '').trim();
  const createdAt = profile.createdAt || profile.joinDate || null;
  const updatedAt = profile.updatedAt || createdAt || null;
  return {
    displayName,
    name: displayName,
    bio: bio || null,
    avatar: avatar || null,
    createdAt,
    updatedAt,
  };
}

function sanitizeGoals(goals) {
  if (!goals || typeof goals !== 'object') return null;
  const year = Number(goals.year ?? goals.targetYear ?? new Date().getFullYear());
  const yearly = Number(goals.yearly ?? goals.target ?? goals.count ?? 12);
  const now = new Date().toISOString();
  return {
    year: Number.isFinite(year) ? year : new Date().getFullYear(),
    yearly: Number.isFinite(yearly) && yearly > 0 ? yearly : 12,
    target: Number.isFinite(yearly) && yearly > 0 ? yearly : 12,
    completed: Number.isFinite(Number(goals.completed)) ? Number(goals.completed) : null,
    createdAt: goals.createdAt || goals.joinDate || now,
    updatedAt: goals.updatedAt || goals.createdAt || goals.joinDate || now,
  };
}

function sanitizeStreak(streak) {
  if (!streak || typeof streak !== 'object') return null;
  const current = Number(streak.currentStreak ?? streak.current ?? 0);
  const longest = Number(streak.longestStreak ?? streak.longest ?? 0);
  const lastReadDate = streak.lastReadDate || streak.lastRead || null;
  const now = new Date().toISOString();
  return {
    currentStreak: Number.isFinite(current) ? current : 0,
    longestStreak: Number.isFinite(longest) ? longest : 0,
    lastReadDate,
    createdAt: streak.createdAt || now,
    updatedAt: streak.updatedAt || streak.createdAt || now,
  };
}

async function writeActivityEvent(uid, event) {
  const activityUid = uid || getCurrentUser()?.uid || null;
  const normalized = sanitizeActivityEvent(event);
  if (!normalized) return false;
  if (!activityUid) {
    logActivityDebug('Activity write skipped: no uid', { eventId: normalized.id, type: normalized.type });
    return false;
  }
  if (!firestore || !hasActiveUser()) {
    logActivityDebug('Activity write skipped: firestore unavailable or auth not ready', {
      uid: `${String(activityUid).slice(0, 6)}…`,
      eventId: normalized.id,
      type: normalized.type,
      path: getActivityCollectionPath(activityUid),
    });
    return false;
  }
  const path = getActivityCollectionPath(activityUid);
  logActivityDebug('Activity write start', { uid: `${String(activityUid).slice(0, 6)}…`, eventId: normalized.id, type: normalized.type, path });
  const ref = TEST_MODE ? testFirestore.doc('users', activityUid, 'activity', normalized.id) : doc(firestore, 'users', activityUid, 'activity', normalized.id);
  await (TEST_MODE ? testFirestore.setDoc(ref, { ...normalized, pending: false }) : setDoc(ref, { ...normalized, pending: false }, { merge: true }));
  logActivityDebug('Activity write success', { uid: `${String(activityUid).slice(0, 6)}…`, eventId: normalized.id, type: normalized.type, path });
  return true;
}

async function replaceActivityCollection(uid, events = []) {
  const activityUid = uid || getCurrentUser()?.uid || null;
  if (!activityUid) return false;
  if (!firestore || !hasActiveUser()) return false;
  const list = Array.isArray(events) ? events.map(sanitizeActivityEvent).filter(Boolean) : [];
  await Promise.all(list.map(event => {
    const ref = TEST_MODE ? testFirestore.doc('users', activityUid, 'activity', event.id) : doc(firestore, 'users', activityUid, 'activity', event.id);
    return TEST_MODE ? testFirestore.setDoc(ref, { ...event, pending: false }) : setDoc(ref, { ...event, pending: false }, { merge: true });
  }));
  return true;
}

async function readActivityCollection(uid) {
  const activityUid = uid || getCurrentUser()?.uid || null;
  if (!activityUid) return [];
  if (!firestore || !hasActiveUser()) return [];
  const path = getActivityCollectionPath(activityUid);
  logActivityDebug('Activity read start', { uid: `${String(activityUid).slice(0, 6)}…`, path });
  const ref = TEST_MODE ? testFirestore.collection('users', activityUid, 'activity') : collection(firestore, 'users', activityUid, 'activity');
  const q = TEST_MODE ? testFirestore.query(ref, testFirestore.orderBy('timestamp', 'desc')) : query(ref, orderBy('timestamp', 'desc'));
  const snap = TEST_MODE ? await testFirestore.getDocs(q) : await getDocs(q);
  const items = [];
  snap.forEach((docSnap) => {
    const data = docSnap.data();
    if (data) items.push({ id: docSnap.id, ...data });
  });
  logActivityDebug('Activity read success', { uid: `${String(activityUid).slice(0, 6)}…`, path, count: items.length });
  return items;
}

async function syncActivityFromCloud(uid = null) {
  const activityUid = uid || getCurrentUser()?.uid || null;
  if (!activityUid) return [];
  if (!firestore || !hasActiveUser()) return [];
  try {
    logActivityDebug('Activity sync start', { uid: `${String(activityUid).slice(0, 6)}…`, path: getActivityCollectionPath(activityUid) });
    const remote = await readActivityCollection(activityUid);
    const local = Array.isArray(Storage.getActivityLog?.()) ? Storage.getActivityLog() : [];
    const byId = new Map();
    [...remote, ...local].forEach((event) => {
      const normalized = sanitizeActivityEvent(event);
      if (!normalized) return;
      byId.set(normalized.id, normalized);
    });
    const merged = Array.from(byId.values()).sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
    Storage.replaceActivityLog?.(merged);
    const pendingQueue = getPendingActivityQueue(activityUid);
    if (pendingQueue.length && activityUid) {
      const remaining = [];
      for (const event of pendingQueue) {
        try {
          const ok = await writeActivityEvent(activityUid, event);
          if (!ok) remaining.push(event);
        } catch (err) {
          console.warn('[LibriQ] Activity pending write flush failed:', err);
          remaining.push(event);
        }
      }
      setPendingActivityQueue(activityUid, remaining);
    }
    window.dispatchEvent?.(new CustomEvent('libriq:activity:updated', { detail: { count: merged.length } }));
    logActivityDebug('Activity sync success', { uid: `${String(activityUid).slice(0, 6)}…`, count: merged.length });
    return merged;
  } catch (err) {
    console.warn('[LibriQ] Activity cloud load failed:', err);
    return Storage.getActivityLog?.() || [];
  }
}

async function writeProfileDoc(uid, profile) {
  const profileUid = uid || getCurrentUser()?.uid || null;
  const normalized = sanitizeProfile(profile);
  if (!profileUid || !normalized) {
    logActivityDebug('Profile write skipped: missing uid or payload', { uid: profileUid ? `${String(profileUid).slice(0, 6)}…` : null });
    return false;
  }
  if (!firestore || !hasActiveUser()) {
    logActivityDebug('Profile write skipped: firestore unavailable or auth not ready', {
      uid: `${String(profileUid).slice(0, 6)}…`,
      path: getProfileDocPath(profileUid),
    });
    return false;
  }
  const path = getProfileDocPath(profileUid);
  logActivityDebug('Profile write start', { uid: `${String(profileUid).slice(0, 6)}…`, path });
  const ref = TEST_MODE ? testFirestore.doc('users', profileUid, 'profile', 'current') : doc(firestore, 'users', profileUid, 'profile', 'current');
  await (TEST_MODE ? testFirestore.setDoc(ref, normalized) : setDoc(ref, normalized, { merge: true }));
  logActivityDebug('Profile write success', { uid: `${String(profileUid).slice(0, 6)}…`, path });
  return true;
}

async function readProfileDoc(uid = null) {
  const profileUid = uid || getCurrentUser()?.uid || null;
  if (!profileUid || !firestore || !hasActiveUser()) return null;
  const path = getProfileDocPath(profileUid);
  logActivityDebug('Profile read start', { uid: `${String(profileUid).slice(0, 6)}…`, path });
  const ref = TEST_MODE ? testFirestore.doc('users', profileUid, 'profile', 'current') : doc(firestore, 'users', profileUid, 'profile', 'current');
  const snap = TEST_MODE ? await testFirestore.getDoc(ref) : await getDoc(ref);
  const data = snap?.data ? snap.data() : null;
  if (!data || typeof data !== 'object') {
    logActivityDebug('Profile read empty', { uid: `${String(profileUid).slice(0, 6)}…`, path });
    return null;
  }
  logActivityDebug('Profile read success', { uid: `${String(profileUid).slice(0, 6)}…`, path });
  return sanitizeProfile(data);
}

async function syncProfileFromCloud(uid = null) {
  const profileUid = uid || getCurrentUser()?.uid || null;
  if (!profileUid) return null;
  if (!firestore || !hasActiveUser()) return null;
  try {
    logActivityDebug('Profile sync start', { uid: `${String(profileUid).slice(0, 6)}…`, path: getProfileDocPath(profileUid) });
    const remote = await readProfileDoc(profileUid);
    const local = sanitizeProfile(Storage.getProfile?.());
    if (!remote && local) {
      await writeProfileDoc(profileUid, local);
      writePending('profile', profileUid, null);
      logActivityDebug('Profile migration uploaded', { uid: `${String(profileUid).slice(0, 6)}…` });
      return local;
    }
    if (!remote) return local;
    const userCreationTime = getCurrentUser()?.metadata?.creationTime || getCurrentUser()?.metadata?.createdAt || null;
    const createdAt = remote.createdAt || remote.joinDate || local?.createdAt || local?.joinDate || userCreationTime || null;
    const merged = {
      ...Storage.getProfile?.(),
      displayName: remote.displayName || remote.name || local?.displayName || local?.name || 'Reader',
      name: remote.displayName || remote.name || local?.displayName || local?.name || 'Reader',
      bio: typeof remote.bio === 'string' ? remote.bio : local?.bio || null,
      avatar: remote.avatar || local?.avatar || null,
      createdAt,
      joinDate: remote.joinDate || remote.createdAt || local?.joinDate || local?.createdAt || createdAt,
      updatedAt: remote.updatedAt || local?.updatedAt || remote.createdAt || remote.joinDate || local?.createdAt || null,
    };
    if (!remote?.createdAt && createdAt) {
      await writeProfileDoc(profileUid, { ...merged, createdAt }).catch(e => console.warn('[LibriQ] Failed to backfill createdAt:', e));
    }
    profileSyncHydrating = true;
    try {
      Storage.saveProfile?.(merged);
    } finally {
      profileSyncHydrating = false;
    }
    const pending = readPending('profile', profileUid);
    if (pending) {
      const pendingTime = new Date(pending.updatedAt || pending.createdAt || 0).getTime();
      const remoteTime = new Date(merged.updatedAt || merged.createdAt || 0).getTime();
      if (pendingTime > remoteTime) {
        await writeProfileDoc(profileUid, pending);
        writePending('profile', profileUid, null);
      }
    }
    logActivityDebug('Profile sync success', { uid: `${String(profileUid).slice(0, 6)}…` });
    return merged;
  } catch (err) {
    console.warn('[LibriQ] Profile cloud sync failed:', err);
    return Storage.getProfile?.() || null;
  }
}

async function writeGoalsDoc(uid, goals) {
  const goalsUid = uid || getCurrentUser()?.uid || null;
  const normalized = sanitizeGoals(goals);
  if (!goalsUid || !normalized) return false;
  if (!firestore || !hasActiveUser()) {
    logActivityDebug('Goals write skipped: firestore unavailable or auth not ready', { uid: `${String(goalsUid).slice(0, 6)}…`, path: getGoalsDocPath(goalsUid) });
    return false;
  }
  const path = getGoalsDocPath(goalsUid);
  logActivityDebug('Goals write start', { uid: `${String(goalsUid).slice(0, 6)}…`, path });
  const ref = TEST_MODE ? testFirestore.doc('users', goalsUid, 'goals', 'current') : doc(firestore, 'users', goalsUid, 'goals', 'current');
  await (TEST_MODE ? testFirestore.setDoc(ref, normalized) : setDoc(ref, normalized, { merge: true }));
  logActivityDebug('Goals write success', { uid: `${String(goalsUid).slice(0, 6)}…`, path });
  return true;
}

// Email preferences: users/{uid}/prefs/email, { weeklyDigest, updatedAt }.
// Off until the reader turns it on; the weekly digest route only mails readers
// whose document says true.
function emailPrefsRef(uid) {
  return TEST_MODE ? testFirestore.doc('users', uid, 'prefs', 'email') : doc(firestore, 'users', uid, 'prefs', 'email');
}

async function readEmailPrefs(uid = null) {
  const prefsUid = uid || getCurrentUser()?.uid || null;
  if (!prefsUid || !firestore || !hasActiveUser()) return null;
  const ref = emailPrefsRef(prefsUid);
  const snap = TEST_MODE ? await testFirestore.getDoc(ref) : await getDoc(ref);
  const data = snap?.data ? snap.data() : null;
  return {
    weeklyDigest: data?.weeklyDigest === true,
    updatedAt: typeof data?.updatedAt === 'string' ? data.updatedAt : null,
  };
}

async function writeEmailPrefs({ weeklyDigest } = {}) {
  const prefsUid = getCurrentUser()?.uid || null;
  if (!prefsUid || !firestore || !hasActiveUser()) throw new Error('Firestore is unavailable.');
  const payload = { weeklyDigest: weeklyDigest === true, updatedAt: new Date().toISOString() };
  const ref = emailPrefsRef(prefsUid);
  await (TEST_MODE ? testFirestore.setDoc(ref, payload) : setDoc(ref, payload));
  return payload;
}

async function readGoalsDoc(uid = null) {
  const goalsUid = uid || getCurrentUser()?.uid || null;
  if (!goalsUid || !firestore || !hasActiveUser()) return null;
  const path = getGoalsDocPath(goalsUid);
  logActivityDebug('Goals read start', { uid: `${String(goalsUid).slice(0, 6)}…`, path });
  const ref = TEST_MODE ? testFirestore.doc('users', goalsUid, 'goals', 'current') : doc(firestore, 'users', goalsUid, 'goals', 'current');
  const snap = TEST_MODE ? await testFirestore.getDoc(ref) : await getDoc(ref);
  const data = snap?.data ? snap.data() : null;
  if (!data || typeof data !== 'object') return null;
  logActivityDebug('Goals read success', { uid: `${String(goalsUid).slice(0, 6)}…`, path });
  return sanitizeGoals(data);
}

async function syncGoalsFromCloud(uid = null) {
  const goalsUid = uid || getCurrentUser()?.uid || null;
  if (!goalsUid || !firestore || !hasActiveUser()) return null;
  try {
    logActivityDebug('Goals sync start', { uid: `${String(goalsUid).slice(0, 6)}…`, path: getGoalsDocPath(goalsUid) });
    const remote = await readGoalsDoc(goalsUid);
    const local = sanitizeGoals(Storage.getGoals?.());
    if (!remote && local) {
      await writeGoalsDoc(goalsUid, local);
      writePending('goals', goalsUid, null);
      logActivityDebug('Goals migration uploaded', { uid: `${String(goalsUid).slice(0, 6)}…` });
      return local;
    }
    if (!remote) return local;
    const merged = {
      year: Number.isFinite(Number(remote.year)) ? Number(remote.year) : (Number.isFinite(Number(remote.targetYear)) ? Number(remote.targetYear) : (local?.year || new Date().getFullYear())),
      yearly: Number.isFinite(Number(remote.yearly)) ? Number(remote.yearly) : (Number.isFinite(Number(remote.target)) ? Number(remote.target) : (local?.yearly || 12)),
      target: Number.isFinite(Number(remote.target)) ? Number(remote.target) : (Number.isFinite(Number(remote.yearly)) ? Number(remote.yearly) : (local?.target || local?.yearly || 12)),
      completed: Number.isFinite(Number(remote.completed)) ? Number(remote.completed) : (Number.isFinite(Number(local?.completed)) ? Number(local.completed) : null),
      createdAt: remote.createdAt || local?.createdAt || null,
      updatedAt: remote.updatedAt || local?.updatedAt || remote.createdAt || local?.createdAt || null,
    };
    goalsSyncHydrating = true;
    try {
      Storage.saveGoals?.(merged);
    } finally {
      goalsSyncHydrating = false;
    }
    const pending = readPending('goals', goalsUid);
    if (pending) {
      const pendingTime = new Date(pending.updatedAt || pending.createdAt || 0).getTime();
      const remoteTime = new Date(merged.updatedAt || merged.createdAt || 0).getTime();
      if (pendingTime > remoteTime) {
        await writeGoalsDoc(goalsUid, pending);
        writePending('goals', goalsUid, null);
      }
    }
    window.dispatchEvent?.(new CustomEvent('libriq:goals:hydrated', { detail: { uid: goalsUid } }));
    logActivityDebug('Goals sync success', { uid: `${String(goalsUid).slice(0, 6)}…` });
    return merged;
  } catch (err) {
    console.warn('[LibriQ] Goals cloud sync failed:', err);
    return Storage.getGoals?.() || null;
  }
}

function queueGoalsSync(goals) {
  const user = getCurrentUser();
  const owner = pendingOwner(user);
  const normalized = sanitizeGoals(goals);
  if (!normalized) return false;
  if (!user?.uid || !firestore || !hasActiveUser()) {
    writePending('goals', owner, normalized);
    return false;
  }
  Promise.resolve().then(async () => {
    try {
      const ok = await writeGoalsDoc(user.uid, normalized);
      if (!ok) writePending('goals', owner, normalized);
      else writePending('goals', owner, null);
    } catch (err) {
      console.warn('[LibriQ] Goals cloud write failed:', err);
      writePending('goals', owner, normalized);
    }
  });
  return true;
}

async function writeStreakDoc(uid, streak) {
  const streakUid = uid || getCurrentUser()?.uid || null;
  const normalized = sanitizeStreak(streak);
  if (!streakUid || !normalized) return false;
  if (!firestore || !hasActiveUser()) {
    logActivityDebug('Streak write skipped: firestore unavailable or auth not ready', { uid: `${String(streakUid).slice(0, 6)}…`, path: getStreakDocPath(streakUid) });
    return false;
  }
  const path = getStreakDocPath(streakUid);
  logActivityDebug('Streak write start', { uid: `${String(streakUid).slice(0, 6)}…`, path });
  const ref = TEST_MODE ? testFirestore.doc('users', streakUid, 'streak', 'current') : doc(firestore, 'users', streakUid, 'streak', 'current');
  await (TEST_MODE ? testFirestore.setDoc(ref, normalized) : setDoc(ref, normalized, { merge: true }));
  logActivityDebug('Streak write success', { uid: `${String(streakUid).slice(0, 6)}…`, path });
  return true;
}

async function readStreakDoc(uid = null) {
  const streakUid = uid || getCurrentUser()?.uid || null;
  if (!streakUid || !firestore || !hasActiveUser()) return null;
  const path = getStreakDocPath(streakUid);
  logActivityDebug('Streak read start', { uid: `${String(streakUid).slice(0, 6)}…`, path });
  const ref = TEST_MODE ? testFirestore.doc('users', streakUid, 'streak', 'current') : doc(firestore, 'users', streakUid, 'streak', 'current');
  const snap = TEST_MODE ? await testFirestore.getDoc(ref) : await getDoc(ref);
  const data = snap?.data ? snap.data() : null;
  if (!data || typeof data !== 'object') return null;
  logActivityDebug('Streak read success', { uid: `${String(streakUid).slice(0, 6)}…`, path });
  return sanitizeStreak(data);
}

async function syncStreakFromCloud(uid = null) {
  const streakUid = uid || getCurrentUser()?.uid || null;
  if (!streakUid || !firestore || !hasActiveUser()) return null;
  try {
    logActivityDebug('Streak sync start', { uid: `${String(streakUid).slice(0, 6)}…`, path: getStreakDocPath(streakUid) });
    const remote = await readStreakDoc(streakUid);
    const local = sanitizeStreak(Storage.getStreak?.());
    if (!remote && local) {
      await writeStreakDoc(streakUid, local);
      writePending('streak', streakUid, null);
      logActivityDebug('Streak migration uploaded', { uid: `${String(streakUid).slice(0, 6)}…` });
      return local;
    }
    if (!remote) return local;
    const merged = {
      current: Number.isFinite(Number(remote.currentStreak)) ? Number(remote.currentStreak) : (Number.isFinite(Number(remote.current)) ? Number(remote.current) : (local?.current || local?.currentStreak || 0)),
      longest: Number.isFinite(Number(remote.longestStreak)) ? Number(remote.longestStreak) : (Number.isFinite(Number(remote.longest)) ? Number(remote.longest) : (local?.longest || local?.longestStreak || 0)),
      lastRead: remote.lastReadDate || remote.lastRead || local?.lastRead || local?.lastReadDate || null,
      createdAt: remote.createdAt || local?.createdAt || null,
      updatedAt: remote.updatedAt || local?.updatedAt || remote.createdAt || local?.createdAt || null,
    };
    streakSyncHydrating = true;
    try {
      Storage.saveStreak?.(merged);
    } finally {
      streakSyncHydrating = false;
    }
    const pending = readPending('streak', streakUid);
    if (pending) {
      const pendingTime = new Date(pending.updatedAt || pending.createdAt || 0).getTime();
      const remoteTime = new Date(merged.updatedAt || merged.createdAt || 0).getTime();
      if (pendingTime > remoteTime) {
        await writeStreakDoc(streakUid, pending);
        writePending('streak', streakUid, null);
      }
    }
    window.dispatchEvent?.(new CustomEvent('libriq:streak:hydrated', { detail: { uid: streakUid } }));
    logActivityDebug('Streak sync success', { uid: `${String(streakUid).slice(0, 6)}…` });
    return merged;
  } catch (err) {
    console.warn('[LibriQ] Streak cloud sync failed:', err);
    return Storage.getStreak?.() || null;
  }
}

function queueStreakSync(streak) {
  const user = getCurrentUser();
  const owner = pendingOwner(user);
  const normalized = sanitizeStreak(streak);
  if (!normalized) return false;
  if (!user?.uid || !firestore || !hasActiveUser()) {
    writePending('streak', owner, normalized);
    return false;
  }
  Promise.resolve().then(async () => {
    try {
      const ok = await writeStreakDoc(user.uid, normalized);
      if (!ok) writePending('streak', owner, normalized);
      else writePending('streak', owner, null);
    } catch (err) {
      console.warn('[LibriQ] Streak cloud write failed:', err);
      writePending('streak', owner, normalized);
    }
  });
  return true;
}

function queueProfileSync(profile) {
  const user = getCurrentUser();
  const owner = pendingOwner(user);
  const normalized = sanitizeProfile(profile);
  if (!normalized) return false;
  logActivityDebug('Profile queue requested', {
    hasUser: Boolean(user?.uid),
    path: getProfileDocPath(user?.uid || null),
  });
  if (!user?.uid || !firestore || !hasActiveUser()) {
    writePending('profile', owner, normalized);
    logActivityDebug('Profile queued locally pending auth/firestore', { uid: user?.uid ? `${String(user.uid).slice(0, 6)}…` : null });
    return false;
  }
  Promise.resolve().then(async () => {
    try {
      const ok = await writeProfileDoc(user.uid, normalized);
      if (!ok) writePending('profile', owner, normalized);
      else writePending('profile', owner, null);
    } catch (err) {
      console.warn('[LibriQ] Profile cloud write failed:', err);
      writePending('profile', owner, normalized);
    }
  });
  return true;
}

function queueActivitySync(event) {
  const user = getCurrentUser();
  const owner = pendingOwner(user);
  const normalized = sanitizeActivityEvent(event);
  if (!normalized) return false;
  logActivityDebug('Activity queue requested', {
    hasUser: Boolean(user?.uid),
    eventId: normalized.id,
    type: normalized.type,
    path: getActivityCollectionPath(user?.uid || null),
  });
  if (!user?.uid || !firestore || !hasActiveUser()) {
    addPendingActivityEvent(owner, normalized);
    logActivityDebug('Activity queued locally pending auth/firestore', { eventId: normalized.id, type: normalized.type });
    return false;
  }
  Promise.resolve().then(async () => {
    try {
      const ok = await writeActivityEvent(user.uid, normalized);
      if (!ok) addPendingActivityEvent(owner, normalized);
    } catch (err) {
      console.warn('[LibriQ] Activity cloud write failed:', err);
      addPendingActivityEvent(owner, normalized);
    }
  });
  return true;
}

function hasFirestore() {
  return Boolean(state.available && firestore);
}

function createTestQuerySnapshot(items) {
  return {
    forEach(fn) {
      items.forEach((item) => fn({ data: () => item }));
    },
  };
}

async function testRunTransaction(_db, update) {
  const ops = [];
  await update({ get: ref => testFirestore.getDoc(ref), set: (ref, value) => { ops.push([ref, value]); } });
  for (const [ref, value] of ops) await testFirestore.setDoc(ref, value);
}

function createTestFirestore() {
  function normalizeSegments(args) {
    const parts = Array.from(args);
    if (parts[0] && typeof parts[0] === 'object' && (parts[0].__test || parts[0].path)) parts.shift();
    return parts;
  }
  return {
    __test: true,
    collection: (...segments) => ({ path: normalizeSegments(segments).join('/') }),
    doc: (...segments) => {
      const parts = normalizeSegments(segments);
      return { path: parts.join('/'), id: parts[parts.length - 1] };
    },
    query: (ref) => ref,
    orderBy: () => ({ __noop: true }),
    limit: () => ({ __noop: true }),
    async setDoc(ref, value) {
      await testFetch(`/doc?path=${encodeURIComponent(ref.path)}`, {
        method: 'PUT',
        body: JSON.stringify({ data: value }),
      });
    },
    async getDoc(ref) {
      const res = await testFetch(`/doc?path=${encodeURIComponent(ref.path)}`);
      const data = await res.json();
      return { data: () => data };
    },
    async deleteDoc(ref) {
      await testFetch(`/doc?path=${encodeURIComponent(ref.path)}`, { method: 'DELETE' });
    },
    async getDocs(ref) {
      const res = await testFetch(`/collection?path=${encodeURIComponent(ref.path)}`);
      return createTestQuerySnapshot(await res.json());
    },
    onSnapshot(ref, next, error) {
      const controller = new AbortController();
      fetch(`${getTestApiBase()}/subscribe?path=${encodeURIComponent(ref.path)}`, { signal: controller.signal })
        .then((res) => {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          const pump = () => reader.read().then(({ done, value }) => {
            if (done) return;
            buffer += decoder.decode(value, { stream: true });
            const chunks = buffer.split('\n\n');
            buffer = chunks.pop() || '';
            for (const chunk of chunks) {
              const line = chunk.split('\n').find((entry) => entry.startsWith('data: '));
              if (!line) continue;
              next(createTestQuerySnapshot(JSON.parse(line.slice(6))));
            }
            return pump();
          });
          return pump();
        })
        .catch((err) => {
          if (!controller.signal.aborted && error) error(err);
        });
      return () => controller.abort();
    },
  };
}

async function writeBackupDoc(pathSegments, data) {
  if (TEST_MODE) {
    await testFetch(`/doc?path=${encodeURIComponent(pathSegments.join('/'))}`, {
      method: 'PUT',
      body: JSON.stringify({ data }),
    });
    return;
  }
  if (!firestore || !auth?.currentUser) throw new Error('Firestore is unavailable.');
  const ref = doc(firestore, ...pathSegments);
  return setDoc(ref, data);
}

async function readBackupDoc(pathSegments) {
  if (TEST_MODE) {
    const res = await testFetch(`/doc?path=${encodeURIComponent(pathSegments.join('/'))}`);
    return { data: async () => res.json() };
  }
  if (!firestore || !auth?.currentUser) throw new Error('Firestore is unavailable.');
  const ref = doc(firestore, ...pathSegments);
  return getDoc(ref);
}

async function deleteFirestoreDocPath(pathSegments) {
  if (TEST_MODE) {
    await testFetch(`/doc?path=${encodeURIComponent(pathSegments.join('/'))}`, { method: 'DELETE' });
    return true;
  }
  if (!firestore || !auth?.currentUser) throw new Error('Firestore is unavailable.');
  const ref = doc(firestore, ...pathSegments);
  await deleteDoc(ref);
  return true;
}

async function deleteFirestoreCollectionDocs(pathSegments) {
  if (TEST_MODE) {
    const res = await testFetch(`/collection?path=${encodeURIComponent(pathSegments.join('/'))}`);
    const docs = await res.json();
    await Promise.all((Array.isArray(docs) ? docs : []).map((item) => testFetch(`/doc?path=${encodeURIComponent(`${pathSegments.join('/')}/${item.id}`)}`, { method: 'DELETE' })));
    return true;
  }
  if (!firestore || !auth?.currentUser) throw new Error('Firestore is unavailable.');
  const ref = collection(firestore, ...pathSegments);
  const snap = await getDocs(ref);
  const deletions = [];
  snap.forEach((docSnap) => {
    deletions.push(deleteDoc(doc(firestore, ...pathSegments, docSnap.id)));
  });
  await Promise.all(deletions);
  return true;
}

async function deleteCurrentUserLibraryData() {
  const user = getCurrentUser();
  if (!user?.uid) throw new Error('Firebase is unavailable.');
  await deleteFirestoreCollectionDocs(['users', user.uid, 'sync', 'v1', 'books']);
  await deleteFirestoreCollectionDocs(['users', user.uid, 'activity']);
  await deleteFirestoreDocPath(['users', user.uid, 'goals', 'current']);
  await deleteFirestoreDocPath(['users', user.uid, 'streak', 'current']);
  await deleteFirestoreDocPath(['users', user.uid, 'backups', 'current']);
  return true;
}

// Firebase refuses deleteUser unless the user signed in within about five
// minutes. Leave a margin so the check fails before Firebase would.
const RECENT_SIGN_IN_MS = 4 * 60 * 1000;

export function hasRecentSignIn(authTime, now = Date.now()) {
  const signedInAt = Date.parse(authTime || '');
  if (!Number.isFinite(signedInAt)) return false;
  const age = now - signedInAt;
  return age >= -60 * 1000 && age <= RECENT_SIGN_IN_MS;
}

function recentLoginRequiredError() {
  const error = new Error('For security, please sign in again before deleting your account.');
  error.code = 'auth/requires-recent-login';
  return error;
}

async function assertRecentSignIn() {
  if (!auth?.currentUser) throw new Error('Firebase is unavailable.');
  const { authTime } = await auth.currentUser.getIdTokenResult();
  if (!hasRecentSignIn(authTime)) throw recentLoginRequiredError();
}

// Confirms the signed-in reader is who they say they are, refreshing the
// sign-in time Firebase checks before deleting an account. Email accounts pass
// their password; Google accounts get the Google popup.
async function reauthenticateCurrentUser({ password = null } = {}) {
  if (TEST_MODE) return true;
  const current = auth?.currentUser;
  if (!current) throw new Error('Firebase is unavailable.');
  if (password != null) {
    await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, password));
  } else {
    await reauthenticateWithPopup(current, new GoogleAuthProvider());
  }
  return true;
}

async function deleteCurrentUserAccount() {
  const user = getCurrentUser();
  if (!user?.uid) throw new Error('Firebase is unavailable.');
  // Check before wiping anything. Data can only be deleted while the user
  // exists, so a deleteUser refusal after the wipe used to leave an empty
  // account behind.
  if (!TEST_MODE) await assertRecentSignIn();
  if (!TEST_MODE) {
    // Server-side wipe first (api/delete-account.js): it can't be cut short by
    // a closed tab. Falls back to the client wipe below when the route isn't
    // configured.
    const outcome = await deleteAccountOnServer({ getIdToken: () => getCurrentUserIdToken() });
    if (outcome === 'deleted') {
      await signOutUser().catch(() => {});
      return true;
    }
  }
  await deleteCurrentUserLibraryData();
  await deleteFirestoreDocPath(['users', user.uid, 'profile', 'current']);
  await deleteFirestoreDocPath(['users', user.uid, 'polls', 'mobile_app']);
  await deleteFirestoreDocPath(['users', user.uid, 'prefs', 'email']);
  if (!TEST_MODE) {
    // Aggregate vote lives outside users/{uid}; best effort so it never blocks account deletion.
    await deleteFirestoreDocPath(['polls', 'mobile_app', 'votes', user.uid]).catch((err) => {
      console.warn('[LibriQ] Poll vote cleanup failed:', err?.code || err);
    });
  }
  if (TEST_MODE) {
    await signOutUser();
    return true;
  }
  if (!auth?.currentUser) throw new Error('Firebase is unavailable.');
  try {
    await deleteUser(auth.currentUser);
  } catch (err) {
    if (String(err?.code || '').includes('requires-recent-login')) throw recentLoginRequiredError();
    throw err;
  }
  return true;
}

function subscribe(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  fn({ ...state });
  return () => listeners.delete(fn);
}

export const LibriqFirebase = {
  init,
  defer,
  load: ensureInitialized,
  getState: () => ({ ...state }),
  onChange: subscribe,
  signInWithGoogle,
  signInWithEmail,
  createAccountWithEmail,
  getUserEmailAuthInfo,
  signOut: signOutUser,
  refreshCurrentUser,
  sendVerificationEmailToCurrentUser,
  sendPasswordResetToEmail,
  requestEmailChange,
  isAvailable: () => state.available,
  hasFirestore,
  getFirestoreClient,
  getCurrentUser,
  getCurrentAuthUser,
  getCurrentUserIdToken,
  getActivityCollectionPath,
  getProfileDocPath,
  sanitizeActivityEvent,
  sanitizeProfile,
  writeActivityEvent,
  replaceActivityCollection,
  readActivityCollection,
  syncActivityFromCloud,
  writeProfileDoc,
  readProfileDoc,
  readEmailPrefs,
  writeEmailPrefs,
  syncProfileFromCloud,
  queueProfileSync,
  queueActivitySync,
  writeBackupDoc,
  readBackupDoc,
  deleteCurrentUserLibraryData,
  deleteCurrentUserAccount,
  reauthenticateCurrentUser,
  doc: (...args) => TEST_MODE ? testFirestore.doc(...args) : doc(...args),
  setDoc: (...args) => TEST_MODE ? testFirestore.setDoc(...args) : setDoc(...args),
  // Real mode: an atomic Firestore batch. Test mode: same interface, replayed
  // through the local test API in order on commit().
  runTransaction: (...args) => TEST_MODE ? testRunTransaction(...args) : runTransaction(...args),
  collection: (...args) => TEST_MODE ? testFirestore.collection(...args) : collection(...args),
  query: (...args) => TEST_MODE ? testFirestore.query(...args) : query(...args),
  orderBy: (...args) => TEST_MODE ? testFirestore.orderBy(...args) : orderBy(...args),
  limit: (...args) => TEST_MODE ? testFirestore.limit(...args) : limit(...args),
  onSnapshot: (...args) => TEST_MODE ? testFirestore.onSnapshot(...args) : onSnapshot(...args),
  deleteDoc: (...args) => TEST_MODE ? testFirestore.deleteDoc(...args) : deleteDoc(...args),
  getDocs: (...args) => TEST_MODE ? testFirestore.getDocs(...args) : getDocs(...args),
  getSessionContext: () => detectInAppBrowser(),
  isTestMode: () => TEST_MODE,
};

function installTestHooks() {
  if (!TEST_MODE || window.LibriqE2E) return;
  window.LibriqE2E = {
    seedAuth(uid, email, displayName) {
      localStorage.setItem('libriq_e2e_test_uid', uid);
      localStorage.setItem('libriq_e2e_test_email', email || `${uid}@example.com`);
      localStorage.setItem('libriq_e2e_test_display_name', displayName || uid);
      testUser = { uid, email: email || `${uid}@example.com`, displayName: displayName || uid, photoURL: '', emailVerified: false, providerData: [{ providerId: 'password', email: email || `${uid}@example.com` }] };
      Storage.setActiveAccountUid?.(uid);
      setState({ user: testUser, ready: true, available: true });
      return testUser;
    },
    enableAccountMode() {
      sessionStorage.setItem(STORAGE_KEYS.SESSION_MODE, 'account');
      localStorage.setItem(STORAGE_KEYS.PREFERRED_SESSION_MODE, 'account');
      localStorage.setItem(STORAGE_KEYS.SESSION_PREF, 'account');
    },
    enableSyncBeta() {
      localStorage.setItem(STORAGE_KEYS.SYNC_BETA_ENABLED, '1');
      window.LibriqSyncBeta?.setEnabled?.(true);
    },
    disableAccountMode() {
      sessionStorage.setItem(STORAGE_KEYS.SESSION_MODE, 'offline');
      localStorage.setItem(STORAGE_KEYS.PREFERRED_SESSION_MODE, 'offline');
      localStorage.setItem(STORAGE_KEYS.SESSION_PREF, 'offline');
      window.LibriqSyncBeta?.pauseForOffline?.();
    },
    addBook(book) {
      return Storage.addBook(book);
    },
    updateBook(id, patch) {
      return Storage.updateBook(id, patch);
    },
    toggleFavorite(id) {
      return Storage.toggleFavorite(id);
    },
    deleteBook(id) {
      return Storage.removeBook(id);
    },
    getBooks() {
      return Storage.getBooks();
    },
    clearLocalData() {
      Storage.resetAll();
    },
    getSyncStatus() {
      return window.LibriqSyncDebug?.status?.();
    },
  };
}
