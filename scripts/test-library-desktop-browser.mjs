// The Library on a wide screen: the shelves, the panel beside them, arranging, the search field on
// the sidebar and the ribbon that marks where you are.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { BOOKS, withPhone } from './library-phone-fixture.mjs';

mkdirSync('artifacts/ux', { recursive: true });
const view = page => page.evaluate(() => document.querySelector('#libraryPage').dataset.view);
const focused = page => page.evaluate(() => { const el = document.activeElement; return el.dataset.action || el.id || el.tagName; });
const pulled = page => page.locator('.shelf-panel .home-title').innerText();
const active = page => page.evaluate(() => [...document.querySelectorAll('.nav-item.active')].map(el => el.dataset.page).join());
const title = page => page.locator('.shelf-title').innerText();
const settle = page => page.waitForTimeout(350);
const wish = id => `.shelf[data-shelf="wishlist"] [data-book-id="${id}"]`;

// Text against the colour behind it, the sidebar included, and nothing wider than the screen.
const problems = page => page.evaluate(() => {
  const rgba = color => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = color; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = rgb => rgb.slice(0, 3).map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const out = [];
  const dialog = document.querySelector('dialog[open]');
  for (const el of dialog ? dialog.querySelectorAll('*') : document.querySelectorAll('#libraryPage *, #sidebar *')) {
    if (el.closest('.book-3d, .sr-only') || !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && el.tagName !== 'INPUT') continue;
    const ribbon = el.closest('.nav-item.active');
    let back = ribbon && rgba(getComputedStyle(ribbon, '::before').backgroundColor);
    for (let node = el; node && !back; node = node.parentElement) { const c = rgba(getComputedStyle(node).backgroundColor); if (c[3] > 0.95) back = c; }
    const [low, high] = [lum(rgba(getComputedStyle(el).color)), lum(back)].sort((a, b) => a - b);
    const ratio = (high + 0.05) / (low + 0.05);
    if (ratio < 4.5) out.push(`contrast ${el.className || el.tagName} "${el.textContent.trim().slice(0, 20)}" ${ratio.toFixed(2)}`);
  }
  if (document.documentElement.scrollWidth > innerWidth) out.push('the page scrolls sideways');
  return [...new Set(out)];
});

async function panel(open) {
  const { context, page, errors, ids } = await open({ width: 1440, height: 900 });
  assert.equal(await active(page), 'library');
  const order = await page.evaluate(() => [...document.querySelectorAll('.shelf[data-shelf="wishlist"] [data-book-id]')].map(el => el.dataset.bookId));
  await page.locator(wish(ids.Circe)).click();
  assert.equal(await view(page), 'shelves', 'the shelves stay beside it');
  assert.equal(await pulled(page), 'Circe');
  assert.equal(await focused(page), 'start-reading');
  const [shelf, side] = await page.evaluate(() => ['.shelf[data-shelf="wishlist"]', '.shelf-panel'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.right]; }));
  assert.ok(shelf[0] < side[0] && side[1] <= 1441, `the panel stands on the right (${shelf} ${side})`);

  // The arrow keys walk along the shelf and stop at its end; Escape puts the book back.
  const names = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name]));
  await page.keyboard.press('ArrowRight');
  assert.equal(await pulled(page), names[order[order.indexOf(ids.Circe) + 1]]);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await pulled(page), 'Circe');
  for (let i = 0; i < order.length + 2; i++) await page.keyboard.press('ArrowLeft');
  assert.equal(await pulled(page), names[order[0]], 'the first book is the end of the walk');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.shelf-panel').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.bookId), order[0], 'the keyboard is back on the book');

  // Another book, then a redraw behind your back: the panel stays.
  await page.locator(wish(ids.Dune)).click();
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await pulled(page), 'Dune');
  await page.locator('.shelf-panel [data-action="start-reading"]').click();
  assert.equal(await page.evaluate(id => window.LibriqStorage.getBookById(id).status, ids.Dune), 'reading');
  assert.equal(await page.locator('.shelf-panel').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
}

async function searching(open) {
  const { context, page, errors } = await open({ width: 1440, height: 900, route: 'dashboard', web: [['The Poppy War', 'R. F. Kuang'], ['Something Else', 'N. Body']] });
  // Ctrl+K from any page goes to the field, and typing opens the Library with the answer.
  await page.keyboard.press('Control+k');
  assert.equal(await focused(page), 'sidebarSearchInput');
  await page.keyboard.type('kuang');
  await page.waitForSelector('#libraryPage[data-view="search"]');
  assert.equal(await focused(page), 'sidebarSearchInput', 'you can go on typing');
  assert.equal(await page.locator('#sidebarSearchInput').inputValue(), 'kuang', 'nothing typed is lost');
  assert.equal(await title(page), 'Results for kuang');
  assert.equal(await page.locator('.shelf-total').innerText(), '2 on your shelves');
  await page.locator('[data-action="add-found"]').first().waitFor();
  assert.equal(await page.locator('.shelf-found h2').first().innerText(), 'More by R. F. Kuang');
  assert.deepEqual(await problems(page), []);
  await page.screenshot({ path: 'artifacts/ux/library-desktop-search.png' });

  await page.keyboard.press('Escape');
  assert.equal(await view(page), 'shelves');
  assert.equal(await page.locator('#sidebarSearchInput').inputValue(), '');
  assert.equal(await page.locator('#sidebarSearchClear').isVisible(), false);
  // Leaving the page forgets the search.
  await page.locator('#sidebarSearchInput').fill('dune');
  await page.locator('.nav-item[data-page="dashboard"]').click();
  assert.equal(await page.locator('#sidebarSearchInput').inputValue(), '');

  // The Library's search answers first, the dialog is for adding.
  await page.locator('#openSearch').click();
  await page.locator('#searchModal').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
}

