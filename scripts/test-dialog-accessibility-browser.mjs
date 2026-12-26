import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';
import { RELEASE_NOTES_VERSION } from '../frontend/js/services/releaseNotes.js';

const testName = 'dialog-accessibility-browser';
let baseUrl;
const server = startE2EServer({ testName });
let browser;
let context;

try {
  baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext();
  // The current notes count as seen, or "What's new" opens mid-test and takes the focus.
  await context.addInitScript(seen => {
    localStorage.setItem('libriq_session_pref', 'offline');
    localStorage.setItem('libriq_preferred_session_mode', 'offline');
    localStorage.setItem('libriq_seen_version', seen);
  }, RELEASE_NOTES_VERSION);

  const page = await context.newPage();
  const errors = [];
  const firebaseRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/\/vendor\/firebase-(?:app|auth|firestore)\.js/.test(request.url())) {
      firebaseRequests.push(request.url());
    }
  });
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__LIBRIQ_APP_READY__));
  await page.waitForSelector('#dashboardPage');

  const trigger = page.locator('[data-action="open-search"]').first();
  await trigger.focus();
  await trigger.click();
  await page.waitForSelector('#searchModal:not([hidden])');

  const opened = await page.evaluate(() => ({
    activeId: document.activeElement?.id,
    bodyOverflow: document.body.style.overflow,
    appInert: document.getElementById('app')?.inert,
    modalLabel: document.getElementById(document.getElementById('searchModal')?.getAttribute('aria-labelledby'))?.textContent,
  }));
  assert.equal(opened.activeId, 'searchInput');
  assert.equal(opened.bodyOverflow, 'hidden');
  assert.equal(opened.appInert, true);
  assert.equal(opened.modalLabel, 'Add a book');

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('searchModal')?.hasAttribute('hidden'));
  await page.waitForFunction(() => document.activeElement?.matches?.('[data-action="open-search"]'));
  const closed = await page.evaluate(() => ({
    bodyOverflow: document.body.style.overflow,
    appInert: document.getElementById('app')?.inert,
    focusReturned: document.activeElement?.matches?.('[data-action="open-search"]') || false,
  }));
  assert.equal(closed.bodyOverflow, '');
  assert.equal(closed.appInert, false);
  assert.equal(closed.focusReturned, true);

  // Home can redraw while the dialog is open, which swaps the button that opened it for a new one.
  // There are several of these buttons, so focus has to come back to the same one.
  const openFrom = async index => {
    const button = page.locator('[data-action="open-search"]').nth(index);
    await button.focus();
    await button.press('Enter');
    await page.waitForSelector('#searchModal:not([hidden])');
    await page.waitForFunction(() => document.activeElement?.id === 'searchInput');
  };
  const focusedButton = async () => {
    await page.waitForFunction(() => document.getElementById('searchModal')?.hasAttribute('hidden'));
    await page.waitForTimeout(500);
    return page.evaluate(() => [...document.querySelectorAll('[data-action="open-search"]')].indexOf(document.activeElement));
  };
  const last = await page.locator('[data-action="open-search"]').count() - 1;
  assert.ok(last > 0, 'Home has more than one button that opens the search');

  await openFrom(last);
  await page.evaluate(() => window.Navigation.renderCurrentPage());
  await page.keyboard.press('Escape');
  assert.equal(await focusedButton(), last, 'focus after a redraw behind the dialog');

  // A change from another tab waits for the search box to lose focus, so it redraws as the dialog closes.
  const otherTab = await context.newPage();
  await otherTab.goto(`${baseUrl}/privacy.html`);
  await openFrom(last);
  await page.evaluate(() => { document.querySelector('#dashboardPage').dataset.before = 'yes'; });
  await otherTab.evaluate(() => localStorage.setItem('libriq:local:goals', JSON.stringify({ yearly: 12 })));
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  const afterOtherTab = await focusedButton();
  assert.equal(await page.locator('#dashboardPage[data-before]').count(), 0, 'the other tab made Home redraw');
  assert.equal(afterOtherTab, last, 'focus after a change from another tab');

  assert.deepEqual(errors, []);
  assert.deepEqual(firebaseRequests, []);

  console.log('Accessible dialog browser test passed.');
} finally {
  await closePlaywright(browser, context ? [context] : [], { testName });
  await stopE2EServer(server, { testName });
}
