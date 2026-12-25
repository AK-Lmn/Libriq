// Phase 3 in a real page: the book on the details page is turnable, its thickness follows the
// page count and its page edge follows progress; a Goodreads import lands on the shelf.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright';

const root = path.resolve('frontend');
const output = process.env.LIBRIQ_BOOK3D_DETAILS_ARTIFACTS || path.resolve('artifacts/book3d-details');
await fs.mkdir(output, { recursive: true });

const index = await fs.readFile(path.join(root, 'index.html'), 'utf8');
const styles = [...index.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)].map(match => match[0]).join('\n');
const fixture = `<!doctype html><html lang="en" data-theme="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}<link rel="stylesheet" href="css/features/book-details.css"></head><body>
  <main id="mainContent"></main>
  <div class="modal-overlay" id="bookDetailsModal" role="dialog" aria-modal="true" aria-labelledby="bookDetailsModalTitle" hidden>
    <div class="modal modal--sheet book-details-modal"><div class="modal-header"><h2 class="modal-title" id="bookDetailsModalTitle">Book Details</h2><button class="modal-close" aria-label="Close">Close</button></div><div class="modal-body" id="bookDetailsBody"></div></div>
  </div><script type="module">
  import {createBookDetailsPage} from './js/features/bookDetails/bookDetailsPage.js';
  import {createLibraryPage} from './js/features/library/libraryPage.js';
  import {Utils} from './js/utils.js';
  import {LIBRIQ} from './js/data.js';
  let book;
  const storage = {getBookById: () => book, updateBook: (id, updates) => Object.assign(book, updates), removeBook: () => true};
  const details = createBookDetailsPage({storage, utils: {...Utils, toast: () => {}}, constants: LIBRIQ,
    bookApi: {getSourceLabels: () => [], normalizeSource: value => value}, confirmAction: () => true,
    actions: {getMetadataQuality: () => ({className:'verified', label:'Metadata verified'}), parseShelfInput: value => value.split(','),
      showProgressModal: () => {}, setStatus: () => {}, setRating: () => {}, refreshMetadata: async () => ({status:'no-new'}), toggleFavorite: () => book}});
  window.showBook = data => { book = structuredClone(data); details.render(book.id); return document.fonts.ready; };
  window.closeBook = () => details.close();

  const memory = new Map();
  const stateStorage = {getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value))};
  let shelfBooks = [];
  const libraryPage = createLibraryPage({storage: {getBooks: () => shelfBooks}, library: {renderBookCard: () => document.createElement('div')},
    utils: Utils, constants: LIBRIQ, actions: {stateStorage, showBookDetails: () => {}}});
  window.importToShelf = (books, notice) => {
    shelfBooks = books;
    stateStorage.setItem('libriq_library_view', 'grid');
    stateStorage.setItem('libriq_library_query', 'zzz');
    libraryPage.openShelf({notice});
    libraryPage({root: document.getElementById('mainContent')});
  };
  window.rerenderLibrary = () => libraryPage({root: document.getElementById('mainContent')});
  window.fixtureReady = true;
  </script></body></html>`;

