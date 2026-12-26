import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { closePlaywright, phase, startE2EServer, stopE2EServer, waitForAppReady, waitForServer } from './e2e-test-utils.mjs';

// Set once the server is up: it listens on a free port (see e2e-test-utils.mjs).
let port;
let baseUrl;

const testName = 'account-sync';

async function setupPage(context, uid, email) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('libriq_e2e_test_mode', '1');
    localStorage.setItem('libriq_debug_sync', '1');
    localStorage.removeItem('libriq_account_sync_user_disabled');
    window.__libriqBootTrace = [];
    const recordBootTrace = () => {
      const main = document.getElementById('mainContent');
      const sidebar = document.getElementById('sidebar');
      const sidebarStyle = sidebar ? getComputedStyle(sidebar) : null;
      window.__libriqBootTrace.push({
        page: window.LibriqNavigation?.currentPage || null,
        text: main?.innerText || '',
        sessionActive: document.body.classList.contains('session-choice-active'),
        bodyClass: document.body.className,
        sidebarVisible: Boolean(sidebar && sidebarStyle && sidebarStyle.display !== 'none' && sidebar.getClientRects().length > 0),
      });
    };
    new MutationObserver(recordBootTrace).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
    window.addEventListener('libriq:page-changed', recordBootTrace);
  });
  phase(testName, 'page created; opening application');
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await waitForAppReady(page, { testName });
  phase(testName, 'application boot complete; establishing mock session');
  await page.evaluate(({ uid, email }) => {
    window.LibriqE2E.seedAuth(uid, email, uid);
    window.LibriqE2E.enableAccountMode();
    window.dispatchEvent(new CustomEvent('libriq:auth-changed', { detail: window.LibriqFirebase.getState() }));
    window.LibriqNavigation.goTo('dashboard');
    window.LibriqSyncBeta.maybeAutoEnable('e2e-setup');
  }, { uid, email });
  await waitForSyncAttached(page);
  phase(testName, `initial sync listener attached for ${uid}`);
  return page;
}

// Waits for something to happen, for as long as it takes, instead of a fixed time. A check
// that something does NOT happen still needs SETTLE_MS: there is nothing to wait for.
const SETTLE_MS = 2500;
async function until(what, check) {
  const giveUp = Date.now() + 30000;
  while (!await check()) {
    if (Date.now() > giveUp) throw new Error(`[${testName}] waited 30s, but ${what} did not happen`);
    await delay(100);
  }
}
const hasBook = (page, id, fields = {}) => page.evaluate(({ id, fields }) => window.LibriqE2E.getBooks()
  .some(book => book.id === id && Object.entries(fields).every(([key, value]) => book[key] === value)), { id, fields });
const allSent = page => page.evaluate(() => { const { pending, status } = window.LibriqSyncDebug.status(); return !pending && status === 'synced'; });
const remoteBooks = uid => fetch(`http://127.0.0.1:${port}/__libriq_test_api/collection?path=${encodeURIComponent(`users/${uid}/sync/v1/books`)}`).then(res => res.json());

async function resumePage(page, uid, email) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await delay(3000);
  await page.evaluate(({ uid, email }) => {
    window.LibriqE2E.seedAuth(uid, email, uid);
    window.LibriqE2E.enableAccountMode();
    window.dispatchEvent(new CustomEvent('libriq:auth-changed', { detail: window.LibriqFirebase.getState() }));
    window.LibriqNavigation.goTo('dashboard');
    window.LibriqSyncBeta.maybeAutoEnable('e2e-setup');
  }, { uid, email });
  await waitForSyncAttached(page);
}

async function waitForSyncAttached(page) {
  await page.waitForFunction(() => Boolean(window.LibriqE2E && window.LibriqSyncDebug?.status?.().attached), null, { timeout: 10000 })
    .catch(error => {
      throw new Error(`[${testName}] Account Sync listener did not attach within 10000ms: ${error.message}`);
    });
}

async function signInExistingPage(page, uid, email) {
  await page.evaluate(({ uid, email }) => {
    window.LibriqE2E.seedAuth(uid, email, uid);
    window.LibriqE2E.enableAccountMode();
    window.dispatchEvent(new CustomEvent('libriq:auth-changed', { detail: window.LibriqFirebase.getState() }));
    window.LibriqNavigation.goTo('dashboard');
    window.LibriqSyncBeta.maybeAutoEnable('e2e-account-switch');
  }, { uid, email });
  await waitForSyncAttached(page);
}

