// Two readers share one device. What the first one does, signed out or with a write that never
// reached the cloud, must not end up in the second one's account. Uses the local test API only.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { closePlaywright, pollUntil, startE2EServer, stopE2EServer, waitForAppReady, waitForServer } from './e2e-test-utils.mjs';

const testName = 'shared-device';

async function main() {
  const server = startE2EServer({ testName });
  let browser = null;
  const contexts = [];
  try {
    const origin = await waitForServer(server, { testName });
    await fetch(`${origin}/__libriq_test_api/reset`, { method: 'POST' });
    const cloud = async path => (await fetch(`${origin}/__libriq_test_api/doc?path=${encodeURIComponent(path)}`)).json();
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    contexts.push(context);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page, { testName });

    const signIn = async uid => {
      await page.evaluate(id => { window.LibriqE2E.seedAuth(id, `${id}@example.com`, id); window.LibriqE2E.enableAccountMode(); }, uid);
      await page.waitForTimeout(300);
    };
    const titles = () => page.evaluate(() => window.LibriqStorage.getBooks().map(book => book.title));
    // Coming back online is what sends waiting changes.
    const resync = async () => { await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(1000); };
    const pending = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('pending_') && key.endsWith('_sync')));

    // Alice is signed in and her writes fail.
    await signIn('alice');
    await page.route('**/__libriq_test_api/**', route => (route.request().method() === 'GET' ? route.continue() : route.abort()));
    await page.evaluate(() => {
      const { LibriqStorage: storage, LibriqFirebase: firebase } = window;
      firebase.queueActivitySync(storage.buildActivityEvent('book_added', { id: 'x', title: 'Alice secret' }, {}, 'manual'));
      storage.saveProfile({ displayName: 'Alice', bio: 'private' });
      storage.saveGoals({ yearly: 77, year: 2026 });
      storage.saveStreak({ current: 7, longest: 9, lastRead: '2026-12-01T00:00:00.000Z' });
    });
    await pollUntil(async () => (await pending()).length === 4, { testName, description: 'four waiting changes' });
    assert.ok((await pending()).every(key => key.startsWith('libriq:users:alice:')), 'waiting changes belong to Alice');
    await page.unroute('**/__libriq_test_api/**');

    // Signed out, "continue offline".
    await page.evaluate(async () => {
      await window.LibriqFirebase.signOut();
      const { LibriqStorage: storage, LibriqFirebase: firebase } = window;
      const book = storage.addBook({ id: 'so', title: 'Signed out book', author: 'X', status: 'reading' });
      firebase.queueActivitySync(storage.buildActivityEvent('book_added', book, {}, 'manual'));
      storage.saveProfile({ displayName: 'Signed out name', bio: 'private' });
    });

    // Bob signs in and says the book is not his.
    await signIn('bob');
    const dialog = page.locator('#actionConfirmationModal');
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /Signed out book/);
    await page.locator('#actionConfirmationCancel').click();
    await dialog.waitFor({ state: 'detached' });
    await resync();
    assert.deepEqual(await titles(), []);
    const profile = await cloud('users/bob/profile/current');
    assert.ok(!/Alice|Signed out|private/.test(JSON.stringify(profile)), 'Bob keeps his own profile');
    assert.notEqual((await cloud('users/bob/goals/current'))?.yearly, 77);
    assert.notEqual((await cloud('users/bob/streak/current'))?.longestStreak, 9);
    const activity = await page.evaluate(async () => (await window.LibriqFirebase.syncActivityFromCloud('bob')).map(event => event.bookTitle));
    assert.deepEqual(activity, []);

    // Alice comes back: her own changes go up, and she takes the book.
    await signIn('alice');
    await dialog.waitFor();
    await page.locator('#actionConfirmationAccept').click();
    await dialog.waitFor({ state: 'detached' });
    await pollUntil(async () => (await titles()).includes('Signed out book'), { testName, description: 'the book is in her library' });
    await resync();
    assert.equal((await cloud('users/alice/goals/current')).yearly, 77);
    assert.equal((await cloud('users/alice/profile/current')).displayName, 'Alice');

    // A third reader is not asked, because the book has been claimed.
    await signIn('carol');
    assert.equal(await dialog.count(), 0);
    assert.deepEqual(await titles(), []);
    assert.deepEqual(errors, []);
    console.log('Shared device browser test passed');
  } finally {
    await closePlaywright(browser, contexts, { testName });
    await stopE2EServer(server, { testName });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
