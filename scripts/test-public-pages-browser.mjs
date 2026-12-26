// The pages people can open without signing in: five feature pages and two policies. Checks each
// one at seven widths, dark and light, under the production Content-Security-Policy: nothing
// spills sideways, the books on the shelf don't run into each other or off the screen, words are
// readable and links are big enough for a thumb.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'public-pages-browser';
const PAGES = ['goodreads-import', 'goodreads-alternative', 'kindle-highlights', 'private-reading-tracker', 'reading-goals-tracker', 'privacy', 'terms'];
const SIZES = [[320, 640], [360, 740], [390, 844], [768, 1024], [900, 700], [1180, 800], [1440, 900]];
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const csp = vercel.headers.flatMap(entry => entry.headers).find(h => h.key === 'Content-Security-Policy').value
  .replace(/;\s*report-uri [^;]+/, '').replace(/;\s*report-to [^;]+/, '');

function inspect() {
  const shown = el => el.getClientRects().length > 0;
  const box = el => el.getBoundingClientRect();
  const problems = [];
  if (document.documentElement.scrollWidth > innerWidth) problems.push(`spills ${document.documentElement.scrollWidth - innerWidth}px sideways`);

  const standing = [...document.querySelectorAll('.landing-scene :is(.landing-spine, .landing-place, .landing-book, .landing-mine, .landing-card)')].filter(shown);
  standing.forEach((el, i) => {
    const { left, right } = box(el);
    const before = i ? box(standing[i - 1]).right : 0;
    if (left < -1 || right > innerWidth + 1) problems.push(`${el.className} is off the screen`);
    if (before - left > 14) problems.push(`${el.className} covers the one before it by ${Math.round(before - left)}px`);
  });
  for (const el of [...document.querySelectorAll('.landing-spine span, .landing-lying')].filter(shown)) {
    if (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) problems.push(`"${el.textContent}" is cut off`);
  }

  // Contrast, on the solid colour behind the words.
  const channels = color => color.match(/[\d.]+/g).map(Number);
  const light = ([r, g, b]) => [r, g, b].map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const behind = el => {
    for (let node = el; node; node = node.parentElement) {
      const color = channels(getComputedStyle(node).backgroundColor);
      if (color.length < 4 || color[3] === 1) return color;
    }
    return [0, 0, 0];
  };
  for (const el of document.querySelectorAll('.legal-top a, h1, .landing-words p, .landing-btn, .legal-updated, .legal-contents a, .legal-sheet :is(h2, h3, p, li, strong, a, code), .landing-more h2, .landing-more .landing-lying, .landing-card :is(mark, span), .legal-footer a')) {
    if (!shown(el)) continue;
    const [a, b] = [light(channels(getComputedStyle(el).color)), light(behind(el))].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    if (ratio < 4.5) problems.push(`"${el.textContent.trim().slice(0, 30)}" has contrast ${ratio.toFixed(2)}`);
  }
  if (innerWidth < 900) {
    for (const el of [...document.querySelectorAll('.legal-top a, .landing-btn, .landing-more a, .legal-footer a')].filter(shown)) {
      if (box(el).height < 44) problems.push(`"${el.textContent}" is ${box(el).height}px tall`);
    }
  }
  return problems;
}

const server = startE2EServer({ testName });
let browser;
try {
  const baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch({ headless: true });
  const failures = [];
  for (const colorScheme of ['dark', 'light']) {
    const context = await browser.newContext({ colorScheme, reducedMotion: 'reduce' });
    await context.route('**/*', async route => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const response = await route.fetch();
      return route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
    });
    await Promise.all(PAGES.map(async name => {
      const page = await context.newPage();
      page.on('pageerror', error => failures.push(`${name}: ${error.message}`));
      page.on('console', message => { if (/Content Security Policy/i.test(message.text())) failures.push(`${name}: ${message.text()}`); });
      await page.goto(`${baseUrl}/${name}.html`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), colorScheme, `${name} follows the device`);
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(80); // new sizes settle a frame after the resize
        for (const problem of await page.evaluate(inspect)) failures.push(`${name} ${width}px ${colorScheme}: ${problem}`);
      }
      // Each entry in the contents goes to its heading.
      const target = await page.locator('.legal-contents a').last().getAttribute('href');
      await page.locator('.legal-contents a').last().click();
      assert.equal(new URL(page.url()).hash, target);
      await page.close();
    }));
    await context.close();
  }
  assert.deepEqual([...new Set(failures)], []);
  console.log('Public pages passed.');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
