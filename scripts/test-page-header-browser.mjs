// Every app page opens with the same header, in the same place: one serif title
// at the same size, an optional subtitle in the same style, no label above it,
// and the same frame around it (left edge, top offset, page width, and on a
// phone the same top bar). Dashboard and Recommendations used to build their own.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'page-header-browser';
let baseUrl;
const server = startE2EServer({ testName });
// Home has no title bar; test-home-browser.mjs covers it.
const ROUTES = ['library', 'reading', 'stats', 'activity', 'goals', 'quotes', 'settings', 'profile', 'recommendations', 'help'];
// Help puts its title in the column beside the guide's contents, and a status page
// has a "My Library" link above its title, so each is left out of one comparison.
const NO_LEFT_CHECK = new Set(['help']);
const NO_TOP_CHECK = new Set(['help', 'reading']);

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
    await page.evaluate(t => {
      window.LibriqE2E.seedAuth('header', 'header@example.test', 'Header');
      window.LibriqE2E.enableAccountMode();
      window.LibriqSyncBeta.setEnabled(false);
      document.documentElement.dataset.theme = t;
      window.LibriqE2E.addBook({ title: 'Header Book', author: 'Someone', status: 'reading', pageCount: 200, currentPage: 20 });
    }, theme);
    const seen = {};
    // On a phone the Library and its status pages are a bookcase with a heading of its own (test-library-phone-browser.mjs).
    for (const route of ROUTES.filter(name => width > 768 || !['library', 'reading'].includes(name))) {
      await page.evaluate(r => window.LibriqNavigation.goTo(r), route);
      await page.waitForFunction(() => document.querySelector('#mainContent h1, main h1'));
      const h = await page.evaluate(() => {
        const h1s = [...document.querySelectorAll('main h1, #mainContent h1')].filter(el => el.getClientRects().length);
        const title = h1s[0];
        const header = title.closest('.page-header, .help-introduction');
        const sub = header?.querySelector('.page-subtitle');
        const before = title.previousElementSibling;
        const main = document.getElementById('mainContent');
        const page = main.querySelector('.page');
        const topbar = document.querySelector('.mobile-topbar');
        return {
          count: h1s.length,
          size: getComputedStyle(title).fontSize,
          family: getComputedStyle(title).fontFamily.split(',')[0],
          tracking: getComputedStyle(title).letterSpacing,
          subSize: sub ? getComputedStyle(sub).fontSize : null,
          eyebrows: header ? [...header.querySelectorAll('[class*="eyebrow"]')].filter(el => el.getClientRects().length).length : -1,
          labelAbove: before ? before.textContent.trim() : '',
          left: Math.round(title.getBoundingClientRect().left),
          offset: Math.round(title.getBoundingClientRect().top - main.getBoundingClientRect().top),
          pageWidth: Math.round(page.getBoundingClientRect().width),
          topbar: topbar && getComputedStyle(topbar).display !== 'none' ? Math.round(topbar.getBoundingClientRect().height) : null,
        };
      });
      assert.equal(h.count, 1, `${theme} ${route}: one visible h1`);
      assert.equal(h.eyebrows, 0, `${theme} ${route}: no eyebrow label (and the page uses the shared header)`);
      assert.equal(h.labelAbove, '', `${theme} ${route}: nothing above the title`);
      seen[route] = h;
    }
    const sizes = new Set(Object.values(seen).map(h => `${h.size} ${h.family} ${h.tracking}`));
    assert.equal(sizes.size, 1, `${theme}: one title style across pages ${JSON.stringify(seen)}`);
    const subs = new Set(Object.values(seen).map(h => h.subSize).filter(Boolean));
    assert.equal(subs.size, 1, `${theme}: one subtitle size across pages`);

    const column = (key, skip = new Set()) => Object.fromEntries(Object.entries(seen).filter(([route]) => !skip.has(route)).map(([route, h]) => [route, h[key]]));
    const same = (values, what) => assert.equal(new Set(Object.values(values)).size, 1, `${theme}: ${what} should match on every page, got ${JSON.stringify(values)}`);
    same(column('left', NO_LEFT_CHECK), 'the title left edge');
    same(column('offset', NO_TOP_CHECK), 'the distance from the top to the title');
    same(column('pageWidth'), 'the page width');
    if (width < 769) same(column('topbar'), 'the mobile top bar height');

    for (const route of ['library', 'stats', 'settings']) {
      await page.evaluate(r => window.LibriqNavigation.goTo(r), route);
      await page.screenshot({ path: `artifacts/ux/header-${route}-${theme}-${width}.png` });
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('Page header browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
