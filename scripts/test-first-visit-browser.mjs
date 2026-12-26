// Someone who has never signed in on this device sees the sign-in page as soon as
// the app starts. It used to wait for Firebase (260 KB) to say nobody was signed in:
// 4.1s to the main content on a slow phone. Firebase still loads straight away, and
// what it says when it arrives must not disturb what the visitor is doing.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'first-visit-browser';
const server = startE2EServer({ testName });
const js = body => ({ contentType: 'text/javascript', body });
const noops = names => names.map(name => `export const ${name} = () => ({});`).join('\n');
const SDK = {
  'firebase-app': "const apps = []; export const getApps = () => apps; export const getApp = () => apps[0]; export const initializeApp = () => { apps.push({}); return apps[0]; };",
  'firebase-auth': `${noops(['getAuth', 'reload', 'signInWithPopup', 'deleteUser', 'reauthenticateWithCredential', 'reauthenticateWithPopup', 'signOut', 'sendEmailVerification', 'sendPasswordResetEmail', 'verifyBeforeUpdateEmail', 'signInWithEmailAndPassword'])}
    export class GoogleAuthProvider { setCustomParameters() {} } export class EmailAuthProvider {}
    export const onAuthStateChanged = (_auth, tell) => { window.__tellAuth = tell; };
    export const createUserWithEmailAndPassword = async (_auth, email) => { window.__created = email; window.__tellAuth({ uid: 'new-reader', email }); };`,
  'firebase-firestore': `${noops(['getFirestore', 'doc', 'collection', 'query', 'orderBy', 'limit', 'setDoc', 'deleteDoc', 'runTransaction'])}
    export const onSnapshot = () => () => {}; export const getDoc = async () => ({ exists: () => false, data: () => null }); export const getDocs = async () => ({ docs: [], forEach() {} });`,
};
const CONFIG = `window.LibriqConfig = { firebase: ${JSON.stringify(Object.fromEntries(['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'].map(key => [key, 'fixture'])))} };`;

let browser;
try {
  const baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch();

  // Opens LibriQ with Firebase held back until release().
  async function visit({ stored = {}, sdkFails = false } = {}) {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })).newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/js/config.js', route => route.fulfill(js(CONFIG)));
    await page.route('**/js/localConfigLoader.js', route => route.fulfill(js('')));
    await page.route('**/vendor/firebase-*.js', async route => {
      await held;
      const name = Object.keys(SDK).find(key => route.request().url().includes(`${key}.js`));
      if (sdkFails || !name) await route.abort(); else await route.fulfill(js(SDK[name]));
    });
    await page.addInitScript(values => { for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value); }, stored);
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LIBRIQ_APP_READY__, null, { timeout: 30000 });
    return { page, errors, release };
  }
  const formShown = page => page.locator('#emailAuthForm').isVisible();
  const authReady = page => page.waitForFunction(() => window.__tellAuth);

  const first = await visit();
  await first.page.waitForSelector('#emailAuthForm', { timeout: 5000 });
  assert.equal(await first.page.locator('#emailAuthForm').getAttribute('data-auth-mode'), 'signup');
  await first.page.fill('#sessionEmailInput', 'reader@example.test');
  await first.page.fill('#sessionPasswordInput', 'fixture-pass-phrase-1');
  first.release();
  await authReady(first.page);
  await first.page.evaluate(() => window.__tellAuth(null));
  await first.page.waitForTimeout(300);
  assert.equal(await first.page.inputValue('#sessionPasswordInput'), 'fixture-pass-phrase-1', 'Firebase agreeing does not wipe a typed password');
  assert.equal(await first.page.evaluate(() => document.activeElement.id), 'sessionPasswordInput', 'the cursor stays where it was');
  assert.deepEqual(first.errors, []);
  console.log('typing survives Firebase arriving');

  const early = await visit();
  await early.page.waitForSelector('#emailAuthForm', { timeout: 5000 });
  await early.page.fill('#sessionEmailInput', 'early@example.test');
  await early.page.fill('#sessionPasswordInput', 'fixture-pass-phrase-1');
  await early.page.click('#emailAuthSubmit');
  await early.page.waitForTimeout(200);
  assert.ok(await early.page.locator('#emailAuthSubmit').isDisabled(), 'the button shows it is working');
  early.release();
  await early.page.waitForFunction(() => window.LibriqNavigation.currentPage === 'dashboard');
  assert.equal(await early.page.evaluate(() => window.__created), 'early@example.test', 'a tap before Firebase arrives still creates the account');
  assert.deepEqual(early.errors, []);
  console.log('an early tap still works');

  // Firebase knows best: a session it restores wins, even with this device's marks gone.
  const restored = await visit();
  await restored.page.waitForSelector('#emailAuthForm', { timeout: 5000 });
  restored.release();
  await authReady(restored.page);
  await restored.page.evaluate(() => window.__tellAuth({ uid: 'old-reader', email: 'old@example.test' }));
  await restored.page.waitForFunction(() => window.LibriqNavigation.currentPage === 'dashboard');
  console.log('a restored session goes in');

  const broken = await visit({ sdkFails: true });
  await broken.page.waitForSelector('#emailAuthForm', { timeout: 5000 });
  broken.release();
  await broken.page.waitForSelector('#sessionServiceRetryBtn, #sessionFallbackModal:not([hidden])', { timeout: 5000 });
  console.log('a failed load still says so');

  // Anyone who has signed in here before waits, so they never see a flash of the sign-in page.
  for (const stored of [{ libriq_returning_reader: '1' }, { libriq_active_account_uid: 'old-reader' }, { libriq_session_pref: 'account' }]) {
    const back = await visit({ stored });
    await back.page.waitForTimeout(400);
    assert.equal(await formShown(back.page), false, `${Object.keys(stored)[0]}: no flash of the sign-in page`);
    await back.page.context().close();
  }
  console.log('First visit browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
