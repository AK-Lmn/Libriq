// Firebase gives up on the browser's storage after 2.5s and then says nobody is signed in,
// although the sign-in is still saved. A reader saw the sign-in page after an update that way,
// until they loaded LibriQ again. Real Firebase Auth, a made-up account, Google's servers faked.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'auth-storage-busy-browser';
const server = startE2EServer({ testName });
const js = body => ({ contentType: 'text/javascript', body });
const FIREBASE = { apiKey: 'fixture', authDomain: 'fixture.test', projectId: 'fixture', storageBucket: 'fixture', messagingSenderId: '1', appId: '1:1:web:1' };
const claims = Buffer.from(JSON.stringify({ exp: 4102444800, iat: 1, sub: 'reader-1' })).toString('base64url');
const SAVED = {
  uid: 'reader-1', email: 'reader@example.test', emailVerified: true, isAnonymous: false, providerData: [], createdAt: '1', lastLoginAt: '1', apiKey: 'fixture', appName: '[DEFAULT]',
  stsTokenManager: { refreshToken: 'fixture', accessToken: `fixture.${claims}.fixture`, expirationTime: 4102444800000 },
};

let browser;
try {
  const baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch();

  async function open({ saved = true, busyMs = 0, accountGone = false, deafSdk = false } = {}) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.route('**/js/config.js', route => route.fulfill(js(`window.LibriqConfig = { firebase: ${JSON.stringify(FIREBASE)} };`)));
    await context.route('**/js/localConfigLoader.js', route => route.fulfill(js('')));
    await context.route(url => !url.href.startsWith(baseUrl), route => {
      if (!route.request().url().includes('accounts:lookup')) return route.abort();
      if (accountGone) return route.fulfill({ status: 400, json: { error: { code: 400, message: 'USER_NOT_FOUND' } } });
      return route.fulfill({ json: { users: [{ localId: SAVED.uid, email: SAVED.email, emailVerified: true, createdAt: '1', lastLoginAt: '1' }] } });
    });
    if (deafSdk) {
      // An SDK that never finds the saved sign-in, however often the page loads.
      await context.route('**/vendor/firebase-auth.js', async route => {
        const body = await (await route.fetch()).text();
        await route.fulfill(js(body.replaceAll('firebase:authUser', 'fixture:authUser').replaceAll('"authUser"', '"elsewhere"')));
      });
    }
    const other = await context.newPage(); // another tab, which holds the storage
    await other.goto(`${baseUrl}/privacy.html`);
    await other.evaluate(async ({ user, ms }) => {
      localStorage.setItem('libriq_returning_reader', '1');
      localStorage.setItem('libriq_session_pref', 'account');
      if (!user) return;
      localStorage.setItem('libriq_active_account_uid', user.uid);
      const db = await new Promise(resolve => {
        const request = indexedDB.open('firebaseLocalStorageDb', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('firebaseLocalStorage', { keyPath: 'fbase_key' });
        request.onsuccess = () => resolve(request.result);
      });
      await new Promise(resolve => {
        const write = db.transaction('firebaseLocalStorage', 'readwrite');
        write.objectStore('firebaseLocalStorage').put({ fbase_key: 'firebase:authUser:fixture:[DEFAULT]', value: user });
        write.oncomplete = resolve;
      });
      if (!ms) return;
      const store = db.transaction('firebaseLocalStorage', 'readwrite').objectStore('firebaseLocalStorage');
      const end = Date.now() + ms;
      const hold = () => { if (Date.now() < end) store.get('x').onsuccess = hold; };
      hold();
    }, { user: saved ? SAVED : null, ms: busyMs });
    const page = await context.newPage();
    let loads = 0;
    page.on('domcontentloaded', () => { loads += 1; });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    return { page, loads: () => loads };
  }
  const arrivesAt = (page, name, timeout) => page.waitForFunction(want => window.LibriqNavigation?.currentPage === want
    && (want !== 'session' || document.getElementById('emailAuthForm')), name, { timeout });

  const checks = {
    'busy storage: goes in without a sign-in page': async () => {
      const { page } = await open({ busyMs: 7000 });
      let sawForm = false;
      const watch = setInterval(() => { page.locator('#emailAuthForm').count().then(count => { if (count) sawForm = true; }).catch(() => {}); }, 100);
      try { await arrivesAt(page, 'dashboard', 20000); } finally { clearInterval(watch); }
      assert.equal(sawForm, false, 'the sign-in page never shows');
    },
    'nobody signed in: the sign-in page, in one load': async () => {
      const { page, loads } = await open({ saved: false });
      await arrivesAt(page, 'session', 8000);
      assert.equal(loads(), 1);
      assert.deepEqual(await page.evaluate(async () => {
        const names = (await indexedDB.databases()).map(db => db.name);
        if (!names.includes('firebaseLocalStorageDb')) return ['firebaseLocalStorage'];
        return new Promise(resolve => { const open = indexedDB.open('firebaseLocalStorageDb'); open.onsuccess = () => resolve([...open.result.objectStoreNames]); });
      }), ['firebaseLocalStorage'], 'looking never leaves an empty database for Firebase to trip on');
    },
    'the account is gone: the sign-in page, in one load': async () => {
      const { page, loads } = await open({ accountGone: true });
      await arrivesAt(page, 'session', 8000);
      assert.equal(loads(), 1);
    },
    'still not found: tries once, then the sign-in page': async () => {
      const { page, loads } = await open({ deafSdk: true });
      await page.waitForTimeout(1500);
      await arrivesAt(page, 'session', 12000);
      await page.waitForTimeout(1500);
      assert.equal(loads(), 2, 'never loads over and over');
    },
  };
  const results = await Promise.allSettled(Object.values(checks).map(check => check()));
  const failed = results.flatMap((result, i) => (result.status === 'rejected' ? [`${Object.keys(checks)[i]}: ${result.reason.message.split('\n')[0]}`] : []));
  assert.deepEqual(failed, []);
  console.log('Busy storage browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
