// The phone menu bar is a shelf: wood on every page, with a ribbon bookmark on the page you
// are on, in the colour of the book you are reading.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'nav-shelf-browser';
const server = startE2EServer({ testName });
let browser;
let baseUrl;
const PAGES = { dashboard: 'dashboard', library: 'library', wishlist: 'library', quotes: 'library', stats: 'stats', goals: 'stats', activity: 'stats', settings: 'settings', profile: 'settings', help: 'settings', recommendations: null };

async function check({ width, height, theme }) {
  const name = `${width}-${theme}`;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://covers.openlibrary.org/**', route => route.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="330" height="500"><rect width="100%" height="100%" fill="#a3123a"/></svg>' }));
  await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
  await waitForAppReady(page, { testName });
  // Straight to the library, never through Home: the ribbon still knows the book.
  await page.evaluate(theme => {
    window.LibriqE2E.seedAuth('nav', 'nav@example.test', 'Nav');
    window.LibriqE2E.enableAccountMode();
    window.LibriqSyncBeta.setEnabled(false);
    document.documentElement.dataset.theme = theme;
    for (let i = 0; i < 9; i++) window.LibriqE2E.addBook({ title: `Shelf Book ${i}`, author: 'Someone', status: i % 2 ? 'finished' : 'wishlist', pageCount: 200 + i * 40 });
    window.LibriqE2E.addBook({ title: 'Red Book', author: 'Someone', status: 'reading', pageCount: 300, currentPage: 90, coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg' });
    window.LibriqNavigation.goTo('library');
  }, theme);
  await page.waitForFunction(() => { const [r, g, b] = getComputedStyle(document.querySelector('.mobile-bottom-item.active'), '::before').backgroundColor.match(/\d+/g).map(Number); return r > g + 40 && r > b + 20; }).catch(() => assert.fail(`${name}: the ribbon takes the colour of the book`));

  // The icons are masks, so nothing on the page says when they have loaded.
  await page.evaluate(() => Promise.all([...document.querySelectorAll('#mobileBottomNav i')].map(el => {
    const image = new Image();
    image.src = /url\("(.+?)"\)/.exec(getComputedStyle(el).maskImage)[1];
    return image.decode();
  })));

  for (const [route, tab] of Object.entries(PAGES)) {
    await page.evaluate(r => window.LibriqNavigation.goTo(r), route);
    await page.waitForTimeout(60);
    const m = await page.evaluate(() => {
      const nav = document.querySelector('#mobileBottomNav');
      const ribbon = el => getComputedStyle(el, '::before');
      const items = [...nav.querySelectorAll('.mobile-bottom-item:not(.mobile-bottom-action)')];
      return {
        top: nav.getBoundingClientRect().top, height: nav.offsetHeight, wood: getComputedStyle(nav).backgroundColor,
        marked: items.filter(el => ribbon(el).transform === 'none' || /matrix\(1, 0, 0, 1,/.test(ribbon(el).transform)).map(el => el.dataset.page),
        small: [...nav.querySelectorAll('button')].filter(el => el.offsetWidth < 44 || el.offsetHeight < 44).length,
        spill: items.filter(el => el.querySelector('span').scrollWidth > el.offsetWidth).length,
        add: document.querySelector('.mobile-bottom-action-pill').getBoundingClientRect().toJSON(),
        sideways: document.documentElement.scrollWidth - innerWidth,
      };
    });
    assert.deepEqual(m.marked, tab ? [tab] : [], `${name} ${route}: the ribbon marks the page you are on`);
    assert.equal(m.wood, theme === 'dark' ? 'rgb(89, 54, 29)' : 'rgb(200, 154, 104)', `${name} ${route}: the bar is wood`);
    assert.equal(m.height, 64);
    assert.equal(m.small + m.spill, 0, `${name} ${route}: everything fits and can be tapped`);
    assert.ok(m.add.width >= 44 && m.add.top >= m.top, `${name}: Add is a full-size button on the bar`);
    assert.ok(m.sideways <= 0, `${name} ${route}: no sideways scroll`);
    // The end of every page can be read above the bar.
    const end = await page.evaluate(async () => {
      for (let i = 0; i < 20 && innerHeight + scrollY < document.documentElement.scrollHeight - 1; i++) {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
        await new Promise(done => requestAnimationFrame(done));
      }
      const words = [...document.querySelectorAll('#mainContent :is(p, button, a, h2, h3, span, li, input)')].filter(el => el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }) && el.textContent.trim() && !el.closest('.sr-only, .home-spines, [aria-hidden="true"]') && getComputedStyle(el).position !== 'fixed');
      return words.map(el => [Math.round(el.getBoundingClientRect().bottom), `${el.tagName}.${el.className} ${el.textContent.trim().slice(0, 30)} ${scrollY}/${document.documentElement.scrollHeight}`]).sort((a, b) => b[0] - a[0])[0];
    });
    assert.ok(end[0] <= m.top + 1, `${name} ${route}: the last words clear the bar (${end} > ${Math.round(m.top)})`);
    await page.evaluate(() => window.scrollTo(0, 0));
    if (['dashboard', 'library', 'stats', 'settings'].includes(route)) await page.screenshot({ path: `artifacts/ux/nav-${name}-${route}.png` });
  }
  // The keyboard can see where it is.
  await page.evaluate(() => window.LibriqNavigation.goTo('library'));
  await page.locator('.mobile-bottom-item[data-page="stats"]').focus();
  await page.keyboard.press('Shift+Tab');
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
  assert.deepEqual(errors, []);
  await context.close();
}

try {
  baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch({ headless: true });
  const results = await Promise.allSettled([[390, 844, 'dark'], [390, 844, 'light'], [320, 640, 'dark'], [768, 1024, 'light']].map(([width, height, theme]) => check({ width, height, theme })));
  const failures = results.filter(r => r.status === 'rejected').map(r => r.reason);
  for (const failure of failures) console.error(failure.stack || failure);
  assert.equal(failures.length, 0, `${failures.length} menu bar checks failed`);
  console.log('Menu bar browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