const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(fixture); return; }
    // A cover that is taller than the usual 2:3, like many real paperbacks.
    if (pathname === '/tall-cover.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="500"><rect width="300" height="500" fill="#b33"/></svg>'); return; }
    const file = path.resolve(root, `.${pathname}`);
    if (!file.startsWith(`${root}${path.sep}`)) throw new Error('Invalid fixture path');
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(await fs.readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const base = { id: 'b3d', title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', rating: null, tags: [], genres: [], quotes: [] };
const reading = (pageCount, currentPage) => ({ ...base, status: 'reading', pageCount, currentPage });
const errors = [];
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(baseUrl);
  await page.waitForFunction(() => window.fixtureReady);
  const show = async data => { await page.evaluate(d => window.showBook(d), data); await page.waitForTimeout(450); };
  const slider = page.locator('#bookDetailsBook');
  const value = async () => Number(await slider.getAttribute('aria-valuenow'));
  const faceWidths = () => page.evaluate(() => {
    const w = s => document.querySelector(`#bookDetailsBook ${s}`).getBoundingClientRect().width;
    return { front: w('.b3d-front'), spine: w('.b3d-spine'), pages: w('.b3d-pages') };
  });

  // The slider and its box.
  await show(reading(300, 150));
  assert.equal(await slider.getAttribute('role'), 'slider');
  assert.equal(await slider.getAttribute('tabindex'), '0');
  assert.equal(await slider.getAttribute('aria-label'), 'Turn the book');
  assert.equal(await value(), -22);
  assert.equal(await slider.getAttribute('aria-valuetext'), 'Showing the cover');
  const box = await slider.evaluate(el => ({ w: el.offsetWidth, h: el.offsetHeight, touch: getComputedStyle(el).touchAction }));
  assert.deepEqual(box, { w: 184, h: 276, touch: 'pan-y' });
  assert.equal(await page.locator('#bookDetailsBook .b3d-spine-title').textContent(), base.title, 'the spine carries the title');
  assert.equal(await page.locator('#bookDetailsBook .b3d-front img, #bookDetailsBook .b3d-front .book-cover-placeholder').count(), 1, 'the cover is the front face');

  // Thickness follows the page count.
  const depth = async pages => { await show(reading(pages, 0)); return page.locator('#bookDetailsBook .b3d-pages').evaluate(el => el.offsetWidth); };
  const thin = await depth(100);
  const thick = await depth(900);
  assert.ok(thick > thin * 3, `900 pages (${thick}px) is far thicker than 100 pages (${thin}px)`);

  // The page edge follows progress: none, half, all.
  const shots = {};
  for (const [name, data] of [['0', reading(300, 0)], ['50', reading(300, 150)], ['100', { ...base, status: 'finished', pageCount: 300 }]]) {
    await show(data);
    const read = await page.locator('#bookDetailsBook .book-3d').evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--b3d-read')));
    shots[name] = read;
    await slider.focus();
    await page.keyboard.press('PageDown'); // -67deg: the page edge and part of the cover
    await page.waitForTimeout(450);
    await slider.screenshot({ path: path.join(output, `page-edge-${name}.png`) });
  }
  assert.deepEqual(shots, { 0: 0, 50: 0.5, 100: 1 });

  // Keyboard: arrows step, Page keys jump, Home resets, and the value text follows.
  await show(reading(300, 150));
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  assert.equal(await value(), 8);
  for (let i = 0; i < 2; i++) await page.keyboard.press('PageDown');
  assert.equal(await value(), -82);
  assert.equal(await slider.getAttribute('aria-valuetext'), 'Showing the page edge, 50% read');
  await page.waitForTimeout(450);
  let faces = await faceWidths();
  assert.ok(faces.pages > faces.front, `turned to the page edge, it faces you (${JSON.stringify(faces)})`);
  await page.keyboard.press('Home');
  assert.equal(await value(), -22);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'bookDetailsBook', 'the keys do not move focus');

  // Drag: 224px to the right is 112 degrees, from the cover round to the spine. It stays there
  // while the pointer is still over the book (no hover snap-back).
  await page.waitForTimeout(450);
  const rect = await slider.boundingBox();
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(cx + i * 28, cy);
  assert.equal(await slider.evaluate(el => el.classList.contains('is-turning')), true);
  await page.mouse.up();
  assert.equal(await value(), 90);
  assert.equal(await slider.getAttribute('aria-valuetext'), 'Showing the spine');
  await page.mouse.move(cx, cy);
  await page.waitForTimeout(500);
  faces = await faceWidths();
  assert.ok(faces.spine > faces.front, `after the drag the spine faces you, even with the pointer on the book (${JSON.stringify(faces)})`);
  assert.equal(await slider.evaluate(el => el.classList.contains('is-turning')), false);
  await slider.screenshot({ path: path.join(output, 'spine.png') });

  // A cover that is not 2:3 is shown whole: the book takes the cover's shape inside the same box.
  await show({ ...reading(300, 150), coverUrl: 'tall-cover.svg' });
  const front = await page.locator('#bookDetailsBook .book-3d').evaluate(el => el.offsetWidth / el.offsetHeight);
  assert.ok(Math.abs(front - 0.6) < 0.01, `the book takes the cover's 3:5 shape, got ${front}`);
  assert.deepEqual(await slider.evaluate(el => [el.offsetWidth, el.offsetHeight]), [184, 276]);

  // Light theme and a phone: the details page still fits.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await show(reading(480, 200));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no sideways scroll at 390px');
  // On a phone the pinned actions stay compact, and every one is still a thumb-sized target.
  const bar = await page.locator('#bookDetailsFooter').evaluate(el => ({ height: el.offsetHeight, buttons: [...el.querySelectorAll('.btn')].map(b => ({ h: b.offsetHeight, clipped: b.scrollWidth > b.clientWidth })) }));
  assert.ok(bar.height <= 160, `the action bar takes at most two short rows, got ${bar.height}px`);
  assert.ok(bar.buttons.every(b => b.h >= 44 && !b.clipped), JSON.stringify(bar.buttons));
  await page.locator('#bookDetailsFooter').screenshot({ path: path.join(output, 'phone-actions.png') });
  // A finished book has three actions: they share one row (none is stretched across it).
  await show({ ...base, status: 'finished', pageCount: 300 });
  const oneRow = await page.locator('#bookDetailsFooter').evaluate(el => ({ height: el.offsetHeight }));
  assert.ok(oneRow.height <= 90, `three actions sit in one row (bar ${oneRow.height}px)`);
  await show(reading(480, 200));
  await page.locator('#bookDetailsModal .book-details-hero').screenshot({ path: path.join(output, 'phone-light.png') });

  // Reduced motion: turning has no animation.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await show(reading(300, 150));
  const duration = await page.locator('#bookDetailsBook .book-3d-object').evaluate(el => parseFloat(getComputedStyle(el).transitionDuration));
  assert.ok(duration <= 0.001, `no turning animation under reduced motion, got ${duration}s`);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // A Goodreads import lands on the shelf with the ready line, once.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => { window.closeBook(); document.documentElement.dataset.theme = 'dark'; });
  const imported = Array.from({ length: 12 }, (_, i) => ({ id: `gr-${i}`, title: `Imported ${i + 1}`, author: 'Someone', status: ['finished', 'reading', 'wishlist'][i % 3], pageCount: 150 + i * 40, currentPage: 40, dateAdded: '2026-12-01' }));
  await page.evaluate(books => window.importToShelf(books, 'Your shelf is ready: 12 books added from Goodreads.'), imported);
  await page.evaluate(() => document.fonts.ready);
  const landed = await page.evaluate(() => ({
    shelfMode: document.getElementById('libraryGrid')?.classList.contains('books-shelf-mode'),
    spines: document.querySelectorAll('#libraryGrid .book-spine').length,
    note: document.getElementById('libraryReadyNote')?.textContent.trim(),
    role: document.getElementById('libraryReadyNote')?.getAttribute('role'),
    focused: document.activeElement?.id,
    query: document.getElementById('librarySearchInput')?.value,
    shelfButtonActive: document.querySelector('[data-action="set-library-view"][data-view="shelf"]')?.classList.contains('active'),
  }));
  assert.deepEqual(landed, { shelfMode: true, spines: 12, note: 'Your shelf is ready: 12 books added from Goodreads.', role: 'status', focused: 'libraryReadyNote', query: '', shelfButtonActive: true });
  await page.screenshot({ path: path.join(output, 'shelf-ready.png') });
  await page.evaluate(() => window.rerenderLibrary());
  assert.equal(await page.locator('#libraryReadyNote').count(), 0, 'the ready line shows once');

  assert.deepEqual(errors, []);
  console.log('Book 3D details browser test passed');
} finally {
  await browser?.close().catch(() => {});
  server.close();
}
