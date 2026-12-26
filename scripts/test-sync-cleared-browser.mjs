// Two devices, one account: what you empty on one is emptied on the other, and the other's next
// upload does not bring it back. That goes for the last quote too. An old app version can't wipe
// notes or quotes.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { closePlaywright, startE2EServer, stopE2EServer, waitForAppReady, waitForServer } from './e2e-test-utils.mjs';

const testName = 'sync-cleared';
const FULL = {
  title: 'Full', author: 'Reader', status: 'finished', pageCount: 300, currentPage: 300, rating: 4,
  description: 'About it.', coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg', genres: ['Myth'], publisher: 'Press', publishYear: 2001,
  dateStarted: '2026-01-02T12:00:00.000Z', dateFinished: '2026-02-03T12:00:00.000Z', notes: 'Mine', notesUpdatedAt: '2026-02-03T12:00:00.000Z',
  quotes: [{ id: 'q1', text: 'A line.', createdAt: '2026-01-05T00:00:00.000Z' }],
};
const server = startE2EServer({ testName });
let browser;
try {
  const origin = await waitForServer(server, { testName });
  browser = await chromium.launch();
  const device = async () => {
    const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
    page.setDefaultTimeout(15000);
    await page.route(url => url.origin !== origin, route => route.abort());
    await page.goto(`${origin}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page, { testName });
    await page.evaluate(() => {
      window.LibriqE2E.seedAuth('reader', 'reader@example.test', 'reader');
      window.LibriqE2E.enableAccountMode();
      window.dispatchEvent(new CustomEvent('libriq:auth-changed', { detail: window.LibriqFirebase.getState() }));
      window.LibriqNavigation.goTo('settings');
      window.LibriqSyncBeta.maybeAutoEnable('e2e');
    });
    await page.waitForFunction(() => window.LibriqSyncDebug?.status?.().attached);
    return page;
  };
  const [phone, laptop] = await Promise.all([device(), device()]);
  const book = (page, id) => page.evaluate(id => window.LibriqStorage.getBookById(id), id);
  const update = (page, id, patch) => page.evaluate(([id, patch]) => window.LibriqStorage.updateBook(id, patch), [id, patch]);
  const has = (page, id, title) => page.waitForFunction(([id, title]) => window.LibriqStorage.getBookById(id)?.title === title, [id, title]);
  const sent = page => page.waitForFunction(() => !window.LibriqSyncDebug.status().pending);
  const cloud = async id => (await (await fetch(`${origin}/__libriq_test_api/collection?path=${encodeURIComponent('users/reader/sync/v1/books')}`)).json()).find(b => b.id === id);
  const add = async (page, data) => page.evaluate(data => window.LibriqE2E.addBook(data).id, data);

  const id = await add(phone, FULL);
  const other = await add(phone, { title: 'Other', author: 'Reader', status: 'reading', pageCount: 100 });
  await Promise.all([has(laptop, id, 'Full'), has(laptop, other, 'Other')]);
  await sent(phone);

  // The phone empties the book.
  await update(phone, id, {
    title: 'Emptied', status: 'reading', currentPage: 10, rating: null, description: null, shortDescription: null, descriptionCleared: true, coverUrl: null, genres: [], subjects: [],
    publisher: null, publishYear: null, dateStarted: null, dateFinished: null, notes: '', notesUpdatedAt: new Date().toISOString(),
  });
  await has(laptop, id, 'Emptied');
  // An empty year is stored as 0 in the cloud, and read as none.
  const check = (copy, where) => assert.deepEqual(
    [copy.rating, copy.description, copy.coverUrl, copy.genres, copy.publisher, copy.publishYear, copy.dateStarted, copy.dateFinished, copy.notes].map(v => (!v || (Array.isArray(v) && !v.length) ? null : v)),
    Array(9).fill(null), where);
  check(await book(laptop, id), 'on the laptop');
  assert.equal((await book(laptop, id)).descriptionCleared, true, 'and the laptop does not look a description up');

  // The laptop's next upload leaves it empty.
  await sent(phone);
  await update(laptop, other, { title: 'Other, changed' });
  await has(phone, other, 'Other, changed');
  await sent(laptop);
  check(await cloud(id), 'in the cloud');
  check(await book(phone, id), 'on the phone');
  assert.equal((await book(laptop, id)).quotes.length, 1, 'quotes are untouched');

  // The last quote, deleted on the phone, goes everywhere and stays gone.
  await update(phone, id, { title: 'No quotes', quotes: [] });
  await has(laptop, id, 'No quotes');
  assert.deepEqual((await book(laptop, id)).quotes, [], 'the last quote is deleted on the laptop');
  await sent(phone);
  await update(laptop, id, { title: 'Still none' });
  await has(phone, id, 'Still none');
  await sent(laptop);
  assert.deepEqual([(await cloud(id)).quotes, (await book(phone, id)).quotes], [[], []], 'and does not come back');

  // An older app version, holding a copy without your note and quotes, does not wipe them.
  const kept = await add(phone, { ...FULL, title: 'Kept' });
  await has(laptop, kept, 'Kept');
  await sent(phone);
  const { appVersion, ...copy } = await cloud(kept);
  assert.match(appVersion, /\+merged$/);
  await fetch(`${origin}/__libriq_test_api/doc?path=${encodeURIComponent(`users/reader/sync/v1/books/${kept}`)}`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: { ...copy, appVersion: '4.8.4', title: 'Old copy', notes: '', notesUpdatedAt: null, quotes: [], updatedAt: new Date().toISOString() } }),
  });
  await has(phone, kept, 'Old copy');
  const safe = await book(phone, kept);
  assert.deepEqual([safe.notes, safe.quotes.length], ['Mine', 1]);
  console.log(`${testName}: ok`);
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
