// What moves on Home: the app opens, a book comes off the shelf, pages turn when you save, a
// finished book takes a bow and goes into the shelf, a new book flies in or lands, the wall takes a
// new colour, and the front book follows the mouse. Playwright reports
// navigator.webdriver, which switches motion off by design, so that flag is hidden here.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'home-motion-browser';
const server = startE2EServer({ testName });
const FRAMES = process.env.HOME_MOTION_FRAMES; // a folder to save frames in, to look at the motion
const COLORS = ['#c4511f', '#1d6f86', '#5b2a86', '#2f6b3a'];
let browser;
let baseUrl;

const cover = n => `https://covers.openlibrary.org/b/id/${n}-L.jpg`;
const BOOKS = [
  ...Array.from({ length: 12 }, (_, i) => ({ title: `Shelf Book ${i}`, author: 'C. Writer', status: i % 2 ? 'finished' : 'wishlist', pageCount: 160 + i * 50, coverUrl: cover(i % 4) })),
  { title: 'Older Read', author: 'B. Writer', status: 'reading', pageCount: 300, currentPage: 30, coverUrl: cover(1) },
  { title: 'Current Read', author: 'A. Writer', status: 'reading', pageCount: 400, currentPage: 100, coverUrl: cover(0) },
];

async function open({ books = BOOKS, width = 390, height = 844, reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 769, hasTouch: width < 769, reducedMotion, serviceWorkers: 'block' });
  await context.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://covers.openlibrary.org/**', route => {
    const color = COLORS[Number(/id\/(\d+)-/.exec(route.request().url())?.[1]) % 4] || COLORS[0];
    route.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*', 'cache-control': 'max-age=600' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="330" height="500"><rect width="100%" height="100%" fill="${color}"/><circle cx="165" cy="170" r="90" fill="#fff8"/><rect x="50" y="330" width="230" height="40" fill="#fffc"/></svg>` });
  });
  await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
  await waitForAppReady(page, { testName });
  const ids = await page.evaluate(books => {
    window.LibriqE2E.seedAuth('home', 'home@example.test', 'Home');
    window.LibriqE2E.enableAccountMode();
    window.LibriqSyncBeta.setEnabled(false);
    const added = books.map(book => window.LibriqE2E.addBook(book).id);
    window.LibriqNavigation.goTo('dashboard');
    return added;
  }, books);
  await page.waitForSelector('#dashboardPage .home-stage');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1000);
  return { context, page, errors, ids };
}

const scene = page => page.evaluate(() => document.querySelector('#dashboardPage').dataset.scene || '');
const settled = page => page.waitForFunction(() => !document.querySelector('#dashboardPage').dataset.scene);
const front = page => page.evaluate(() => document.querySelector('.home-book[data-place="front"]')?.dataset.bookId || '');

