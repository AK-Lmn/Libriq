// Phase 4 in a real browser: the "year in books" shelf image.
// 1. Render-only page: covers load from the right place (Open Library direct, Google and
//    Archive through /api/cover, anything else drawn), and the canvas stays exportable.
// 2. The app: Statistics > Yearly Recap > Share your shelf opens a dialog with a preview and
//    saves a PNG named for the year; Escape closes it and focus goes back to the button.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { startBook3dFixture } from './book3d-fixture.mjs';
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const output = path.resolve('artifacts/shelf-share');
await fs.mkdir(output, { recursive: true });
const png = await fs.readFile(path.resolve('frontend/assets/icons/icon-512.png'));
const year = new Date().getFullYear();

const fixture = await startBook3dFixture();
const testName = 'shelf-share-browser';
const server = startE2EServer({ testName });
let browser;
try {
  browser = await chromium.launch({ headless: true });

  // 1. Cover routing and an exportable canvas.
  {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const requested = { direct: 0, proxy: [], other: 0 };
    await page.route('https://covers.openlibrary.org/**', route => { requested.direct++; route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png }); });
    await page.route(`${fixture.origin}/api/cover**`, route => { requested.proxy.push(new URL(route.request().url()).searchParams.get('url')); route.fulfill({ status: 200, contentType: 'image/png', headers: { 'cross-origin-resource-policy': 'same-origin' }, body: png }); });
    await page.route('https://evil.example/**', route => { requested.other++; route.fulfill({ status: 200, contentType: 'image/png', body: png }); });
    await page.goto(fixture.origin);
    await page.waitForFunction(() => window.__b3dReady === true);
    const result = await page.evaluate(async year => {
      const { renderShelfImage, layoutShelfImage } = await import('/js/shared/shelfImage.js');
      const covers = ['https://covers.openlibrary.org/b/id/1-L.jpg', 'https://books.google.com/books/content?id=x&img=1', 'https://archive.org/services/img/abc', 'https://evil.example/x.jpg', ''];
      const books = Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, title: `A Finished Book Number ${i + 1}`, author: 'Some Author', pageCount: 120 + i * 60, coverUrl: covers[i % covers.length] }));
      const canvas = await renderShelfImage(books, { year, pages: 5320 });
      let exported;
      try { exported = canvas.toDataURL('image/png'); } catch (error) { exported = error.name; }
      // A pixel in the middle of a generated cover (book 5 has no image) is not the background.
      const layout = layoutShelfImage(books);
      const p = layout.rows.flatMap(row => row.books)[4];
      const ctx = canvas.getContext('2d');
      const coverPixel = [...ctx.getImageData(p.x + p.w / 2, p.y + p.h / 3, 1, 1).data];
      const bgPixel = [...ctx.getImageData(20, 600, 1, 1).data];
      return { width: canvas.width, height: canvas.height, exportedPng: exported.startsWith('data:image/png;base64,'), length: exported.length, coverPixel, bgPixel };
    }, year);
    assert.equal(result.width, 1080);
    assert.equal(result.height, 1350);
    assert.equal(result.exportedPng, true, 'the canvas is not tainted, so it can be exported');
    assert.ok(result.length > 50_000, 'the image has real content');
    assert.notDeepEqual(result.coverPixel, result.bgPixel, 'covers are drawn');
    assert.ok(requested.direct >= 1, 'Open Library covers load directly');
    assert.deepEqual([...new Set(requested.proxy)].sort(), ['https://archive.org/services/img/abc', 'https://books.google.com/books/content?id=x&img=1'], 'Google and Archive go through /api/cover');
    assert.equal(requested.other, 0, 'unknown hosts are never fetched');
    const shot = await page.evaluate(async year => {
      const { renderShelfImage } = await import('/js/shared/shelfImage.js');
      const titles = ['Piranesi', 'Circe', 'Klara and the Sun', 'Station Eleven', 'The Left Hand of Darkness', 'Babel', 'Middlemarch', 'Beloved', 'Normal People', 'Project Hail Mary', 'Dune', 'The Waves'];
      const books = titles.map((title, i) => ({ title, author: 'Author', pageCount: [272, 393, 303, 333, 304, 544, 880, 324, 266, 476, 412, 297][i], coverUrl: i % 3 === 0 ? 'https://covers.openlibrary.org/b/id/1-L.jpg' : '' }));
      return (await renderShelfImage(books, { year, pages: 4804 })).toDataURL('image/png');
    }, year);
    await fs.writeFile(path.join(output, 'shelf-image.png'), Buffer.from(shot.split(',')[1], 'base64'));
    assert.deepEqual(errors, []);
    await page.close();
  }

  // 2. The real app: the share button in the Yearly Recap.
  {
    const baseUrl = await waitForServer(server, { testName });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page, { testName });
    await page.evaluate(year => {
      window.LibriqE2E.seedAuth('shelf-reader', 'shelf@example.test', 'Shelf Reader');
      window.LibriqE2E.enableAccountMode();
      window.LibriqSyncBeta.setEnabled(false);
      for (let i = 0; i < 7; i++) {
        window.LibriqE2E.addBook({ title: `Finished ${i + 1}`, author: 'A. Writer', status: 'finished', pageCount: 200 + i * 40, dateFinished: `${year}-0${(i % 9) + 1}-10` });
      }
      window.LibriqNavigation.goTo('stats');
    }, year);
    const share = page.locator('[data-action="share-recap-shelf"]');
    await share.waitFor({ state: 'visible' });
    await share.click();
    const modal = page.locator('#shelfShareModal');
    await modal.waitFor({ state: 'visible' });
    assert.equal(await modal.getAttribute('role'), 'dialog');
    assert.equal(await modal.getAttribute('aria-modal'), 'true');
    assert.equal(await page.locator('#shelfShareTitle').textContent(), `Your ${year} shelf`);
    await page.waitForFunction(() => document.querySelector('#shelfSharePreview img')?.complete && document.querySelector('#shelfSharePreview img').naturalWidth === 1080, null, { timeout: 20_000 });
    assert.equal(await page.locator('#shelfSharePreview img').getAttribute('alt'), `Your ${year} shelf: 7 books finished`);
    const action = page.locator('#shelfShareAction');
    assert.equal(await action.isEnabled(), true);
    const label = (await action.textContent()).trim();
    assert.ok(['Share image', 'Save image'].includes(label), label);
    if (label === 'Save image') {
      const [download] = await Promise.all([page.waitForEvent('download'), action.click()]);
      assert.equal(download.suggestedFilename(), `libriq-${year}-shelf.png`);
      assert.equal(await page.locator('#shelfShareStatus').textContent(), `Saved as libriq-${year}-shelf.png.`);
    }
    const fit = await page.evaluate(() => {
      const body = document.querySelector('.shelf-share-panel .modal-body');
      const panel = document.querySelector('.shelf-share-panel').getBoundingClientRect();
      return { scrolls: body.scrollHeight > body.clientHeight + 1, inside: panel.top >= 0 && panel.bottom <= innerHeight };
    });
    assert.deepEqual(fit, { scrolls: false, inside: true }, 'the whole image shows without scrolling');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#shelfShareAction')).opacity === '1');
    await page.screenshot({ path: path.join(output, 'share-dialog.png') });
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.action), 'share-recap-shelf', 'focus returns to the button');

    // A phone: the dialog fits.
    await page.setViewportSize({ width: 390, height: 844 });
    await share.click();
    await page.waitForFunction(() => document.querySelector('#shelfSharePreview img')?.naturalWidth === 1080, null, { timeout: 20_000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no sideways scroll at 390px');
    const panel = await page.locator('.shelf-share-panel').boundingBox();
    assert.ok(panel.x >= 0 && panel.x + panel.width <= 390, 'the dialog fits a phone');
    await page.waitForFunction(() => !document.querySelector('#shelfShareAction').disabled && getComputedStyle(document.querySelector('#shelfShareAction')).opacity === '1');
    await page.screenshot({ path: path.join(output, 'share-dialog-phone.png') });
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('Shelf share browser test passed');
} finally {
  await closePlaywright?.(browser).catch?.(() => {});
  await browser?.close().catch(() => {});
  await fixture.close();
  await stopE2EServer(server, { testName });
}
