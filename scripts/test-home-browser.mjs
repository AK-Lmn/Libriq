// Home in a real browser: the book you are reading stands on a shelf, the wall takes its
// colour from the cover, you swipe between the books you are reading, and you update your
// page in place. Checked on a phone, a small phone and a desktop, in both themes.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'home-browser';
const server = startE2EServer({ testName });
const COVERS = { 1: ['#c4511f', 330, 500], 2: ['#1d6f86', 360, 500], 3: ['#f4f1e8', 330, 500], 4: ['#5b2a86', 330, 500] };
const LONG = 'The Extraordinarily Long and Winding Title of a Book That Goes On for Several Lines and Then Some More, Volume Two';
let browser;
let baseUrl;

async function open({ width, height, theme = 'dark', books = [], reducedMotion = 'reduce', mobile = width < 769 }) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, reducedMotion, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  const sampled = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://covers.openlibrary.org/**', route => {
    const url = route.request().url();
    if (/-S\.jpg/.test(url)) sampled.push(url);
    const [color, w, h] = COVERS[/id\/(\d+)-/.exec(url)?.[1]] || COVERS[1];
    route.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${color}"/></svg>` });
  });
  await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
  await waitForAppReady(page, { testName });
  const ids = await page.evaluate(({ books, theme }) => {
    window.LibriqE2E.seedAuth('home', 'home@example.test', 'Home');
    window.LibriqE2E.enableAccountMode();
    window.LibriqSyncBeta.setEnabled(false);
    document.documentElement.dataset.theme = theme;
    const added = books.map(book => window.LibriqE2E.addBook(book).id);
    // Some history, so the wall has something to say.
    books.forEach((book, i) => { if (book.status === 'reading' && book.currentPage) window.Library.updateProgress(added[i], book.currentPage + 1); });
    books.forEach((book, i) => { if (book.status === 'reading' && book.currentPage) window.LibriqStorage.updateBook(added[i], { currentPage: book.currentPage }); });
    window.LibriqNavigation.goTo('dashboard');
    return added;
  }, { books, theme });
  await page.waitForSelector('#dashboardPage .home-stage');
  await page.evaluate(() => document.fonts.ready);
  return { context, page, errors, ids, sampled };
}

const cover = n => `https://covers.openlibrary.org/b/id/${n}-L.jpg`;
const reading = [
  { title: 'Older Read', author: 'B. Writer', status: 'reading', pageCount: 300, currentPage: 30, coverUrl: cover(2) },
  { title: 'Current Read', author: 'A. Writer', status: 'reading', pageCount: 400, currentPage: 100, coverUrl: cover(1) },
];
const shelf = Array.from({ length: 14 }, (_, i) => ({ title: `Shelf Book ${i}`, author: 'C. Writer', status: i % 2 ? 'finished' : 'wishlist', genres: [i % 3 ? 'Fantasy' : 'Historical fiction'], pageCount: 120 + i * 60, coverUrl: cover(3 + (i % 2)) }));

const text = page => page.evaluate(() => document.querySelector('#homePanel').innerText);
const stored = (page, id) => page.evaluate(bookId => window.LibriqStorage.getBookById(bookId), id);
const makeFront = (page, id) => page.evaluate(bookId => document.querySelector(`.home-book[data-book-id="${bookId}"][data-action="front-book"]`)?.click(), id);

// Every piece of text on Home against the colour actually behind it.
const contrastFailures = page => page.evaluate(() => {
  const rgba = color => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = color; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = rgb => rgb.slice(0, 3).map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const out = [];
  for (const el of document.querySelectorAll('#dashboardPage *, .mobile-topbar *, #mobileBottomNav *')) {
    if (el.closest('.book-3d, .sr-only, [aria-hidden="true"]:not(.home-spine *)') || !el.getClientRects().length) continue;
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && el.tagName !== 'INPUT') continue;
    if (el.type === 'range' || getComputedStyle(el).visibility === 'hidden') continue;
    let back = null;
    for (let node = el; node && !back; node = node.parentElement) { const c = rgba(getComputedStyle(node).backgroundColor); if (c[3] > 0.95) back = c; }
    const [low, high] = [lum(rgba(getComputedStyle(el).color)), lum(back)].sort((a, b) => a - b);
    const ratio = (high + 0.05) / (low + 0.05);
    if (ratio < 4.5) out.push(`${el.className || el.tagName} "${el.textContent.trim().slice(0, 20)}" ${ratio.toFixed(2)}`);
  }
  return out;
});