async function arranging(open) {
  const { context, page, errors, ids } = await open({ width: 1440, height: 900 });
  await page.locator('.shelf-arrange').click();
  await page.locator('#arrangeSheet [data-value="author"][data-name="by"]').click();
  assert.equal(await page.locator('#arrangeSheet').isVisible(), true, 'it stays open, so you can watch');
  assert.equal(await page.locator('#arrangeSheet [data-value="author"][data-name="by"]').getAttribute('aria-pressed'), 'true');
  assert.ok((await page.locator('.shelf-edge .shelf-name').allTextContents()).includes('R. F. Kuang'));
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await page.locator('#arrangeSheet').isVisible(), true, 'also after a redraw');
  assert.deepEqual(await problems(page), []);
  await page.keyboard.press('Escape');
  await page.locator('#arrangeSheet').waitFor({ state: 'detached' });
  assert.equal(await focused(page), 'arrange');
  assert.ok(ids.Dune);
  assert.deepEqual(errors, []);
  await context.close();
}

// Rearranging twice, as "Color" does once it has read the covers, must not cut the first move short.
async function colorGlide(open) {
  const { context, page, errors } = await open({ width: 1440, height: 900, motion: true });
  await settle(page);
  await page.locator('.shelf-arrange').click();
  await page.locator('#arrangeSheet [data-value="color"]').click();
  await page.waitForTimeout(120);
  const moving = await page.evaluate(() => document.getAnimations().filter(a => a.effect?.target?.closest?.('#shelfBody') && a.playState === 'running').length);
  assert.ok(moving > 0, 'the books are on their way');
  await page.waitForFunction(() => !document.querySelector('#libraryPage').dataset.scene);
  assert.equal(await page.locator('.shelf-ghost, .shelf-flight').count(), 0, 'nothing is left over');
  assert.deepEqual(errors, []);
  await context.close();
}

async function statusPages(open) {
  const lots = Array.from({ length: 60 }, (_, i) => ({ ...BOOKS[i % BOOKS.length], title: `Book ${i}`, status: 'wishlist' }));
  const { context, page, errors } = await open({ width: 1280, height: 800, motion: true, books: [...BOOKS, ...lots] });
  await page.waitForFunction(() => !document.querySelector('#libraryPage').dataset.scene);
  // What doesn't fit is behind "All"; every book you see is whole.
  const row = await page.evaluate(() => {
    const el = document.querySelector('.shelf[data-shelf="wishlist"] .shelf-row');
    const right = el.getBoundingClientRect().right;
    const shown = [...el.children].filter(li => li.offsetWidth);
    return { cut: shown.filter(li => li.getBoundingClientRect().right > right + 1).length, rest: el.querySelector('.shelf-rest')?.innerText, count: shown.length };
  });
  assert.equal(row.cut, 0, JSON.stringify(row));
  assert.match(row.rest, /66/);

  for (const [route, name] of [['reading', 'Reading now'], ['wishlist', 'Want to read'], ['finished', 'Finished'], ['favorites', 'Favorites']]) {
    await page.locator(`.nav-item[data-page="${route}"]`).click();
    const slides = await page.evaluate(() => document.getAnimations().some(a => a.effect.pseudoElement === '::before' && /translate/.test(a.effect.getKeyframes()[0].transform || '')));
    assert.equal(slides, true, `${route}: the ribbon slides there`);
    assert.equal(await active(page), route);
    assert.equal(await title(page), name);
    assert.equal(await page.locator('.shelf-back').count(), 0, 'the sidebar is the way back');
    await page.waitForFunction(() => !document.querySelector('#libraryPage').dataset.scene);
  }
  await page.keyboard.press('Escape');
  // A book out on its own page stands beside the covers.
  await page.evaluate(() => window.LibriqNavigation.goTo('wishlist'));
  await page.waitForFunction(() => !document.querySelector('#libraryPage').dataset.scene);
  await page.locator('.shelf-grid .shelf-book').first().click();
  assert.equal(await page.locator('.shelf-panel').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
}

async function looks(open, theme, width, height) {
  const { context, page, errors, ids } = await open({ theme, width, height });
  const name = `${theme}-${width}`;
  const check = async part => { await settle(page); assert.deepEqual(await problems(page), [], `${name} ${part}`); await page.screenshot({ path: `artifacts/ux/library-desktop-${name}-${part}.png` }); };
  await check('shelves');
  await page.locator(wish(ids.Dune)).click();
  await check('panel');
  await page.locator('.panel-close').click();
  await page.locator('.shelf-arrange').click();
  await check('arrange');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.LibriqNavigation.goTo('finished'));
  await check('finished');
  assert.deepEqual(errors, []);
  await context.close();
}

await withPhone('library-desktop-browser', async open => {
  const results = await Promise.allSettled([panel(open), searching(open), arranging(open), colorGlide(open)]);
  results.push(...await Promise.allSettled([statusPages(open), looks(open, 'dark', 1440, 900), looks(open, 'light', 1440, 900), looks(open, 'dark', 820, 1100), looks(open, 'light', 1100, 700)]));
  const failed = results.filter(r => r.status === 'rejected');
  failed.forEach(r => console.error(String(r.reason.stack).split('\n').filter(line => !/node_modules|node:internal/.test(line)).slice(0, 24).join('\n')));
  assert.equal(failed.length, 0, `${failed.length} parts failed`);
});
