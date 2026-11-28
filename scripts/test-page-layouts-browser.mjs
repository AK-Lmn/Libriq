// Statistics, Settings and Help layout rules, measured in a real page:
// - Settings columns end at about the same height instead of leaving a void under one of them.
// - The Statistics recap is divided columns inside its card, not four more cards inside a card.
// - The Statistics side column carries All-Time Summary and Genres, so the charts column is not alone.
// - Help has no 01-07 section numbers and no closing call-to-action card.
// - None of the three pages scrolls sideways on a phone.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'page-layouts-browser';
const server = startE2EServer({ testName });
let browser;

async function open(baseUrl, viewport) {
  const page = await browser.newPage({ viewport });
  await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
  await waitForAppReady(page, { testName });
  await page.evaluate(() => {
    window.LibriqE2E.seedAuth('layout', 'layout@example.test', 'Layout');
    window.LibriqE2E.enableAccountMode();
    window.LibriqSyncBeta.setEnabled(false);
    const status = ['finished', 'reading', 'wishlist'];
    for (let i = 0; i < 12; i++) window.LibriqE2E.addBook({ title: `Layout Book ${i}`, author: 'Someone', status: status[i % 3], pageCount: 250, currentPage: 40, rating: i % 3 === 0 ? 4 : null, genre: i % 2 ? 'Fiction' : 'History', finishedAt: '2026-03-10' });
  });
  return page;
}

try {
  const baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch({ headless: true });

  const desktop = await open(baseUrl, { width: 1440, height: 900 });

  await desktop.evaluate(() => window.LibriqNavigation.goTo('settings'));
  await desktop.waitForSelector('#settingsPage .settings-column');
  const columns = await desktop.evaluate(() => [...document.querySelectorAll('#settingsPage .settings-column')].map(c => Math.round(c.getBoundingClientRect().height)));
  assert.equal(columns.length, 2);
  assert.ok(Math.abs(columns[0] - columns[1]) / Math.max(...columns) <= 0.15, `settings columns should end close together, got ${columns.join(' vs ')}`);
  assert.equal(await desktop.evaluate(() => Boolean(document.querySelector('#settingsPage .settings-footer'))), false, 'the settings footer repeated the About text');

  await desktop.evaluate(() => window.LibriqNavigation.goTo('stats'));
  await desktop.waitForSelector('#statsPage .recap-metric');
  const recap = await desktop.evaluate(() => {
    const tile = el => { const css = getComputedStyle(el); return { fill: css.backgroundColor, shadow: css.boxShadow, radius: css.borderTopLeftRadius }; };
    return {
      metrics: [...document.querySelectorAll('#statsPage .recap-metric')].map(tile),
      highlights: [...document.querySelectorAll('#statsPage .recap-highlight')].map(tile),
      side: [...document.querySelectorAll('#statsPage .stats-side-stack h2')].map(h => h.textContent.trim()),
    };
  });
  for (const tile of [...recap.metrics, ...recap.highlights]) {
    assert.equal(tile.fill, 'rgba(0, 0, 0, 0)', 'recap figures sit on the recap card, they are not cards themselves');
    assert.equal(tile.shadow, 'none');
    assert.equal(tile.radius, '0px');
  }
  assert.deepEqual(recap.side, ['All-Time Summary', 'Genres']);

  await desktop.evaluate(() => window.LibriqNavigation.goTo('help'));
  await desktop.waitForSelector('#helpPage .help-section');
  const help = await desktop.evaluate(() => ({
    numbers: document.querySelectorAll('#helpPage .help-section-number').length,
    contentsNumbers: [...document.querySelectorAll('#helpPage .help-contents a')].filter(a => /^\d{2}\b/.test(a.textContent.trim())).length,
    returnCards: document.querySelectorAll('#helpPage .help-return-card').length,
    sections: document.querySelectorAll('#helpPage .help-section').length,
  }));
  assert.equal(help.numbers, 0, 'no 01-07 numbers on the sections');
  assert.equal(help.contentsNumbers, 0, 'no numbers in the contents list');
  assert.equal(help.returnCards, 0, 'no closing call-to-action card');
  assert.ok(help.sections >= 5, 'the guide itself is intact');
  await desktop.close();

  const phone = await open(baseUrl, { width: 390, height: 844 });
  for (const route of ['stats', 'settings', 'help']) {
    await phone.evaluate(r => window.LibriqNavigation.goTo(r), route);
    await phone.waitForSelector(`#${route === 'stats' ? 'statsPage' : route === 'settings' ? 'settingsPage' : 'helpPage'}`);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${route}: no sideways scroll on a phone`);
  }
  await phone.close();
  console.log('Page layouts browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