async function readingFlow() {
  const { context, page, errors, ids } = await open({ width: 390, height: 844, books: [...shelf, ...reading] });
  const [older, current] = ids.slice(-2);
  await makeFront(page, current);

  // The wall is the cover's orange, in the page, the top bar and behind the menu bar.
  await page.waitForFunction(() => { const [r, g, b] = getComputedStyle(document.querySelector('.main-content')).backgroundColor.match(/\d+/g).map(Number); return r > g + 20 && r > b + 30; });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.mobile-topbar')).backgroundColor), 'rgba(0, 0, 0, 0)', 'the logo is on the wall, not on a bar');
  const bars = await page.evaluate(() => ['#mobileBottomNav'].map(s => getComputedStyle(document.querySelector(s)).backgroundColor.match(/[\d.]+/g).map(Number)));
  for (const [r, , b] of bars) assert.ok(r > b, `the bars follow the wall (${bars})`);
  assert.equal(await page.evaluate(() => document.querySelector('meta[name="theme-color"]').content.toLowerCase() !== '#0b0e14'), true, 'the phone status bar follows the wall');
  assert.ok(await page.getByRole('button', { name: 'Discover' }).isVisible(), 'Discover stays reachable');

  // Update the page in place, with no dialog.
  await page.locator('[data-action="edit-page"]').click();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'homePageInput', 'the number is ready to type');
  assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#homePageInput')).fontSize)) >= 44, 'the page number is the big thing on screen');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#sidebar')).boxShadow), 'none', 'the closed menu casts no shadow on the page');
  await page.locator('[data-action="step-page"][data-step="1"]').click();
  assert.equal(await page.locator('#homePageInput').inputValue(), '101');
  assert.equal(await page.locator('#homePageSave').innerText(), 'Save page 101');
  await page.locator('#homePageRange').fill('250');
  assert.equal(await page.locator('#homePageInput').inputValue(), '250');

  // A sync redraw while typing keeps what was typed and where the cursor is.
  await page.locator('#homePageInput').fill('222');
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await page.locator('#homePageInput').inputValue(), '222', 'a redraw keeps the page being typed');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'homePageInput', 'and keeps the focus');
  assert.deepEqual(await contrastFailures(page), [], 'the editor is readable');
  await page.screenshot({ path: 'artifacts/ux/home-update.png' });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Page 222 of 400/.test(document.querySelector('#homePanel').innerText));
  assert.equal((await stored(page, current)).currentPage, 222);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'edit-page', 'focus returns to the button');
  assert.equal(await page.locator('#addBookModal').isVisible(), false);

  // An empty box saves nothing; Escape and Cancel close without saving.
  await page.locator('[data-action="edit-page"]').click();
  await page.locator('#homePageInput').fill('');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#homePageInput').getAttribute('aria-invalid'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#homePageForm').count(), 0);
  await page.locator('[data-action="edit-page"]').click();
  await page.locator('#homePageInput').fill('5');
  await page.locator('[data-action="cancel-page"]').click();
  assert.equal((await stored(page, current)).currentPage, 222);

  // Swipe to the other book. A short nudge does nothing, and a swipe is not a tap.
  const box = await page.locator('#homeStage').boundingBox();
  const drag = async dx => {
    const x = box.x + box.width / 2; const y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + dx / 2, y, { steps: 4 }); await page.mouse.move(x + dx, y, { steps: 4 }); await page.mouse.up();
  };
  await drag(-15);
  assert.match(await text(page), /Current Read/);
  await page.evaluate(() => window.Library.closeDetailsModal());
  await drag(-140);
  await page.waitForFunction(() => /Older Read/.test(document.querySelector('#homePanel').innerText));
  assert.equal(await page.locator('#bookDetailsModal').isVisible(), false, 'a swipe does not open the book');
  await page.waitForFunction(() => { const [r, , b] = getComputedStyle(document.querySelector('.main-content')).backgroundColor.match(/\d+/g).map(Number); return b > r + 20; });
  assert.match(await page.locator('#homeSaid').innerText(), /Older Read/, 'the change is announced');

  // Tapping the front book opens it; tapping the one beside it brings it forward.
  await page.locator('.home-book[data-place="front"]').click();
  await page.waitForSelector('#bookDetailsModal:not([hidden])');
  await page.evaluate(() => window.Library.closeDetailsModal());
  await makeFront(page, current);
  assert.match(await text(page), /Current Read/);

  // Finishing moves the book to the shelf below and the next one steps up.
  await page.locator('[data-action="edit-page"]').click();
  await page.locator('[data-action="finish-book"]').click();
  await page.waitForFunction(() => /Older Read/.test(document.querySelector('#homePanel').innerText));
  assert.equal((await stored(page, current)).status, 'finished');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.action), 'edit-page', 'focus moves on to the next book');
  assert.equal(await page.locator(`.home-spine[data-book-id="${current}"]`).count(), 1);
  assert.equal((await stored(page, older)).status, 'reading');

  // A book off the shelf stands on the wall in its own colour, and Escape puts it back.
  await page.locator(`.home-spine[data-book-id="${current}"]`).click();
  assert.match(await text(page), /Current Read[\s\S]*Finished[\s\S]*Put it back/);
  await page.waitForTimeout(100);
  assert.deepEqual(await contrastFailures(page), [], 'a book off the shelf is readable');
  await page.keyboard.press('Escape');
  assert.match(await text(page), /Older Read/);

  // Leaving Home gives the bars back.
  await page.evaluate(() => window.LibriqNavigation.goTo('stats'));
  assert.equal(await page.evaluate(() => document.querySelector('meta[name="theme-color"]').content.toLowerCase()), '#0b0e14');
  assert.deepEqual(errors, []);
  await context.close();
}