function assertHasFields(object, fields) {
  fields.forEach((field) => assert.equal(Object.prototype.hasOwnProperty.call(object, field), true, `missing sync status field: ${field}`));
}

async function main() {
  phase(testName, 'test setup begins');
  const server = startE2EServer({ testName });
  let browser = null;
  const contexts = [];
  try {
    const origin = await waitForServer(server, { testName });
    port = new URL(origin).port;
    baseUrl = `${origin}/?libriq_e2e_test_mode=1`;
    phase(testName, 'local server ready');
    await fetch(`http://127.0.0.1:${port}/__libriq_test_api/reset`, { method: 'POST' });
    phase(testName, 'launching browser');
    browser = await chromium.launch({ headless: true });
    phase(testName, 'browser launched');
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    contexts.push(contextA, contextB);
    phase(testName, 'two isolated browser contexts created');

    const sharedUid = 'test-user';
    const pageA = await setupPage(contextA, sharedUid, 'a@example.com');
    const pageB = await setupPage(contextB, sharedUid, 'a@example.com');

    const statusA = await pageA.evaluate(() => window.LibriqSyncDebug.status());
    const statusB = await pageB.evaluate(() => window.LibriqSyncDebug.status());
    assert.equal(statusA.enabled, true);
    assert.equal(statusA.attached, true);
    assert.equal(statusA.userDisabled, false);
    assert.equal(statusA.status === 'syncing' || statusA.status === 'synced' || statusA.status === 'off', true);
    assert.equal(statusA.sessionMode, 'account');
    assert.match(statusA.listenerPath, /users\/test-user\/sync\/v1\/books/);
    assert.match(statusA.syncPath, /users\/test-user\/sync\/v1\/books/);
    assert.ok(statusA.deviceId);
    assert.notEqual(statusA.deviceId, statusB.deviceId);
    assertHasFields(statusA, [
      'enabled',
      'userDisabled',
      'attached',
      'status',
      'uid',
      'sessionMode',
      'listenerPath',
      'lastSnapshotAt',
      'lastWriteAt',
      'lastError',
      'tombstoneCount',
      'oldestTombstoneAt',
      'eligibilityAllowed',
      'disabledReasons',
    ]);
    assert.equal(statusA.eligibilityAllowed, true);
    assert.equal(Array.isArray(statusA.disabledReasons), true);
    assert.equal(typeof statusA.tombstoneCount, 'number');
    phase(testName, 'initial Firestore snapshots settled');

    phase(testName, 'triggering first local book mutation');
    const bookId = await pageA.evaluate(() => {
      const book = window.LibriqE2E.addBook({
        title: 'SYNC E2E TEST',
        author: 'LibriQ',
        status: 'reading',
        currentPage: 0,
        pageCount: 300,
        isFavorite: false,
      });
      return book.id;
    });

    await until('the new book reaching the other device', () => hasBook(pageB, bookId));
    await until('the upload finishing', () => allSent(pageA));
    await delay(SETTLE_MS);
    // The snapshot echoing our own upload is identical to the local book;
    // it must not be reported as a sync conflict on the uploading device.
    const uploaderStatus = await pageA.evaluate(() => window.LibriqSyncBeta.getState());
    assert.notEqual(uploaderStatus.status, 'conflict', `own upload echoed back as a conflict (count ${uploaderStatus.conflictCount})`);
    phase(testName, 'first remote mutation observed');

    const richBookId = await pageA.evaluate(() => {
      const book = window.LibriqE2E.addBook({
        title: 'RICH SYNC TEST',
        author: 'LibriQ',
        status: 'finished',
        currentPage: 320,
        pageCount: 320,
        rating: 5,
        review: 'Excellent round-trip coverage.',
        genres: ['Fantasy', 'Adventure'],
        subjects: ['Adventure', 'Magic'],
        subjectPeople: ['Wizard'],
        subjectPlaces: ['Library'],
        subjectTimes: ['2020s'],
        publisher: 'LibriQ Press',
        language: 'English',
        description: 'A rich book used to verify sync coverage.',
        dateAdded: '2024-01-01T00:00:00.000Z',
        dateStarted: '2024-01-02T00:00:00.000Z',
        dateFinished: '2024-01-03T00:00:00.000Z',
        notesUpdatedAt: '2024-01-04T00:00:00.000Z',
        isFavorite: true,
        tags: ['Classics', 'Favorites'],
        shelves: ['Classics Shelf'],
        notes: 'Private notes that should sync.',
        quotes: [{ id: 'q1', text: 'A memorable line.', page: 12, note: 'quoted', createdAt: '2024-01-05T00:00:00.000Z', updatedAt: '2024-01-05T00:00:00.000Z' }],
        source: 'openlibrary',
        sources: ['Open Library', 'Google Books'],
        sourceBadges: ['Open Library', 'Google Books'],
        sourceIds: { openlibrary: '/books/OL1M', google: 'gb-1' },
        identifiers: [{ type: 'ISBN_13', identifier: '9780000000000' }],
        isbns: ['9780000000000'],
        googleBooksId: 'gb-1',
        openLibraryId: '/books/OL1M',
        openLibraryWorkKey: '/works/OL1W',
        openLibraryEditionKey: '/books/OL1M',
        openLibraryAuthorKeys: ['/authors/OL1A'],
        gutendexId: '42',
        gutenbergId: '4242',
        internetArchiveId: 'ia-1',
        internetArchiveIds: ['ia-1'],
        archiveUrl: 'https://archive.org/details/rich-sync-test',
        readableSourceLinks: ['https://archive.org/details/rich-sync-test'],
        downloadLinks: { html: 'https://example.com/book.html' },
        coverId: '12345',
        firstPublishYear: 1984,
        editionCount: 3,
      });
      return book.id;
    });

    await until('the full book reaching the server', async () => (await remoteBooks(sharedUid)).some(book => book.id === richBookId));
    const remoteRichDocs = await fetch(`http://127.0.0.1:${port}/__libriq_test_api/collection?path=${encodeURIComponent('users/test-user/sync/v1/books')}`).then(res => res.json());
    const remoteRich = remoteRichDocs.find((book) => book.id === richBookId);
    assert.ok(remoteRich);
    assert.equal(remoteRich.review, 'Excellent round-trip coverage.');
    assert.deepEqual(remoteRich.genres, ['Fantasy', 'Adventure']);
    assert.deepEqual(remoteRich.subjects, ['Adventure', 'Magic']);
    assert.deepEqual(remoteRich.subjectPeople, ['Wizard']);
    assert.deepEqual(remoteRich.subjectPlaces, ['Library']);
    assert.deepEqual(remoteRich.subjectTimes, ['2020s']);
    assert.equal(remoteRich.publisher, 'LibriQ Press');
    assert.equal(remoteRich.language, 'English');
    assert.equal(remoteRich.description, 'A rich book used to verify sync coverage.');
    assert.equal(remoteRich.dateAdded, '2024-01-01T00:00:00.000Z');
    assert.equal(remoteRich.dateStarted, '2024-01-02T00:00:00.000Z');
    assert.equal(remoteRich.dateFinished, '2024-01-03T00:00:00.000Z');
    assert.equal(remoteRich.notesUpdatedAt, '2024-01-04T00:00:00.000Z');
    assert.equal(remoteRich.source, 'openlibrary');
    assert.deepEqual(remoteRich.sources, ['Open Library', 'Google Books']);
    assert.deepEqual(remoteRich.sourceBadges, ['Open Library', 'Google Books']);
    assert.deepEqual(remoteRich.sourceIds, { openlibrary: '/books/OL1M', google: 'gb-1' });
    assert.deepEqual(remoteRich.identifiers, [{ type: 'ISBN_13', identifier: '9780000000000' }]);
    assert.deepEqual(remoteRich.isbns, ['9780000000000']);
    assert.equal(remoteRich.googleBooksId, 'gb-1');
    assert.equal(remoteRich.openLibraryId, '/books/OL1M');
    assert.equal(remoteRich.openLibraryWorkKey, '/works/OL1W');
    assert.equal(remoteRich.openLibraryEditionKey, '/books/OL1M');
    assert.deepEqual(remoteRich.openLibraryAuthorKeys, ['/authors/OL1A']);
    assert.equal(remoteRich.gutendexId, '42');
    assert.equal(remoteRich.gutenbergId, '4242');
    assert.equal(remoteRich.internetArchiveId, 'ia-1');
    assert.deepEqual(remoteRich.internetArchiveIds, ['ia-1']);
    assert.equal(remoteRich.archiveUrl, 'https://archive.org/details/rich-sync-test');
    assert.deepEqual(remoteRich.readableSourceLinks, ['https://archive.org/details/rich-sync-test']);
    assert.deepEqual(remoteRich.downloadLinks, { html: 'https://example.com/book.html' });
    assert.equal(remoteRich.coverId, '12345');
    assert.equal(remoteRich.firstPublishYear, 1984);
    assert.equal(remoteRich.editionCount, 3);

    const richContext = await browser.newContext();
    contexts.push(richContext);
    const richPage = await setupPage(richContext, sharedUid, 'a@example.com');
    await until('a new device loading the full book', () => hasBook(richPage, richBookId));
    const loadedRich = await richPage.evaluate((id) => window.LibriqE2E.getBooks().find((book) => book.id === id), richBookId);
    assert.ok(loadedRich);
    assert.equal(loadedRich.review, 'Excellent round-trip coverage.');
    assert.deepEqual(loadedRich.genres, ['Fantasy', 'Adventure']);
    assert.deepEqual(loadedRich.subjects, ['Adventure', 'Magic']);
    assert.equal(loadedRich.publisher, 'LibriQ Press');
    assert.equal(loadedRich.archiveUrl, 'https://archive.org/details/rich-sync-test');
    await richPage.close();
    await richContext.close();

    const contextFresh = await browser.newContext();
    contexts.push(contextFresh);
    const pageFresh = await setupPage(contextFresh, sharedUid, 'a@example.com');
    await until('a new device loading the first book', () => hasBook(pageFresh, bookId));
    await pageFresh.close();
    await contextFresh.close();

    await pageB.evaluate((id) => window.LibriqE2E.updateBook(id, { currentPage: 42, status: 'reading' }), bookId);
    await until('the page number reaching the other device', () => hasBook(pageA, bookId, { currentPage: 42 }));
    await until('that upload finishing', () => allSent(pageB));

    await pageA.evaluate((id) => window.LibriqE2E.toggleFavorite(id), bookId);
    await until('the favourite reaching the other device', () => hasBook(pageB, bookId, { isFavorite: true }));
    await until('that upload finishing', () => allSent(pageA));
    await pageB.evaluate((id) => window.LibriqE2E.toggleFavorite(id), bookId);
    await until('taking the favourite off reaching the other device', () => hasBook(pageA, bookId, { isFavorite: false }));
    await until('that upload finishing', () => allSent(pageB));

    const deleteId = await pageA.evaluate(() => window.LibriqE2E.addBook({ title: 'DELETE E2E TEST', author: 'LibriQ', status: 'wishlist' }).id);
    await until('the second book reaching the other device', () => hasBook(pageB, deleteId));
    await until('that upload finishing', () => allSent(pageA));
    await pageA.evaluate((id) => window.LibriqE2E.deleteBook(id), deleteId);
    await until('the delete reaching the other device', async () => !await hasBook(pageB, deleteId));
    await until('that upload finishing', () => allSent(pageA));
    // Arriving is not enough: each change has to still be there a moment later.
    await delay(SETTLE_MS);
    for (const page of [pageA, pageB]) {
      assert.equal(await hasBook(page, deleteId), false, 'the deleted book stays deleted');
      assert.equal(await hasBook(page, bookId, { currentPage: 42, isFavorite: false }), true, 'the earlier edits stay');
    }
    const tombstoneStatus = await pageA.evaluate(() => window.LibriqSyncDebug.status());
    assert.equal(tombstoneStatus.tombstoneCount >= 1, true);
    await resumePage(pageA, sharedUid, 'a@example.com');
    await resumePage(pageB, sharedUid, 'a@example.com');
    await until('both devices syncing again', async () => await allSent(pageA) && await allSent(pageB));
    await delay(SETTLE_MS); // time for the deleted book to wrongly come back
    assert.equal(await pageA.evaluate((id) => !window.LibriqE2E.getBooks().some((book) => book.id === id), deleteId), true);
    assert.equal(await pageB.evaluate((id) => !window.LibriqE2E.getBooks().some((book) => book.id === id), deleteId), true);

    const cleanupResult = await pageA.evaluate(() => {
      const now = Date.now();
      const freshAt = new Date(now - 29 * 24 * 60 * 60 * 1000).toISOString();
      const oldAt = new Date(now - 31 * 24 * 60 * 60 * 1000).toISOString();
      window.LibriqStorage.saveSyncTombstones({
        fresh_cleanup_test: { id: 'fresh_cleanup_test', deletedAt: freshAt, updatedAt: freshAt },
        old_cleanup_test: { id: 'old_cleanup_test', deletedAt: oldAt, updatedAt: oldAt },
      });
      const result = window.LibriqSyncDebug.pruneOldLocalTombstones(now);
      const remaining = window.LibriqStorage.getSyncTombstones();
      return {
        result,
        hasFresh: Boolean(remaining.fresh_cleanup_test),
        hasOld: Boolean(remaining.old_cleanup_test),
        remainingCount: Object.keys(remaining).length,
      };
    });
    assert.equal(cleanupResult.result.pruned, 1);
    assert.equal(cleanupResult.hasFresh, true);
    assert.equal(cleanupResult.hasOld, false);
    assert.equal(cleanupResult.remainingCount, 1);

    await pageB.evaluate(async () => {
      window.LibriqSyncBeta.setEnabled(false);
      window.dispatchEvent(new CustomEvent('libriq:auth-changed', { detail: window.LibriqFirebase.getState() }));
      window.LibriqSyncBeta.maybeAutoEnable('e2e-user-disabled');
      window.LibriqSyncBeta.refresh();
    });
    await delay(1000);
    const disabledStatus = await pageB.evaluate(() => window.LibriqSyncDebug.status());
    assert.equal(disabledStatus.enabled, false);
    assert.equal(disabledStatus.attached, false);
    assert.equal(disabledStatus.userDisabled, true);
    assert.equal(disabledStatus.status, 'off');

    await pageB.evaluate(() => {
      window.LibriqSyncBeta.setEnabled(true);
    });
    await waitForSyncAttached(pageB);
    const reenabledStatus = await pageB.evaluate(() => window.LibriqSyncDebug.status());
    assert.equal(reenabledStatus.enabled, true);
    assert.equal(reenabledStatus.attached, true);
    assert.equal(reenabledStatus.userDisabled, false);

    await pageB.evaluate(() => {
      window.LibriqE2E.disableAccountMode?.();
      window.LibriqSyncBeta.refresh();
    });
    await delay(1000);
    const pausedStatus = await pageB.evaluate(() => window.LibriqSyncDebug.status());
    assert.equal(pausedStatus.attached, false);
    assert.equal(pausedStatus.sessionMode, 'offline');
    assert.equal(['off', 'paused'].includes(pausedStatus.status), true);

    const offlineContext = await browser.newContext();
    contexts.push(offlineContext);
    const offlinePage = await setupPage(offlineContext, 'offline-sync-user', 'offline@example.com');
    await offlineContext.setOffline(true);
    await offlinePage.evaluate(() => {
      window.dispatchEvent(new Event('offline'));
    });
    await offlinePage.evaluate(() => {
      const book = window.LibriqE2E.addBook({
        title: 'OFFLINE SYNC TEST',
        author: 'LibriQ',
        status: 'reading',
        currentPage: 10,
        pageCount: 100,
      });
      window.LibriqE2E.updateBook(book.id, { currentPage: 11 });
    });
    await delay(1000);
    const offlineState = await offlinePage.evaluate(() => window.LibriqSyncDebug.status());
    assert.equal(offlineState.pending, true);
    assert.equal(offlineState.pendingBookIds.length >= 1, true);
    assert.equal(await offlinePage.evaluate(() => window.LibriqE2E.getBooks().some((book) => book.title === 'OFFLINE SYNC TEST')), true);
    assert.equal(await offlinePage.evaluate(() => window.LibriqStorage.getSyncMeta().pending), true);
    await offlineContext.setOffline(false);
    await until('the offline book reaching the server', async () => (await remoteBooks('offline-sync-user')).some(book => book.title === 'OFFLINE SYNC TEST' && book.currentPage === 11));
    const offlineRemote = await fetch(`http://127.0.0.1:${port}/__libriq_test_api/collection?path=${encodeURIComponent('users/offline-sync-user/sync/v1/books')}`).then(res => res.json());
    assert.equal(offlineRemote.some((book) => book.title === 'OFFLINE SYNC TEST' && book.currentPage === 11), true);
    await offlinePage.close();
    await offlineContext.close();

    const contextIsolation = await browser.newContext();
    contexts.push(contextIsolation);
    const pageIsolation = await setupPage(contextIsolation, 'isolation-user-a', 'isolation-a@example.com');
    const isolationBookId = await pageIsolation.evaluate(() => {
      const book = window.LibriqE2E.addBook({
        title: 'ACCOUNT ISOLATION A',
        author: 'LibriQ',
        status: 'reading',
        currentPage: 12,
        pageCount: 240,
      });
      window.LibriqStorage.saveProfile({ name: 'Alice Account', theme: 'light' });
      window.LibriqStorage.saveGoals({ yearly: 42, year: new Date().getFullYear() });
      window.LibriqStorage.saveStreak({ current: 5, longest: 5, lastRead: new Date().toISOString() });
      window.LibriqStorage.addActivityEvent(window.LibriqStorage.buildActivityEvent('note_saved', book, { marker: 'user-a-activity' }, 'manual'));
      return book.id;
    });
    await until('the first account being saved', async () => (await remoteBooks('isolation-user-a')).some(book => book.id === isolationBookId) && await allSent(pageIsolation));
    assert.equal(await hasBook(pageIsolation, isolationBookId), true);

    await pageIsolation.evaluate(async () => {
      await window.LibriqFirebase.signOut();
    });
    await delay(1000);
    assert.equal(await pageIsolation.evaluate(() => window.LibriqNavigation.currentPage), 'session');

    await signInExistingPage(pageIsolation, 'isolation-user-b', 'isolation-b@example.com');
    await delay(3000);
    const userBState = await pageIsolation.evaluate(() => ({
      books: window.LibriqE2E.getBooks().length,
      profile: window.LibriqStorage.getProfile(),
      goals: window.LibriqStorage.getGoals(),
      streak: window.LibriqStorage.getStreak(),
      activity: window.LibriqStorage.getActivityLog(),
      stats: window.LibriqStorage.getStats(),
    }));
    assert.equal(userBState.books, 0);
    assert.equal(userBState.profile.name, 'Reader');
    assert.equal(userBState.goals.yearly, 12);
    assert.equal(userBState.streak.current, 0);
    assert.equal(userBState.activity.length, 0);
    assert.equal(userBState.stats.total, 0);
    assert.equal(await pageIsolation.evaluate((id) => window.LibriqE2E.getBooks().some((book) => book.id === id), isolationBookId), false);
    const userBRemote = await fetch(`http://127.0.0.1:${port}/__libriq_test_api/collection?path=${encodeURIComponent('users/isolation-user-b/sync/v1/books')}`).then(res => res.json());
    assert.equal(userBRemote.some((book) => book.id === isolationBookId), false);

    await pageIsolation.evaluate(async () => {
      await window.LibriqFirebase.signOut();
    });
    await signInExistingPage(pageIsolation, 'isolation-user-a', 'isolation-a@example.com');
    await until('the first account coming back', () => hasBook(pageIsolation, isolationBookId));
    await until('it syncing again', () => allSent(pageIsolation));
    const userARestored = await pageIsolation.evaluate(() => ({
      profile: window.LibriqStorage.getProfile(),
      goals: window.LibriqStorage.getGoals(),
      streak: window.LibriqStorage.getStreak(),
      activity: window.LibriqStorage.getActivityLog(),
    }));
    assert.equal(userARestored.profile.name, 'Alice Account');
    assert.equal(userARestored.goals.yearly, 42);
    assert.equal(userARestored.streak.current, 5);
    assert.equal(userARestored.activity.some((event) => event.payload?.marker === 'user-a-activity'), true);

    await pageIsolation.reload({ waitUntil: 'domcontentloaded' });
    await delay(2500);
    const signedInTrace = await pageIsolation.evaluate(() => window.__libriqBootTrace || []);
    assert.equal(signedInTrace.some((entry) => entry.text.includes('Sign in to LibriQ')), false);
    assert.equal(await pageIsolation.evaluate(() => window.LibriqNavigation.currentPage), 'dashboard');

    await pageIsolation.evaluate(async () => {
      await window.LibriqFirebase.signOut();
    });
    await pageIsolation.reload({ waitUntil: 'domcontentloaded' });
    await delay(2500);
    const signedOutTrace = await pageIsolation.evaluate(() => window.__libriqBootTrace || []);
    assert.equal(signedOutTrace.some((entry) => entry.text.includes('Dashboard')), false);
    assert.equal(signedOutTrace.some((entry) => entry.sidebarVisible), false);
    assert.equal(signedOutTrace.some((entry) => entry.text.includes('My Library')), false);
    assert.equal(await pageIsolation.evaluate(() => window.LibriqNavigation.currentPage), 'session');
    await pageIsolation.close();
    await contextIsolation.close();

    const deletionContext = await browser.newContext();
    contexts.push(deletionContext);
    const deletionPage = await setupPage(deletionContext, 'deletion-user', 'delete@example.com');
    const deletionBookId = await deletionPage.evaluate(() => window.LibriqE2E.addBook({
      title: 'DELETE ME',
      author: 'LibriQ',
      status: 'reading',
    }).id);
    await until('the book to delete reaching the server', async () => (await remoteBooks('deletion-user')).some(book => book.id === deletionBookId) && await allSent(deletionPage));
    await deletionPage.evaluate(async ({ bookId, portValue }) => {
      await fetch(`http://127.0.0.1:${portValue}/__libriq_test_api/doc?path=${encodeURIComponent('users/deletion-user/backups/current')}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: { app: 'LibriQ', data: { books: [{ id: bookId }], activity: [] } } }),
      });
    }, { bookId: deletionBookId, portValue: port });
    await deletionPage.evaluate(async () => {
      await window.LibriqSyncBeta.detachForAccountSwitch('test-delete-library');
      await window.LibriqFirebase.deleteCurrentUserLibraryData();
      window.LibriqStorage.clearAccountScopedData(window.LibriqFirebase.getCurrentUser().uid, { keys: ['BOOKS', 'ACTIVITY', 'STREAK', 'GOALS', 'BACKUP', 'CLOUD_BACKUP', 'SYNC_META', 'SYNC_TOMBSTONES'] });
    });
    await delay(2500);
    assert.equal(await deletionPage.evaluate(() => window.LibriqE2E.getBooks().length), 0);
    assert.equal(await deletionPage.evaluate(() => Boolean(window.LibriqFirebase.getCurrentUser())), true);
    const deletedLibraryRemote = await fetch(`http://127.0.0.1:${port}/__libriq_test_api/collection?path=${encodeURIComponent('users/deletion-user/sync/v1/books')}`).then(res => res.json());
    assert.equal(deletedLibraryRemote.length, 0);
    const deletedBackupRemote = await fetch(`http://127.0.0.1:${port}/__libriq_test_api/doc?path=${encodeURIComponent('users/deletion-user/backups/current')}`).then(res => res.json());
    assert.equal(deletedBackupRemote, null);
    await deletionPage.reload({ waitUntil: 'domcontentloaded' });
    await delay(2500);
    assert.equal(await deletionPage.evaluate(() => window.LibriqE2E.getBooks().length), 0);
    await deletionPage.evaluate(async () => {
      await window.LibriqSyncBeta.detachForAccountSwitch('test-delete-account');
      await window.LibriqFirebase.deleteCurrentUserAccount();
    });
    await delay(2500);
    assert.equal(await deletionPage.evaluate(() => Boolean(window.LibriqFirebase.getCurrentUser())), false);
    assert.equal(await deletionPage.evaluate(() => window.LibriqNavigation.currentPage), 'session');
    const deletedAccountRemote = await fetch(`http://127.0.0.1:${port}/__libriq_test_api/collection?path=${encodeURIComponent('users/deletion-user/sync/v1/books')}`).then(res => res.json());
    assert.equal(deletedAccountRemote.length, 0);
    await deletionPage.close();
    await deletionContext.close();

    phase(testName, 'all sync, isolation, tombstone, and deletion assertions complete');
    console.log('sync e2e ok');
  } finally {
    await closePlaywright(browser, contexts, { testName });
    await stopE2EServer(server, { testName });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
