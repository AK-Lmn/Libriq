// Three layout glitches found in the UI audit, checked in a real browser:
//  - the Quotes header drew a bordered box with no padding, and on a phone a
//    flex-basis became a 320px height, so the title spilled out of an empty box;
//  - the Book Details Close button stretched across the header, and the sticky
//    action bar floated 64px above the bottom of the screen with content showing
//    underneath it;
//  - on a phone the ESC key hint squeezed the search placeholder to "...or ISBI".
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';

const testName = 'ui-layout-browser';
const server = startE2EServer({ testName });

let browser;
try {
  const baseUrl = await waitForServer(server, { testName });
  browser = await chromium.launch({ headless: true });

  async function openApp(options) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page, { testName });
    await page.evaluate(() => {
      window.LibriqE2E.seedAuth('layout-reader', 'layout@example.test', 'Layout Reader');
      window.LibriqE2E.enableAccountMode();
      window.LibriqSyncBeta.setEnabled(false);
      const quote = n => ({ id: `q${n}`, text: `A saved passage number ${n}, long enough to wrap onto a second line when the column is narrow.`, page: n, createdAt: new Date().toISOString() });
      window.LibriqE2E.addBook({
        title: 'Layout Book', author: 'A. Writer', status: 'reading', pageCount: 300, currentPage: 40,
        description: 'A long description. '.repeat(60), quotes: [quote(1), quote(2)], notes: 'A note.',
      });
    });
    return { context, page, errors };
  }

  // 1. Quotes header: the shared page header, not a box, on a desktop and a phone.
  for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const { context, page, errors } = await openApp({ viewport });
    await page.evaluate(() => window.LibriqNavigation.goTo('quotes'));
    await page.waitForSelector('#quotesPage .page-header');
    const m = await page.evaluate(() => {
      const header = document.querySelector('#quotesPage .page-header');
      const title = header.querySelector('.page-title');
      const total = header.querySelector('.quotes-total');
      const h = header.getBoundingClientRect();
      const t = title.getBoundingClientRect();
      const c = total.getBoundingClientRect();
      const style = getComputedStyle(header);
      return { height: h.height, titleAbove: t.top - h.top, titleBelow: h.bottom - t.bottom, countRight: c.right, width: innerWidth, border: parseFloat(style.borderTopWidth), padding: parseFloat(style.paddingTop), placeholder: document.querySelector('#quotesSearchInput').placeholder };
    });
    assert.ok(m.placeholder.length <= 28, `${name}: the search placeholder "${m.placeholder}" is too long for a phone`);
    assert.equal(m.border, 0, `${name}: the header is not a bordered box`);
    assert.ok(m.titleAbove >= 0 && m.titleBelow >= 0, `${name}: the title stays inside the header`);
    assert.ok(m.height < 200, `${name}: the header is ${Math.round(m.height)}px tall, it should hug its content`);
    assert.ok(m.countRight <= m.width, `${name}: the saved-quote count is on screen`);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 2. Book Details: a compact Close button, and an action bar flush with the screen edge.
  {
    const { context, page, errors } = await openApp({ viewport: { width: 1440, height: 620 } });
    await page.evaluate(() => window.LibriqNavigation.goTo('dashboard'));
    await page.locator('[data-action="show-book-details"]').first().click();
    await page.waitForSelector('#bookDetailsModal .book-details-footer', { state: 'visible' });
    // Measure the settled dialog: during its open animation (scale 0.97 to 1) the bar is
    // briefly up to a pixel off, which says nothing about where it rests.
    await page.evaluate(() => Promise.all(document.querySelector('#bookDetailsModal .book-details-modal').getAnimations().map(a => a.finished)));
    const d = await page.evaluate(() => {
      const close = document.querySelector('#bookDetailsModal .modal-close').getBoundingClientRect();
      const footer = document.querySelector('#bookDetailsModal .book-details-footer').getBoundingClientRect();
      const modal = document.querySelector('#bookDetailsModal .book-details-modal').getBoundingClientRect();
      const under = document.elementFromPoint(footer.left + footer.width / 2, innerHeight - 4);
      return { closeWidth: close.width, footerBottom: footer.bottom, modalHeight: modal.height, vh: innerHeight, underFooter: Boolean(under?.closest('.book-details-footer')) };
    });
    assert.ok(d.modalHeight > d.vh, 'the dialog is taller than the screen, so the bar has to stick');
    assert.ok(d.closeWidth < 200, `the Close button is ${Math.round(d.closeWidth)}px wide, it should hug its label`);
    assert.ok(Math.abs(d.footerBottom - d.vh) <= 1, `the action bar ends ${(d.vh - d.footerBottom).toFixed(2)}px above the bottom of the screen, it should be flush`);
    assert.ok(d.underFooter, 'nothing shows through below the action bar');
    // Scrolled to the end, the dialog still has room below it.
    const end = await page.evaluate(() => {
      const overlay = document.querySelector('#bookDetailsModal');
      overlay.scrollTop = overlay.scrollHeight;
      const modal = document.querySelector('#bookDetailsModal .book-details-modal').getBoundingClientRect();
      return { room: innerHeight - modal.bottom };
    });
    assert.ok(end.room >= 24, `only ${Math.round(end.room)}px below the dialog once scrolled to the end`);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 3. Search on a phone: no keyboard hint on touch, and a placeholder that fits.
  {
    const { context, page, errors } = await openApp({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await page.evaluate(() => window.LibriqNavigation.goTo('dashboard'));
    await page.locator('[data-action="open-search"]:visible').first().click();
    await page.waitForSelector('#searchInput', { state: 'visible' });
    const s = await page.evaluate(() => {
      const kbd = document.querySelector('#closeSearch kbd');
      const x = document.querySelector('#closeSearch .search-close-x');
      const input = document.querySelector('#searchInput');
      const button = document.querySelector('#closeSearch').getBoundingClientRect();
      return { kbdShown: getComputedStyle(kbd).display !== 'none', xShown: Boolean(x) && getComputedStyle(x).display !== 'none', placeholder: input.placeholder, buttonSize: Math.min(button.width, button.height) };
    });
    assert.equal(s.kbdShown, false, 'no ESC key hint on a touch screen');
    assert.equal(s.xShown, true, 'a close icon instead');
    assert.ok(s.buttonSize >= 36, `the close target is ${Math.round(s.buttonSize)}px`);
    assert.ok(s.placeholder.length <= 26, `the placeholder "${s.placeholder}" is too long for a phone`);
    assert.deepEqual(errors, []);
    await context.close();
  }

  console.log('UI layout browser test passed');
} finally {
  await closePlaywright(browser, [], { testName });
  await stopE2EServer(server, { testName });
}
