// Book details: the main button is on the first screen, there is one way back and it
// stays in reach while the page scrolls, nothing is counted before there is something
// to count, and Remove offers an Undo.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'book-details-polish-browser';
let baseUrl;
const server = startE2EServer({ testName });

let browser;
try {
  baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch({ headless: true });
  for (const [theme, width, height] of [['dark', 1280, 800], ['light', 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page, { testName });
    const id = await page.evaluate(t => {
      window.LibriqE2E.seedAuth('details', 'details@example.test', 'Details');
      window.LibriqE2E.enableAccountMode();
      window.LibriqSyncBeta.setEnabled(false);
      document.documentElement.dataset.theme = t;
      const book = window.LibriqE2E.addBook({ title: 'Undo Me', author: 'Someone', status: 'reading', pageCount: 300, currentPage: 40,
        description: 'A long description. '.repeat(80), notes: 'My notes' });
      window.LibriqNavigation.goTo('library');
      window.Library.showDetailsModal(book.id);
      return book.id;
    }, theme);
    const modal = page.locator('#bookDetailsModal');
    await modal.waitFor({ state: 'visible' });

    // One way to close.
    assert.equal(await modal.locator('.book-details-back').count(), 0, `${theme}: no redundant Back button`);
    assert.equal(await modal.locator('.modal-close').count(), 1);

    // It says where it goes.
    assert.equal((await modal.locator('.modal-close').textContent()).trim(), 'Library');

    // No quotes, no counter.
    assert.equal(await modal.locator('#bookQuotesCount').textContent(), '');

    const inView = selector => page.locator(selector).evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    assert.ok(await inView('#bookDetailsPrimaryBtn'), `${theme}: the main button is on the first screen`);
    await modal.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await inView('#bookDetailsModal .modal-close'), `${theme}: the way back stays in reach`);
    // On a phone the page slides under a bar as wide as the screen, never under a box over the words.
    if (width < 1100) {
      const bar = () => modal.locator('.modal-header').evaluate(el => {
        const style = getComputedStyle(el, '::before');
        return { opacity: style.opacity, width: parseFloat(style.width), height: parseFloat(style.height), box: getComputedStyle(el.querySelector('.modal-close')).backgroundColor };
      });
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#bookDetailsModal .modal-header'), '::before').opacity === '1');
      const under = await bar();
      assert.ok(under.width >= width - 20 && under.height >= 50, `the bar is as wide as the page: ${JSON.stringify(under)}`);
      assert.equal(under.box, 'rgba(0, 0, 0, 0)', 'no box of its own');
      await page.screenshot({ path: `artifacts/ux/details-${theme}-${width}-scrolled.png` });
      await modal.evaluate(el => { el.scrollTop = 0; });
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#bookDetailsModal .modal-header'), '::before').opacity === '0');
    }
    await modal.evaluate(el => { el.scrollTop = 0; });

    // Writing your first quote, "None yet" steps aside, and comes back if you cancel.
    const none = modal.locator('.quote-empty-state');
    assert.equal(await none.isVisible(), true);
    await page.locator('#addBookQuoteBtn').click();
    assert.equal(await none.isVisible(), false, 'not while you write one');
    await page.screenshot({ path: `artifacts/ux/details-${theme}-${width}-quote.png` });
    await page.locator('#cancelBookQuoteBtn').click();
    assert.equal(await none.isVisible(), true);

    // Starred here, the page fills in its own stars and keeps a note you are writing.
    await page.locator('#bookNotesTextarea').fill('My notes, longer');
    await page.getByRole('button', { name: 'Rate 4 out of 5' }).click();
    assert.equal(await modal.locator('.star.filled').count(), 4);
    assert.equal(await page.locator('#bookNotesTextarea').inputValue(), 'My notes, longer');

    // Removing offers Undo.
    const remove = page.locator('#removeBookBtn');
    await page.screenshot({ path: `artifacts/ux/details-${theme}-${width}.png` });
    await remove.click();
    await page.locator('#actionConfirmationAccept').click();
    await page.waitForFunction(bookId => !window.LibriqStorage.getBookById(bookId), id);
    const undo = page.locator('#toastContainer button', { hasText: 'Undo' });
    await undo.waitFor();
    await undo.click();
    await page.waitForFunction(bookId => Boolean(window.LibriqStorage.getBookById(bookId)), id);
    const restored = await page.evaluate(bookId => window.LibriqStorage.getBookById(bookId), id);
    assert.equal(restored.title, 'Undo Me');
    assert.equal(restored.currentPage, 40, 'progress kept');
    assert.equal(restored.notes, 'My notes, longer', 'notes kept, the unsaved change too');
    assert.deepEqual(errors, []);
    await page.close();
  }
  // Start a book you wanted to read: it moves to the other shelf without leaving the page.
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page, { testName });
    const id = await page.evaluate(() => {
      window.LibriqE2E.seedAuth('details', 'details@example.test', 'Details');
      window.LibriqE2E.enableAccountMode();
      window.LibriqSyncBeta.setEnabled(false);
      const book = window.LibriqE2E.addBook({ title: 'Next Up', author: 'Someone', status: 'wishlist', pageCount: 300, description: 'Short.' });
      window.LibriqNavigation.goTo('dashboard');
      window.Library.showDetailsModal(book.id);
      return book.id;
    });
    const shelf = page.locator('#bookDetailsModal .book-details-shelf > span');
    assert.equal((await shelf.textContent()).trim(), 'Want to read');
    assert.equal((await page.locator('#bookDetailsModal .modal-close').textContent()).trim(), 'Home');
    // The phone's status bar keeps this page's color when the page behind it redraws.
    const bar = () => page.evaluate(() => [document.querySelector('meta[name="theme-color"]').content, document.querySelector('#bookDetailsModal').style.getPropertyValue('--room-dark-wall')]);
    assert.equal(new Set(await bar()).size, 1);
    await page.locator('#bookDetailsFavorite').click();
    assert.equal(new Set(await bar()).size, 1, `after the heart: ${await bar()}`);
    await page.getByRole('button', { name: 'Start reading', exact: true }).last().click();
    assert.equal((await shelf.textContent()).trim(), 'Reading now');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'bookDetailsPrimaryBtn');
    await page.locator('#bookDetailsFinishBtn').click();
    assert.equal((await shelf.textContent()).trim(), 'Finished');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.rating), '1', 'next, your stars');
    assert.equal(await page.evaluate(bookId => window.LibriqStorage.getBookById(bookId).status, id), 'finished');
    assert.equal(new Set(await bar()).size, 1, `after moving shelves: ${await bar()}`);
    await page.locator('#bookDetailsModal .modal-close').click();
    const back = await page.evaluate(() => [document.querySelector('meta[name="theme-color"]').content, document.body.style.getPropertyValue('--room-dark-wall')]);
    assert.equal(back[0], back[1], 'and Home gets its own back');
    await page.close();
  }
  console.log('Book details polish browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
