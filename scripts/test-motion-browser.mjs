// Page-entry motion in a real page. Playwright reports navigator.webdriver, which switches
// motion off by design, so each context hides that flag to see what a person would see.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'motion-browser';
const server = startE2EServer({ testName });
let browser;

async function open(baseUrl, { reducedMotion = 'no-preference', webdriver = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion });
  if (!webdriver) await context.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  const page = await context.newPage();
  await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
  await waitForAppReady(page, { testName });
  await page.evaluate(() => {
    window.LibriqE2E.seedAuth('motion', 'motion@example.test', 'Motion');
    window.LibriqE2E.enableAccountMode();
    window.LibriqSyncBeta.setEnabled(false);
    for (let i = 0; i < 14; i++) window.LibriqE2E.addBook({ title: `Motion Book ${i}`, author: 'Someone', status: i % 2 ? 'reading' : 'finished', pageCount: 300, currentPage: 90 });
  });
  return { context, page };
}

try {
  const baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch({ headless: true });

  // 1. Normal motion: navigating marks the page, cards stagger in, then it settles.
  {
    const { context, page } = await open(baseUrl);
    await page.evaluate(() => window.LibriqNavigation.goTo('dashboard'));
    await page.evaluate(() => window.LibriqNavigation.goTo('stats'));
    await page.waitForSelector('#statsPage.is-entering .stat-card');
    const names = () => page.evaluate(() => [...document.querySelectorAll('#statsPage .stat-card')].map(card => getComputedStyle(card).animationName));
    assert.ok((await names()).slice(0, 4).every(name => name === 'riseIn'), 'the stat cards stagger in');
    await page.waitForFunction(() => !document.querySelector('#statsPage.is-entering'), null, { timeout: 3000 });

    // A re-render (a sync finishing, say) must not replay the entry.
    await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => document.querySelector('#statsPage').classList.contains('is-entering')), false, 're-render does not replay the entry');
    assert.ok((await names()).every(name => name === 'none'));
    await context.close();
  }

  // 2. Stat numbers count up, then land on the exact value.
  {
    const { context, page } = await open(baseUrl);
    await page.evaluate(() => window.LibriqNavigation.goTo('dashboard'));
    await page.evaluate(() => window.LibriqNavigation.goTo('stats'));
    await page.waitForSelector('#statsPage .stat-card-value');
    const final = await page.evaluate(() => new Promise(resolve => setTimeout(() => resolve([...document.querySelectorAll('#statsPage .stat-card-value')].map(el => el.textContent.trim())), 1200)));
    assert.ok(final.some(text => /^\d+$/.test(text) && Number(text) >= 2), `a whole-number stat settled on its real value: ${final.join(', ')}`);
    await context.close();
  }

  // 3. Reduced motion and automation: no entry class, no count-up, final values immediately.
  for (const opts of [{ reducedMotion: 'reduce' }, { webdriver: true }]) {
    const { context, page } = await open(baseUrl, opts);
    await page.evaluate(() => window.LibriqNavigation.goTo('dashboard'));
    await page.evaluate(() => window.LibriqNavigation.goTo('stats'));
    await page.waitForSelector('#statsPage .stat-card');
    const state = await page.evaluate(() => ({
      entering: document.querySelector('#statsPage').classList.contains('is-entering'),
      animation: getComputedStyle(document.querySelector('#statsPage .stat-card')).animationName,
    }));
    assert.equal(state.entering, false, `${JSON.stringify(opts)}: no entry class`);
    assert.equal(state.animation, 'none', `${JSON.stringify(opts)}: cards do not animate`);
    await context.close();
  }

  console.log('Motion browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