// Holds the scene at a moment, so a check never races the clock.
const at = (page, ms) => page.evaluate(ms => {
  document.getAnimations().filter(a => a.id === 'home').forEach(a => { a.pause(); a.currentTime = ms; });
}, ms);
const finish = page => page.evaluate(() => document.getAnimations().filter(a => a.id === 'home').forEach(a => a.finish()));
async function frames(page, name, times) {
  if (!FRAMES) return;
  mkdirSync(FRAMES, { recursive: true });
  for (const ms of times) { await at(page, ms); await page.screenshot({ path: `${FRAMES}/${name}-${String(ms).padStart(4, '0')}.png` }); }
}
const box = (page, selector) => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; }, selector);
const near = (a, b, by, message) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) <= by, `${message} (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

async function openABook(size) {
  const { context, page, errors, ids } = await open(size);
  const id = ids[2];
  await page.locator(`.home-spine[data-book-id="${id}"]`).scrollIntoViewIfNeeded();
  const spineBox = await box(page, `.home-spine[data-book-id="${id}"]`);
  await page.locator(`.home-spine[data-book-id="${id}"]`).click();
  assert.equal(await scene(page), 'pull');
  assert.equal(await page.locator('#bookDetailsModal').isVisible(), false, 'it comes to the shelf, not into a dialog');
  await at(page, 150);
  const start = await box(page, '.home-book[data-place="front"] .b3d-spine');
  near(start, spineBox, 40, 'the book starts where its spine stood');
  assert.ok(Math.abs(start.w - spineBox.w) < 8 && Math.abs(start.h - spineBox.h) < 14, `and at its size (${JSON.stringify([start, spineBox])})`);
  await frames(page, `open-${page.viewportSize().width}`, [0, 80, 150, 300, 420, 540, 700, 850]);
  await finish(page);
  await settled(page);
  assert.equal(await front(page), id);
  assert.match(await page.locator('#homePanel').innerText(), /Shelf Book 2[\s\S]*Want to Read[\s\S]*Start Reading/);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.action), 'start-reading', 'the keyboard goes with it');

  // A redraw keeps it out; putting it back returns it to its own place.
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await front(page), id);
  await page.locator('[data-action="put-back"]').click();
  assert.equal(await scene(page), 'shelve');
  await frames(page, `back-${page.viewportSize().width}`, [0, 200, 400, 600, 800]);
  await finish(page);
  await settled(page);
  assert.notEqual(await front(page), id);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.bookId), id, 'focus returns to the spine');

  // Starting it makes it the book you are reading, already in place.
  await page.locator(`.home-spine[data-book-id="${id}"]`).click();
  await finish(page);
  await page.locator('[data-action="start-reading"]').click();
  assert.equal(await page.evaluate(b => window.LibriqStorage.getBookById(b).status, id), 'reading');
  assert.equal(await front(page), id);
  assert.match(await page.locator('#homePanel').innerText(), /Update page/);
  assert.deepEqual(errors, []);
  await context.close();
}

// On a phone a long title takes two lines on the shelf, and keeps them while the book moves.
// A spine's height comes from the book's id, so the heights are set here: 108 to 116 is where the
// title only just fits on one line.
async function longTitle(height) {
  const { context, page, ids } = await open({ books: [{ title: 'The Secret History', author: 'Donna Tartt', status: 'wishlist', pageCount: 559 }, { title: 'Now', author: 'Someone', status: 'reading', pageCount: 300, currentPage: 30 }] });
  const spine = page.locator(`.home-spine[data-book-id="${ids[0]}"]`);
  await spine.evaluate((el, h) => el.style.setProperty('--h', `${h}px`), height);
  await spine.click();
  await at(page, 150);
  const fit = await page.evaluate(() => {
    const label = document.querySelector('.home-flight-title');
    const face = label.parentElement;
    const range = document.createRange();
    range.selectNodeContents(label);
    const [words, spine] = [range.getBoundingClientRect(), face.getBoundingClientRect()];
    return { over: Math.round(Math.max(spine.top - words.top, words.bottom - spine.bottom)), lines: new Set([...range.getClientRects()].map(r => Math.round(r.left))).size };
  });
  assert.ok(fit.over <= 0, `the whole title fits on a moving spine ${height}px tall (${JSON.stringify(fit)})`);
  await frames(page, `long-${height}`, [0, 80, 150, 220, 300, 380]);
  await context.close();
}

async function saveAPage(size) {
  const { context, page, errors, ids } = await open(size);
  const id = await front(page);
  assert.ok(ids.includes(id));
  await page.locator('[data-action="edit-page"]').click();
  await page.locator('#homePageInput').fill('210');
  await page.keyboard.press('Enter');
  assert.equal(await scene(page), 'turn');
  assert.match(await page.locator('#homePanel').innerText(), /Page 210/, 'the new page shows at once');
  const length = await page.evaluate(() => Math.max(...document.querySelector('#dashboardPage').getAnimations({ subtree: true }).filter(a => a.id === 'home').map(a => a.effect.getComputedTiming().endTime)));
  assert.ok(length <= 1200, `you see this every day, so it is short (${length}ms)`);

  // A sync landing mid-turn redraws Home. The pages carry on from where they were.
  await at(page, 500);
  await page.waitForTimeout(150);
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await scene(page), 'turn');
  assert.ok(await page.locator('.home-leaf').count() > 0);
  const resumed = await page.evaluate(() => document.querySelector('.home-leaf').getAnimations()[0].currentTime);
  assert.ok(resumed > 100, `it does not start over (${resumed})`);
  await at(page, 500);
  const open500 = await page.evaluate(() => [...document.querySelectorAll('.home-book[data-place="front"] .b3d-face, .home-leaf')].map(el => el.getBoundingClientRect()).reduce((s, r) => [Math.min(s[0], r.left), Math.max(s[1], r.right)], [1e4, 0]));
  assert.ok(open500[0] >= -2 && open500[1] <= page.viewportSize().width + 2, `the open book fits the screen (${open500})`);
  await frames(page, `save-${page.viewportSize().width}`, [0, 150, 300, 420, 540, 700, 850, 1000]);
  await finish(page);
  await settled(page);
  assert.equal(await page.locator('.home-leaf').count(), 0, 'nothing is left behind');
  assert.deepEqual(errors, []);
  await context.close();
}

async function finishABook(size) {
  const { context, page, errors } = await open(size);
  await page.evaluate(() => { const S = window.LibriqStorage; S.saveGoals({ ...S.getGoals(), yearly: 20 }); S.getBooks().filter(b => b.status === 'finished').forEach(b => S.updateBook(b.id, { dateFinished: new Date().toISOString() })); window.LibriqNavigation.renderCurrentPage(); });
  const id = await front(page);
  const wall = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--room-wall'));
  await page.locator('[data-action="edit-page"]').click();
  await page.locator('[data-action="finish-book"]').click();
  assert.equal(await scene(page), 'shelve');
  assert.equal(await page.locator('.home-flight').count(), 1);
  assert.notEqual(await front(page), id, 'the next book steps up');
  assert.match(await page.locator('#homeSaid').textContent(), /^You finished Current Read\. 400 pages\. Your 7th book this year\.$/);
  const wallNow = () => page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--room-wall'));
  assert.equal(await wallNow(), wall, 'the wall is still this book’s');
  await at(page, 1200);
  assert.equal(await page.locator('.finish-band').count(), 3);
  assert.equal(await page.locator('#toastContainer').evaluate(el => getComputedStyle(el).opacity), '0', 'no message over the shelf');
  assert.equal(await page.locator('#homePanel').evaluate(el => getComputedStyle(el).opacity), '0', 'the next book waits its turn');
  const goalFact = () => page.evaluate(() => [...document.querySelectorAll('.home-fact--goal .home-fact-value')].filter(el => getComputedStyle(el).opacity === '1').map(el => el.textContent));
  assert.deepEqual(await goalFact(), ['6 of 20']);
  await at(page, 2100 + 620);
  const [flying, place] = [await box(page, '.home-flight .b3d-spine'), await box(page, `.home-spine[data-book-id="${id}"]`)];
  near(flying, place, 12, 'it lands in its place on the shelf');
  await frames(page, `finish-${page.viewportSize().width}`, [0, 300, 700, 1200, 2050, 2300, 2500, 2650, 2760, 2900, 3100, 3400]);
  await at(page, 3400);
  assert.deepEqual(await goalFact(), ['7 of 20'], 'the goal counts it');
  await finish(page);
  await settled(page);
  assert.equal(await page.locator('.finish-band, .finish-words, .finish-light, .finish-mark, .book-dust').count(), 0, 'nothing is left behind');
  await page.waitForFunction(was => { const now = getComputedStyle(document.body).getPropertyValue('--room-wall'); return now !== was && !document.body.style.getPropertyValue('--room-wall') && !document.querySelector('.room-lamp'); }, wall);
  assert.equal(await page.locator('.home-flight').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.action), 'edit-page');
  assert.deepEqual(errors, []);
  await context.close();
}

// A tap during the bow sends the book on its way, and doesn't press what can't be seen yet.
async function skipTheBow(size) {
  const { context, page, errors } = await open({ ...size, books: [{ title: 'Third Read', author: 'D. Writer', status: 'reading', pageCount: 200, currentPage: 20, coverUrl: cover(2) }, ...BOOKS] });
  await page.locator('[data-action="edit-page"]').click();
  await page.locator('#homePageInput').fill('400');
  await page.keyboard.press('Enter');
  assert.equal(await scene(page), 'shelve', 'the last page finishes the book');
  // Swiping can't bring another book forward behind the words either.
  const standing = await front(page);
  await page.evaluate(() => {
    const stage = document.querySelector('#homeStage');
    [['pointerdown', 200], ['pointermove', 120], ['pointerup', 120]].forEach(([type, clientX]) => stage.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX, clientY: 200, bubbles: true })));
  });
  assert.equal(await front(page), standing);
  assert.equal(await scene(page), 'shelve');
  await page.keyboard.press('Enter'); // the button behind the words has the focus
  assert.equal(await page.locator('#homePageForm').count(), 0);
  const time = await page.evaluate(() => document.querySelector('.home-flight .book-3d').getAnimations().find(a => a.id === 'home').currentTime);
  assert.ok(time >= 2090, `it goes straight to the shelf (${time})`);
  await settled(page);
  await page.waitForFunction(() => !document.body.style.getPropertyValue('--room-wall'));
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#homePageForm').count(), 1, 'then the button works');
  // Leaving in the middle leaves nothing behind either.
  await page.locator('[data-action="finish-book"]').click();
  await page.evaluate(() => window.LibriqNavigation.goTo('library'));
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => [document.body.style.getPropertyValue('--room-wall'), document.querySelectorAll('.home-flight, .room-lamp').length]), ['', 0]);
  assert.deepEqual(errors, []);
  await context.close();
}

// While a book is out its neighbours lean into the gap; putting it back knocks them upright.
async function weight(size) {
  const { context, page, errors, ids } = await open(size);
  const id = ids[8];
  const leans = () => page.evaluate(id => { const li = document.querySelector(`.home-spine[data-book-id="${id}"]`).closest('li'); return [li.previousElementSibling, li.nextElementSibling].map(el => parseFloat(getComputedStyle(el).rotate) || 0); }, id);
  await page.locator(`.home-spine[data-book-id="${id}"]`).scrollIntoViewIfNeeded();
  assert.deepEqual(await leans(), [0, 0]);
  await page.locator(`.home-spine[data-book-id="${id}"]`).click();
  await finish(page);
  await settled(page);
  assert.deepEqual(await leans(), [9, -4]);
  await page.locator('[data-action="put-back"]').click();
  await at(page, 300);
  assert.deepEqual(await leans(), [9, -4], 'they stay until it is back');
  await at(page, 700);
  const [left, right] = await leans();
  assert.ok(left < 0 && right > 0, `then they are pushed aside (${[left, right]})`);
  assert.ok(await page.locator('.book-dust i').count() > 0);
  await finish(page);
  await settled(page);
  assert.deepEqual(await leans(), [0, 0]);
  assert.equal(await page.locator('.book-dust').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
}

async function wallSpreads(size) {
  const { context, page, errors } = await open(size);
  const wall = () => page.evaluate(() => getComputedStyle(document.querySelector('.main-content')).backgroundColor);
  const was = await wall();
  const statusBar = () => page.evaluate(() => document.querySelector('meta[name="theme-color"]').content);
  const barWas = await statusBar();
  await page.evaluate(() => document.querySelector('.home-book[data-place="side"]').click());
  await page.locator('.room-lamp').waitFor({ state: 'attached' });
  assert.equal(await wall(), was, 'the old colour stays until the new one has covered it');
  assert.equal(await statusBar(), barWas, 'and so does the phone’s status bar');
  assert.equal(await page.evaluate(() => document.body.getAnimations().length), 0, 'nothing eases on <body>: that restyles the whole page every frame');
  const [book, light] = await page.evaluate(() => { const c = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); const stage = document.querySelector('#homeStage').getBoundingClientRect(); return [{ x: stage.left + stage.width * (innerWidth >= 1100 ? 0.18 : 0.5), y: stage.bottom - stage.height * 0.45 }, c(document.querySelector('.room-lamp i').getBoundingClientRect())]; });
  near(book, light, 3, 'it comes from the front book');
  await page.waitForFunction(() => !document.querySelector('.room-lamp'));
  const now = await wall();
  assert.notEqual(now, was);
  assert.notEqual(await statusBar(), barWas);
  // At its largest the disc is the plain wall colour in every corner, so taking it away shows nothing.
  await page.evaluate(() => document.querySelector('.home-book[data-place="side"]').click());
  await page.locator('.room-lamp').waitFor({ state: 'attached' });
  const covers = await page.evaluate(() => {
    const disc = document.querySelector('.room-lamp i');
    disc.getAnimations().forEach(a => { a.pause(); a.currentTime = 780; });
    const r = disc.getBoundingClientRect(); const solid = (r.width / 2) * 0.78;
    const m = document.querySelector('.main-content').getBoundingClientRect();
    return [[m.left, 0], [m.right, 0], [m.left, innerHeight], [m.right, innerHeight]].every(([x, y]) => Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) <= solid + 1);
  });
  assert.ok(covers);
  // A redraw in the middle takes the disc with it; the wall must not be left behind.
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await page.evaluate(() => document.body.style.getPropertyValue('--room-wall')), '');
  assert.deepEqual(errors, []);
  await context.close();
}

async function followsTheMouse() {
  const { context, page, errors } = await open({ width: 1440, height: 900 });
  const turn = () => page.evaluate(() => document.querySelector('.home-book[data-place="front"] .book-3d-object').style.transform);
  const book = await box(page, '.home-book[data-place="front"]');
  await page.mouse.move(book.x + 100, book.y - 40, { steps: 4 });
  await page.waitForTimeout(700);
  const right = await turn();
  assert.match(right, /rotateY/);
  assert.equal(await page.waitForTimeout(100).then(turn), right, 'and holds still when the mouse does');
  await page.mouse.move(book.x - 100, book.y + 60, { steps: 4 });
  await page.waitForTimeout(700);
  const angle = t => Number(/rotateY\((-?[\d.]+)/.exec(t)[1]);
  assert.ok(angle(right) > angle(await turn()) + 10, 'it turns to the side you are on');
  await page.mouse.move(1400, 880, { steps: 4 });
  await page.waitForFunction(() => !document.querySelector('.home-book[data-place="front"] .book-3d-object').style.transform);
  assert.deepEqual(errors, []);
  await context.close();
}

// Added to Want to read from its page: the book flies on from there.
async function fliesIn(size) {
  const { context, page, errors } = await open(size);
  await page.evaluate(() => window.Library.showAddModal({ title: 'Fresh Find', author: 'New', pageCount: 320, coverUrl: 'https://covers.openlibrary.org/b/id/2-L.jpg' }));
  await page.locator('#addBookSubmit').waitFor();
  await page.waitForTimeout(900);
  const from = await box(page, '#addBookModal .book-3d');
  await page.locator('#addBookSubmit').click();
  assert.equal(await scene(page), 'shelve');
  await at(page, 0);
  const start = await box(page, '.home-flight .book-3d');
  near(from, start, 3, 'it sets off from where it was');
  assert.ok(Math.abs(from.w - start.w) < 3 && Math.abs(from.h - start.h) < 4, `and at that size (${JSON.stringify([from, start])})`);
  await at(page, 620);
  const id = await page.evaluate(() => window.LibriqStorage.getBooks().find(b => b.title === 'Fresh Find').id);
  near(await box(page, '.home-flight .b3d-spine'), await box(page, `.home-spine[data-book-id="${id}"]`), 14, 'it lands in its place');
  await frames(page, `fly-${page.viewportSize().width}`, [0, 80, 200, 320, 440, 560, 640, 760, 1000]);
  await finish(page);
  await settled(page);
  assert.equal(await page.locator('.home-flight, .home-veil').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
}

// The q from the boot screen goes to the bar and the books slide in. A tap ends it at once.
async function opens(size = {}) {
  const { context, page, errors } = await open(size);
  const boot = async () => page.evaluate(() => {
    const { LibriqNavigation: nav } = window;
    document.body.classList.add('app-booting');
    nav.goTo('boot');
    document.body.classList.add('app-booting');
    document.querySelector('.boot-mark').getAnimations().forEach(a => a.finish());
    const r = document.querySelector('.boot-mark').getBoundingClientRect();
    const shelf = () => document.querySelector('.home-stage').getBoundingClientRect().bottom;
    const was = shelf();
    nav.goTo('dashboard');
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, shelf: [was, shelf()] };
  });
  const q = await boot();
  assert.ok(q.w > 80, 'the q stands on the shelf');
  assert.ok(Math.abs(q.shelf[0] - q.shelf[1]) < 1.5, `it is the same shelf Home has (${q.shelf})`);
  assert.equal(await scene(page), 'open');
  await at(page, 0);
  near(await box(page, '.home-mark i'), q, 3, 'Home takes it over where it stood');
  await frames(page, `start-${page.viewportSize().width}`, [0, 150, 300, 420, 519, 640, 800, 1000]);
  await at(page, 519);
  near(await box(page, '.home-mark i'), await page.evaluate(() => { const r = [...document.querySelectorAll('.logo-mark')].find(el => el.getClientRects().length).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }), 4, 'and it becomes the logo');
  await finish(page);
  await settled(page);
  assert.equal(await page.locator('.home-mark').count(), 0);
  await page.evaluate(() => window.LibriqNavigation.goTo('library'));
  await page.evaluate(() => window.LibriqNavigation.goTo('dashboard'));
  assert.equal(await scene(page), '', 'only when the app opens');
  await boot();
  await page.evaluate(() => document.querySelector('#homePanel .home-btn').click());
  assert.equal(await scene(page), '', 'a tap ends it');
  assert.equal(await page.locator('#homePageForm').count(), 1, 'and still counts');
  assert.deepEqual(errors, []);
  await context.close();
}

// Every scene has to work with little to show: no books, none being read, or only one.
const HOME = { reading: { title: 'Only Read', author: 'A. Writer', status: 'reading', pageCount: 300, currentPage: 10, coverUrl: cover(0) }, shelved: BOOKS.filter(book => book.status !== 'reading') };
async function fewBooks(size) {
  const homes = { none: [], shelfOnly: HOME.shelved, oneShelved: HOME.shelved.slice(0, 1), oneRead: [HOME.reading], oneReadAndShelf: [HOME.reading, ...HOME.shelved] };
  for (const [name, books] of Object.entries(homes)) {
    const { context, page, errors } = await open({ ...size, books });
    page.on('console', message => { if (message.type() === 'error' && message.text().includes('[LibriQ]')) errors.push(message.text()); });
    const fine = async what => assert.deepEqual([await page.locator('#dashboardPage .home-stage').count(), errors], [1, []], `${name}: ${what}`);
    await page.evaluate(() => {
      const { LibriqNavigation: nav } = window;
      document.body.classList.add('app-booting');
      nav.goTo('boot');
      document.body.classList.add('app-booting');
      nav.goTo('dashboard');
    });
    await fine('the app opens');
    assert.equal(await scene(page), 'open', name);
    await finish(page);
    await settled(page);
    if (await page.locator('[data-action="edit-page"]').count()) {
      await page.locator('[data-action="edit-page"]').click();
      await page.locator('[data-action="finish-book"]').click();
      await fine('finishing the only book you read');
      assert.equal(await scene(page), 'shelve', name);
      await finish(page);
      await settled(page);
      await page.waitForFunction(() => !document.body.style.getPropertyValue('--room-wall'));
    }
    const spine = page.locator('.home-spine[data-book-id]').first();
    if (await spine.count()) {
      await spine.click();
      await fine('taking a book out');
      await finish(page);
      await settled(page);
      await page.locator('[data-action="put-back"]').click();
      await fine('putting it back');
      await finish(page);
      await settled(page);
    }
    await page.evaluate(() => window.Library.showAddModal({ title: 'Fresh Find', author: 'New', pageCount: 320, coverUrl: 'https://covers.openlibrary.org/b/id/2-L.jpg' }));
    await page.waitForTimeout(700);
    await page.locator('#addBookSubmit').click();
    await fine('adding a book');
    await finish(page);
    await settled(page);
    await fine('the end');
    await context.close();
  }
}

// A scene that fails is logged and skipped; the page itself must still work.
async function survivesAFailure() {
  const { context, page, ids } = await open();
  const logged = [];
  page.on('console', message => { if (message.type() === 'error') logged.push(message.text()); });
  await page.evaluate(id => {
    const spine = document.querySelector(`.home-spine[data-book-id="${id}"]`);
    spine.getBoundingClientRect = () => { throw new Error('on purpose'); };
    spine.click();
  }, ids[11]);
  assert.equal(await scene(page), '');
  assert.ok(logged.some(text => text.includes('scene failed')), logged.join());
  assert.equal(await page.locator('[data-action="put-back"]').count(), 1, 'the book is out all the same');
  await context.close();
}

async function addTheFirst(size) {
  const { context, page, errors } = await open({ ...size, books: [] });
  await page.evaluate(() => { document.querySelector('#addBookModal').removeAttribute('hidden'); window.LibriqE2E.addBook({ title: 'First Book', author: 'New', status: 'reading', pageCount: 320, coverUrl: 'https://covers.openlibrary.org/b/id/0-L.jpg' }); window.LibriqNavigation.renderCurrentPage(); });
  assert.equal(await scene(page), '', 'it waits for the dialog to close');
  await page.evaluate(() => { document.querySelector('#addBookModal').setAttribute('hidden', ''); window.LibriqNavigation.renderCurrentPage(); });
  assert.equal(await scene(page), 'land');
  await frames(page, `add-${page.viewportSize().width}`, [0, 150, 260, 380, 460, 560, 700]);
  await finish(page);
  await settled(page);
  assert.match(await page.locator('#homePanel').innerText(), /First Book/);
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await scene(page), '', 'it lands once');
  assert.deepEqual(errors, []);
  await context.close();
}

async function smallPhone() {
  const { context, page, errors, ids } = await open({ width: 320, height: 640, reducedMotion: 'reduce' });
  await page.evaluate(() => window.scrollTo(0, 60));
  await page.evaluate(id => document.querySelector(`.home-spine[data-book-id="${id}"]`).click(), ids[2]);
  await page.waitForTimeout(100);
  const [book, bar] = await page.evaluate(() => [document.querySelector('.home-book .b3d-front').getBoundingClientRect().top, document.querySelector('.mobile-topbar').getBoundingClientRect().bottom]);
  assert.ok(book >= bar - 2, `the whole book is in view (${book} under a bar ending at ${bar})`);
  assert.deepEqual(errors, []);
  await context.close();
}

async function lessMotion() {
  const { context, page, errors, ids } = await open({ reducedMotion: 'reduce' });
  await page.locator(`.home-spine[data-book-id="${ids[2]}"]`).click();
  assert.equal(await scene(page), '', 'nothing flies');
  const moves = await page.evaluate(() => document.querySelector('#dashboardPage').getAnimations({ subtree: true }).filter(a => a.id === 'home').flatMap(a => a.effect.getKeyframes()).flatMap(k => Object.keys(k)).filter(k => /transform|translate|scale|rotate/.test(k)));
  assert.deepEqual(moves, [], 'only a fade');
  assert.equal(await front(page), ids[2]);
  assert.deepEqual(errors, []);
  await context.close();
}

try {
  baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch({ headless: true });
  const desktop = { width: 1440, height: 900 };
  const jobs = [openABook, saveAPage, finishABook, skipTheBow, weight, wallSpreads, fliesIn, opens, fewBooks, addTheFirst].flatMap(job => [() => job(), () => job(desktop)]).concat(lessMotion, survivesAFailure, followsTheMouse, smallPhone, ...[100, 108, 110, 112, 114, 116].map(height => () => longTitle(height)), () => saveAPage({ width: 320, height: 640 }));
  const failures = [];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) { const job = jobs.shift(); await job().catch(error => failures.push(error)); }
  }));
  for (const failure of failures) console.error(failure.stack || failure);
  assert.equal(failures.length, 0, `${failures.length} Home motion checks failed`);
  console.log('Home motion browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
