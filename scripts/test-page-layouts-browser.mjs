// Insights, Settings and Help layout rules, measured in a real page:
// - Settings is one chest of drawers beside you, all of it shut on the first look.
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
  await desktop.waitForSelector('#settingsPage .chest');
  const chest = await desktop.evaluate(() => ({ drawers: document.querySelectorAll('#settingsPage .drawer').length, open: document.querySelectorAll('#settingsPage .drawer[open]').length, height: document.documentElement.scrollHeight }));
  assert.equal(chest.drawers, 7);
  assert.equal(chest.open, 0, 'every drawer starts shut');
  assert.ok(chest.height <= 900, `all of Settings fits one desktop screen, got ${chest.height}`);
  assert.equal(await desktop.evaluate(() => Boolean(document.querySelector('#settingsPage .settings-footer'))), false, 'the settings footer repeated the About text');

  await desktop.evaluate(() => window.LibriqNavigation.goTo('help'));
  await desktop.waitForSelector('#helpPage');
  const guide = await desktop.evaluate(() => ['.help-reading-column', '.help-contents'].map(name => document.querySelector(`#helpPage ${name}`).getBoundingClientRect().width));
  assert.ok(guide[0] > guide[1] * 2, `the guide is the wide column, its contents the narrow one (${guide})`);
  await desktop.waitForSelector('#helpPage [id^="help-section-"]');
  const help = await desktop.evaluate(() => ({
    numbers: document.querySelectorAll('#helpPage .help-section-number').length,
    contentsNumbers: [...document.querySelectorAll('#helpPage .help-contents a')].filter(a => /^\d{2}\b/.test(a.textContent.trim())).length,
    returnCards: document.querySelectorAll('#helpPage .help-return-card').length,
    sections: document.querySelectorAll('#helpPage [id^="help-section-"]').length,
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
