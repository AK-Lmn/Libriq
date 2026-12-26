// Two devices, one account, one of them offline for a while: what each changed is kept.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { closePlaywright, startE2EServer, stopE2EServer, waitForAppReady, waitForServer } from './e2e-test-utils.mjs';

const testName = 'sync-offline-edits';
const quote = (id, text = id) => ({ id, text, createdAt: '2026-01-05T00:00:00.000Z', updatedAt: '2026-01-05T00:00:00.000Z' });
const BOOK = { title: 'Start', author: 'Reader', status: 'reading', pageCount: 300, currentPage: 10, description: 'About it.', tags: ['old'], quotes: [quote('q1'), quote('q2')] };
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

  const remove = (page, id) => page.evaluate(id => window.LibriqStorage.removeBook(id), id);
  const offline = async (page, off) => page.context().setOffline(off);
  const pick = b => ({ title: b.title, rating: b.rating, currentPage: b.currentPage, tags: [...b.tags].sort(), quotes: b.quotes.map(q => q.id).sort() });

  const [id, clash, doomed, rescued] = [await add(phone, BOOK), await add(phone, { ...BOOK, title: 'Clash' }), await add(phone, { ...BOOK, title: 'Doomed' }), await add(phone, { ...BOOK, title: 'Rescued' })];
  await Promise.all([[id, 'Start'], [clash, 'Clash'], [doomed, 'Doomed'], [rescued, 'Rescued']].map(([key, title]) => has(laptop, key, title)));
  await sent(phone);

  // The phone goes offline. The laptop edits first, then the phone, which has the later date.
  await offline(phone, true);
  await phone.waitForFunction(() => !navigator.onLine);
  await phone.evaluate(() => window.LibriqSyncBeta.refresh()); // Playwright leaves the open stream running
  await remove(phone, doomed);
  await remove(phone, rescued);
  await update(laptop, id, { title: 'Laptop title', currentPage: 120, tags: ['old', 'laptop'], quotes: [quote('laptop'), quote('q2')] });
  await update(laptop, clash, { title: 'Laptop first' });
  await update(laptop, rescued, { title: 'Edited after' });
  await laptop.waitForFunction(() => window.LibriqSyncDebug.status().pending);
  await sent(laptop);
  assert.equal((await book(phone, id)).title, 'Start', 'the phone has not heard of it');
  await update(phone, id, { rating: 5, tags: ['old', 'phone'], quotes: [quote('phone'), quote('q1'), quote('q2')] });
  await update(phone, clash, { title: 'Phone last' });
  await phone.waitForTimeout(1500); // past the upload delay: nothing may be queued to go out stale
  assert.equal(await phone.evaluate(() => window.LibriqSyncDebug.status().pending), true, 'the phone knows it has changes to send');

  await offline(phone, false);
  await phone.waitForFunction(id => window.LibriqStorage.getBookById(id)?.title === 'Laptop title', id);
  await laptop.waitForFunction(id => window.LibriqStorage.getBookById(id)?.rating === 5, id);
  await sent(phone);
  await sent(laptop);
  const want = { title: 'Laptop title', rating: 5, currentPage: 120, tags: ['laptop', 'old', 'phone'], quotes: ['laptop', 'phone', 'q2'] };
  for (const [where, copy] of [['phone', await book(phone, id)], ['laptop', await book(laptop, id)], ['cloud', await cloud(id)]]) assert.deepEqual(pick(copy), want, `on the ${where}`);

  await has(laptop, clash, 'Phone last'); // the same detail on both: the later edit
  await laptop.waitForFunction(id => !window.LibriqStorage.getBookById(id), doomed); // deleted offline
  await has(phone, rescued, 'Edited after'); // deleted offline, then edited elsewhere
  assert.equal((await book(laptop, rescued)).title, 'Edited after');

  // Things have settled: no device keeps re-sending books.
  const stamp = async () => JSON.stringify((await Promise.all([id, clash, rescued].map(cloud))).map(b => [b.updatedAt, b.deviceId]));
  const before = await stamp();
  await phone.waitForTimeout(3000);
  assert.equal(await stamp(), before, 'the cloud is left alone');
  assert.deepEqual([(await phone.evaluate(() => window.LibriqSyncDebug.status().pending)), (await laptop.evaluate(() => window.LibriqSyncDebug.status().pending))], [false, false]);
  console.log(`${testName}: ok`);
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