async function looks([name, width, height, theme, books]) {
  const { context, page, errors } = await open({ width, height, theme, books });
  await page.waitForTimeout(700);
  const m = await page.evaluate(() => {
    const rect = s => document.querySelector(s)?.getBoundingClientRect();
    const book = rect('.home-book[data-place="front"] .b3d-front, .home-slot');
    const ledge = rect('.home-now .home-ledge');
    const min = innerWidth < 769 ? 43.5 : 24;
    const small = [...document.querySelectorAll('#dashboardPage button, #dashboardPage input')].filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
      .map(el => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width < min || r.height < min).map(({ el }) => el.className);
    return { scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth, gap: Math.round(ledge.top - book.bottom), ledge: ledge.height, small,
      covered: (() => {
        const words = [...document.querySelectorAll('#homePanel *')].filter(el => el.getClientRects().length && !el.children.length).map(el => el.getBoundingClientRect());
        return [...document.querySelectorAll('.home-book[data-place="side"] .b3d-front')].map(el => el.getBoundingClientRect())
          .filter(b => b.right > innerWidth + 1 || words.some(w => w.left < b.right && w.right > b.left && w.top < b.bottom && w.bottom > b.top)).length;
      })(), planks: rect('.home-shelf .home-ledge').bottom, bar: rect('#mobileBottomNav').top,
      glow: (() => { const s = document.querySelector('#homeStage'); const g = getComputedStyle(s, '::before'); const clip = /inset\(0px 0px ([\d.]+)px/.exec(g.clipPath); return s.getBoundingClientRect().top + parseFloat(g.top) + parseFloat(g.height) - (clip ? Number(clip[1]) : 0) - ledge.top; })(),
      h1: document.querySelectorAll('#mainContent h1').length, action: rect('#homePanel .home-btn, #homePanel .home-field')?.bottom, vh: innerHeight };
  });
  assert.ok(m.scroll <= m.client, `${name}: no sideways scroll (${m.scroll} > ${m.client})`);
  assert.ok(m.gap <= 2 && m.gap >= -m.ledge, `${name}: the book stands on the shelf, not above or below it (${m.gap})`);
  assert.deepEqual(m.small, [], `${name}: targets are big enough to tap`);
  if (width >= 1100) assert.equal(m.covered, 0, `${name}: the books beside the front one are whole and clear of the words`);
  if (name.startsWith('phone')) assert.ok(Math.abs(m.planks - 10 - m.bar) <= 1, `${name}: the books below stand on the menu bar (${Math.round(m.planks)} vs ${Math.round(m.bar)})`);
  assert.equal(m.h1, 1);
  assert.ok(m.glow <= 1, `${name}: the light on the wall stops at the shelf (${Math.round(m.glow)}px over it)`);
  if (!books.some(b => b.title === LONG)) assert.ok(m.action <= m.vh - (width < 769 ? 64 : 0), `${name}: the main action is on the first screen (${Math.round(m.action)} of ${m.vh})`);
  assert.deepEqual(await contrastFailures(page), [], `${name}: readable text`);
  await page.screenshot({ path: `artifacts/ux/home-${name}.png` });
  assert.deepEqual(errors, []);
  await context.close();
}

async function theWall() {
  const { context, page, errors } = await open({ width: 1440, height: 900, books: [...shelf, ...reading] });
  const order = await page.evaluate(() => ['.home-now', '.home-facts', '.home-shelf'].map(s => document.querySelector(s).getBoundingClientRect()).map(r => [Math.round(r.top), Math.round(r.bottom)]));
  assert.ok(order[0][1] <= order[1][0] && order[1][1] <= order[2][0], `the numbers sit between the shelves (${JSON.stringify(order)})`);
  assert.ok(order[2][0] - order[1][1] < 120, 'and fill the empty wall there');
  assert.match(await page.locator('.home-lately').innerText(), /Page \d+ of (Current|Older) Read/);
  for (const route of ['goals', 'stats', 'activity']) {
    await page.locator(`.home-facts [data-route="${route}"]`).first().click();
    await page.waitForFunction(r => document.body.dataset.route === 'stats' && (r === 'stats' || document.activeElement.closest(`[data-part="${r === 'goals' ? 'goal' : r}"]`)), route);
    await page.evaluate(() => window.LibriqNavigation.goTo('dashboard'));
  }
  assert.deepEqual(errors, []);
  await context.close();
}

// The third day you save a page is enough to say when you will finish.
async function finishDate() {
  const { context, page, errors, ids } = await open({ width: 390, height: 844, books: [{ title: 'Paced', author: 'Someone', status: 'reading', pageCount: 272, coverUrl: cover(1) }] });
  await page.evaluate(id => {
    const { addActivityEvent, buildActivityEvent, getBookById, updateBook } = window.LibriqStorage;
    updateBook(id, { currentPage: 88 });
    for (const [days, currentPage] of [[6, 20], [3, 88]]) {
      addActivityEvent({ ...buildActivityEvent('progress_updated', getBookById(id), { currentPage }), timestamp: new Date(Date.now() - days * 86400000).toISOString() });
    }
  }, ids[0]);
  assert.equal(await page.locator('.home-finish').count(), 0, 'two days are not enough');
  await page.locator('[data-action="edit-page"]').click();
  await page.locator('#homePageInput').fill('140');
  await page.locator('#homePageSave').click();
  // 120 pages in 6 days leaves 132 pages, or 6.6 days.
  const when = await page.evaluate(() => new Date(Date.now() + 6.6 * 86400000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
  const line = `At your pace, you’ll finish around ${when}.`;
  assert.equal(await page.locator('#homePanel .home-finish').innerText(), line);
  await page.evaluate(id => window.Library.showDetailsModal(id), ids[0]);
  assert.equal(await page.locator('#bookDetailsModal .home-finish').innerText(), line, 'the book’s own page says the same');
  assert.deepEqual(errors, []);
  await context.close();
}

async function colorsAreRemembered() {
  const { context, page, sampled } = await open({ width: 390, height: 844, books: [reading[1]] });
  await page.waitForFunction(() => localStorage.getItem('libriq_cover_colors'));
  const before = sampled.length;
  assert.ok(before >= 1);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForAppReady(page, { testName });
  await page.evaluate(() => window.LibriqNavigation.goTo('dashboard'));
  await page.waitForTimeout(400);
  assert.equal(sampled.length, before, 'a cover is only read once');
  await context.close();
}

try {
  baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch({ headless: true });
  const full = [...shelf, ...reading];
  const cases = [
    ['phone-dark', 390, 844, 'dark', full], ['phone-light', 390, 844, 'light', full], ['small-phone', 320, 640, 'dark', full],
    ['tablet', 820, 1100, 'light', full], ['desktop-dark', 1440, 900, 'dark', full], ['desktop-light', 1280, 720, 'light', full],
    ['new-dark', 390, 844, 'dark', []], ['new-light', 390, 844, 'light', []], ['new-desktop', 1440, 900, 'dark', []],
    ['idle', 390, 844, 'dark', shelf], ['long-title', 390, 844, 'dark', [{ ...reading[0], title: LONG, author: `${LONG} by many people`, coverUrl: '' }]],
    ['long-title-desktop', 1280, 720, 'dark', [{ ...reading[0], title: LONG, coverUrl: '' }]],
    ['no-pages', 390, 844, 'dark', [{ title: 'Unknown Length', author: 'Someone', status: 'reading', currentPage: 45, coverUrl: cover(3) }]],
    ['pale-cover', 390, 844, 'light', [{ ...reading[0], coverUrl: cover(3) }]],
    ['many', 1440, 900, 'dark', Array.from({ length: 9 }, (_, i) => ({ ...reading[i % 2], title: `Reading ${i}`, coverUrl: cover(1 + (i % 4)) }))],
  ];
  const jobs = [readingFlow, theWall, finishDate, colorsAreRemembered, ...cases.map(c => () => looks(c))];
  const failures = [];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) { const job = jobs.shift(); await job().catch(error => failures.push(error)); }
  }));
  for (const failure of failures) console.error(failure.stack || failure);
  assert.equal(failures.length, 0, `${failures.length} Home checks failed`);
  console.log('Home browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
