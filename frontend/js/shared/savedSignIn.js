// Firebase Auth waits 2.5s for the browser's storage. If another tab or a page that is closing
// holds it for longer, Firebase says nobody is signed in and never looks again. The sign-in is
// still saved, and the next load finds it. This looks for it, with more patience.
const DB_NAME = 'firebaseLocalStorageDb';
const STORE = 'firebaseLocalStorage';
const RETRIED_KEY = 'libriq_sign_in_retried'; // sessionStorage: this tab has loaded again for it
const PATIENCE_MS = 8000;

export function hasSavedSignIn(apiKey, appName, { idb = globalThis.indexedDB, patience = PATIENCE_MS } = {}) {
  return new Promise(resolve => {
    let done = false;
    const finish = found => { if (!done) { done = true; resolve(found); } };
    setTimeout(finish, patience, false);
    try {
      const opening = idb.open(DB_NAME);
      // It isn't there. Making it here, without Firebase's store, would break Firebase.
      opening.onupgradeneeded = () => opening.transaction.abort();
      opening.onerror = () => finish(false);
      opening.onsuccess = () => {
        const db = opening.result;
        const end = found => { finish(found); db.close(); };
        if (done || !db.objectStoreNames.contains(STORE)) { end(false); return; }
        const looking = db.transaction(STORE, 'readonly').objectStore(STORE).get(`firebase:authUser:${apiKey}:${appName}`);
        looking.onsuccess = () => end(Boolean(looking.result?.value));
        looking.onerror = () => end(false);
      };
    } catch {
      finish(false);
    }
  });
}

// True once, so a sign-in that Firebase can never use doesn't load the page over and over.
export function mayRetrySignIn(session) {
  try {
    if (session.getItem(RETRIED_KEY)) return false;
    session.setItem(RETRIED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

export function signInFound(session) {
  try { session.removeItem(RETRIED_KEY); } catch { /* storage blocked */ }
}
