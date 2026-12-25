// The Library on a phone: shelves, opening one, taking a book out, arranging and searching.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { BOOKS, withPhone } from './library-phone-fixture.mjs';

mkdirSync('artifacts/ux', { recursive: true });
const view = page => page.evaluate(() => document.querySelector('#libraryPage').dataset.view);
const focused = page => page.evaluate(() => { const el = document.activeElement; return el.dataset.action || el.id || el.tagName; });
const titles = (page, shelf) => page.evaluate(key => [...document.querySelectorAll(`.shelf[data-shelf="${key}"] [data-action="take-out"]`)].map(el => el.getAttribute('aria-label').split(' by ')[0]), shelf);
const edges = page => page.evaluate(() => [...document.querySelectorAll('.shelf-edge .shelf-name')].map(el => el.textContent));
const spine = id => `.shelf[data-shelf="wishlist"] [data-book-id="${id}"]`;
const wall = page => page.evaluate(() => getComputedStyle(document.querySelector('.main-content')).backgroundColor);
const shot = (page, name) => page.screenshot({ path: `artifacts/ux/library-${name}.png` });
const settle = page => page.waitForTimeout(350);

// Text against the colour behind it, nothing wider than the screen, targets big enough to tap.
const problems = page => page.evaluate(() => {
  const rgba = color => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = color; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = rgb => rgb.slice(0, 3).map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const out = [];
  const root = document.querySelector('dialog[open]') || document.querySelector('#libraryPage');
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('.book-3d, .sr-only') || !el.getClientRects().length) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (own || el.tagName === 'INPUT') {
      let back = null;
      for (let node = el; node && !back; node = node.parentElement) { const c = rgba(getComputedStyle(node).backgroundColor); if (c[3] > 0.95) back = c; }
      const [low, high] = [lum(rgba(getComputedStyle(el).color)), lum(back)].sort((a, b) => a - b);
      const ratio = (high + 0.05) / (low + 0.05);
      if (ratio < 4.5) out.push(`contrast ${el.className || el.tagName} "${el.textContent.trim().slice(0, 20)}" ${ratio.toFixed(2)}`);
    }
    if (el.tagName === 'BUTTON') {
      const box = el.getBoundingClientRect();
      const after = getComputedStyle(el, '::after');
      const extra = after.content === 'none' || after.position !== 'absolute' ? 0 : -(parseFloat(after.top) + parseFloat(after.bottom));
      if (box.height + extra < 43.5 || (box.width < 43.5 && !el.matches('.home-spine'))) out.push(`small target ${el.className || el.dataset.action} ${Math.round(box.width)}x${Math.round(box.height + extra)}`);
    }
  }
  if (document.documentElement.scrollWidth > innerWidth) out.push('the page scrolls sideways');
  return [...new Set(out)];
});

async function shelves(open) {
  const { context, page, errors, ids } = await open();
  assert.deepEqual((await edges(page)).slice(0, 3), ['Reading now', 'Want to read', `Finished in ${new Date().getFullYear()}`]);
  assert.equal(await page.locator('.shelf-ribbon').allInnerTexts().then(t => t.sort().join()), '30%,60%');

  // Open a shelf from its edge, and back again, with the keyboard in the right place.
  await page.locator('.shelf-edge button[data-shelf="wishlist"]').click();
  assert.equal(await view(page), 'open');
  assert.equal(await page.locator('h1').innerText(), 'Want to read');
  assert.equal(await page.locator('.shelf-grid .shelf-book').count(), 6);
  await page.evaluate(id => { window.LibriqStorage.updateBook(id, { rating: 4 }); window.LibriqNavigation.renderCurrentPage(); }, ids.Babel);
  assert.match((await page.locator('.shelf-marks').allInnerTexts()).join(' '), /4/);
  assert.equal(await focused(page), 'close-shelf', 'also after a redraw');
  await page.keyboard.press('Escape');
  assert.equal(await view(page), 'shelves');
  assert.equal(await focused(page), 'open-shelf');

  // Take a book out: the wall takes its colour, its place stays empty, one clear next step.
  const before = await wall(page);
  await page.locator(spine(ids.Dune)).click();
  assert.equal(await view(page), 'pulled');
  assert.equal(await focused(page), 'start-reading');
  assert.match(await page.locator('#shelfWords').innerText(), /Dune[\s\S]*Frank Herbert[\s\S]*Want to read, 490 pages/);
  await page.waitForFunction(old => getComputedStyle(document.querySelector('.main-content')).backgroundColor !== old, before);
  assert.equal(await page.locator('.shelf-gap').count(), 1);
  assert.equal(await page.locator('#bookDetailsModal').isVisible(), false);

  // A sync redraw changes nothing; putting it back returns it, the wall and the focus.
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await view(page), 'pulled');
  await page.locator('[data-action="put-back"]').click();
  assert.equal(await view(page), 'shelves');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.bookId), ids.Dune);
  await page.waitForFunction(old => getComputedStyle(document.querySelector('.main-content')).backgroundColor === old, before);

  // Another book from the shelf below swaps with it.
  await page.locator(spine(ids.Dune)).click();
  await page.locator(spine(ids.Circe)).click();
  assert.match(await page.locator('#shelfWords h2').innerText(), /Circe/);
  await page.locator('[data-action="start-reading"]').click();
  assert.equal(await page.evaluate(id => window.LibriqStorage.getBookById(id).status, ids.Circe), 'reading');
  assert.equal(await view(page), 'shelves');
  assert.ok((await titles(page, 'reading')).includes('Circe'), 'it now stands with the books you are reading');

  // Details open over the page and leave it as it was.
  await page.locator(spine(ids.Dune)).click();
  await page.locator('#shelfWords [data-action="show-book-details"]').click();
  await page.locator('#bookDetailsModal').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#bookDetailsModal').waitFor({ state: 'hidden' });
  assert.equal(await view(page), 'pulled');

  // Leaving puts the page away; coming back starts at the shelves.
  await page.evaluate(() => window.LibriqNavigation.goTo('stats'));
  await page.evaluate(() => window.LibriqNavigation.goTo('library'));
  assert.equal(await view(page), 'shelves');
  assert.deepEqual(errors, []);
  await context.close();
}

async function arranging(open) {
  const { context, page, errors } = await open();
  const choose = async (name, value) => {
    await page.locator('[data-action="arrange"]').click();
    await page.locator(`#arrangeSheet [data-name="${name}"][data-value="${value}"]`).click();
    await page.locator('#arrangeSheet').waitFor({ state: 'detached' });
  };
  // A redraw behind the sheet, from a sync say, leaves it open.
  await page.locator('[data-action="arrange"]').click();
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await page.locator('#arrangeSheet[open]').count(), 1);
  await page.locator('[data-action="close-arrange"]').click();
  await choose('sort', 'title-az');
  assert.deepEqual(await titles(page, 'wishlist'), ['Babel', 'Circe', 'Dune', 'Klara and the Sun', 'The Midnight Library', 'The Name of the Wind'].sort((a, b) => a.localeCompare(b)));
  assert.equal(await focused(page), 'arrange');
  await choose('show', 'covers');
  assert.equal(await page.locator('.home-spine').count(), 0);
  await choose('by', 'author');
  assert.ok((await edges(page)).includes('R. F. Kuang'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.deepEqual(await page.evaluate(() => { const { by, sort, show } = JSON.parse(localStorage.getItem('libriq_shelf_arrangement')); return [by, sort, show]; }), ['author', 'title-az', 'covers'], 'the choice is remembered');
  await context.close();

  // By colour, from the covers themselves.
  const second = await open();
  await second.page.locator('[data-action="arrange"]').click();
  assert.deepEqual(await problems(second.page), []);
  await second.page.keyboard.press('Escape');
  await second.page.locator('#arrangeSheet').waitFor({ state: 'detached' });
  await second.page.locator('[data-action="arrange"]').click();
  await second.page.locator('[data-value="color"]').click();
  await second.page.waitForFunction(() => {
    const row = [...document.querySelectorAll('.shelf[data-shelf="wishlist"] .home-spine')].map(el => el.getAttribute('aria-label').split(' by ')[0]);
    const order = ['Circe', 'The Name of the Wind', 'Babel', 'Klara and the Sun'].map(title => row.indexOf(title)); // yellow, green, purple, then cream
    return order.every((place, i) => !i || place > order[i - 1]);
  });
  assert.deepEqual([...errors, ...second.errors], []);
  await second.context.close();
}

async function searching(open) {
  const { context, page, errors, ids, net } = await open({ web: [['The Poppy War', 'R. F. Kuang'], ['Babel', 'R. F. Kuang'], ['Katabasis', 'R. F. Kuang'], ['Cooking with Kuang', 'A. Cook']] });
  await page.locator('#mobileSearchBtn').click();
  assert.equal(await focused(page), 'librarySearchInput');
  assert.equal(await page.locator('#searchModal').isVisible(), false, 'it searches here, not in a dialog');
  assert.equal(await view(page), 'shelves', 'the shelves stay until you type');
  await page.keyboard.type('kuang');
  assert.equal(await view(page), 'search');
  assert.equal(await page.locator('[data-row="matches"] .shelf-book').count(), 2);
  await page.locator('[data-action="add-found"]').first().waitFor();
  const found = await page.locator('[data-action="add-found"]').evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
  assert.ok(found.includes('Add The Poppy War by R. F. Kuang'));
  assert.ok(!found.some(label => label.startsWith('Add Babel')), 'a book you have is not offered again');
  assert.match(await page.locator('.shelf-found h2').first().innerText(), /More by R\. F\. Kuang/);
  await settle(page);
  assert.deepEqual(await problems(page), []);
  await shot(page, 'search');

  // A redraw while typing keeps the words and the cursor.
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await page.locator('#librarySearchInput').inputValue(), 'kuang');
  assert.equal(await focused(page), 'librarySearchInput');

  await page.locator('[data-action="add-found"]').first().click();
  await page.locator('#addBookModal').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#addBookModal').waitFor({ state: 'hidden' });

  // A match comes off the shelf, and goes back into the same search.
  await page.locator(`[data-row="matches"] [data-book-id="${ids.Babel}"]`).click();
  assert.equal(await view(page), 'pulled');
  await page.locator('#mobileSearchBtn').waitFor(); // the top bar is back for the book
  await page.locator('[data-action="put-back"]').click();
  assert.equal(await view(page), 'search');

  // When the web can't be reached it says so, and trying again works.
  net.fail = true;
  await page.locator('#librarySearchInput').fill('zzzunknown');
  await page.locator('[data-action="retry-search"]').waitFor();
  assert.deepEqual(await problems(page), []);
  net.fail = false;
  await page.locator('[data-action="retry-search"]').click();
  await page.locator('[data-action="add-found"], [data-action="open-manual-entry"]').first().waitFor();

  await page.locator('[data-action="close-search"]').click();
  assert.equal(await view(page), 'shelves');
  await page.locator('#mobileSearchBtn').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
}

// Reading, Want to Read, Finished, Favorites and Abandoned are the same bookcase, opened at a shelf.
async function statusPages(open) {
  const lastYear = { title: 'Emma', author: 'Jane Austen', status: 'finished', pageCount: 400, dateFinished: '2019-04-01', tags: [] };
  const { context, page, errors, ids } = await open({ books: [...BOOKS, lastYear, { ...lastYear, title: 'Ulysses', status: 'dnf' }] });
  const goTo = name => page.evaluate(to => window.LibriqNavigation.goTo(to), name);
  const heading = () => page.locator('.shelf-heading').innerText().then(text => text.replace(/\s+/g, ' '));
  const room = await wall(page);
  // Arranged by author, there is no "Want to read" shelf to open. The pages don't depend on it.
  await page.locator('[data-action="arrange"]').click();
  await page.locator('#arrangeSheet [data-name="by"][data-value="author"]').click();
  await page.locator('#arrangeSheet').waitFor({ state: 'detached' });

  // From the menu, as you would.
  await page.locator('#mobileMenuBtn').click();
  await page.locator('.nav-item[data-page="wishlist"]').click();
  assert.equal(await heading(), 'Want to read 6 books');
  assert.equal(await page.evaluate(() => document.querySelector('.mobile-bottom-item.active').dataset.page), 'library');
  for (const [route, text] of [['reading', 'Reading now 2 books'], ['finished', 'Finished 9 books'], ['favorites', 'Favorites 1 book'], ['abandoned', 'Set aside 1 book']]) {
    await goTo(route);
    assert.equal(await heading(), text);
    assert.equal(await wall(page), room, `${route}: the same wall as the Library`);
    await settle(page);
    assert.deepEqual(await problems(page), [], route);
    if (route === 'finished') await shot(page, 'finished-page');
  }

  // Only the order is up to you here, and it applies at once.
  await goTo('wishlist');
  await page.locator('[data-action="arrange"]').click();
  assert.equal(await page.locator('#arrangeSheet [data-name="by"], #arrangeSheet [data-name="show"]').count(), 0);
  assert.deepEqual(await problems(page), []);
  await page.locator('#arrangeSheet [data-value="title-az"]').click();
  await page.locator('#arrangeSheet').waitFor({ state: 'detached' });
  assert.match(await page.locator('.shelf-grid .shelf-book').first().getAttribute('aria-label'), /^Babel/);

  // A sync redraw stays on the page; a book comes out and goes back to it.
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await heading(), 'Want to read 6 books');
  await page.locator(`.shelf-grid [data-book-id="${ids.Dune}"]`).click();
  assert.equal(await view(page), 'pulled');
  assert.equal(await page.locator('.shelf-gap').count(), 1);
  await page.keyboard.press('Escape');
  assert.equal(await heading(), 'Want to read 6 books');

  // Searching from here and closing it comes back here.
  await page.locator('#mobileSearchBtn').click();
  assert.equal(await view(page), 'open');
  await page.keyboard.type('emma');
  assert.equal(await page.locator('[data-row="matches"] .shelf-book').count(), 1);
  await page.locator('[data-action="close-search"]').click();
  assert.equal(await heading(), 'Want to read 6 books');

  // The arrow and Escape both lead to all shelves.
  await page.locator('[data-action="close-shelf"]').click();
  assert.equal(await page.locator('h1').innerText(), 'Library');
  assert.equal(await page.evaluate(() => location.hash), '#library');

  // Starting a book leaves its page, so you follow it to the shelf it now stands on.
  await goTo('wishlist');
  await page.locator(`.shelf-grid [data-book-id="${ids.Dune}"]`).click();
  await page.locator('[data-action="start-reading"]').click();
  assert.equal(await page.locator('h1').innerText(), 'Library');
  assert.equal(await page.evaluate(id => window.LibriqStorage.getBookById(id).status, ids.Dune), 'reading');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.bookId), ids.Dune);

  // Crossing to a wide screen gives the page it has there, and back.
  await goTo('favorites');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('#libraryPage[data-wide]').waitFor();
  assert.equal(await heading(), 'Favorites 1 book');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#libraryPage:not([data-wide])').waitFor();
  assert.equal(await heading(), 'Favorites 1 book');
  assert.deepEqual(errors, []);
  await context.close();

  const none = await open({ books: [], theme: 'light' });
  for (const route of ['reading', 'wishlist', 'finished', 'favorites', 'abandoned']) {
    await none.page.evaluate(to => window.LibriqNavigation.goTo(to), route);
    assert.equal(await none.page.locator('.shelf-hint').count(), 1, route);
    await settle(none.page);
    assert.deepEqual(await problems(none.page), [], route);
    if (route === 'wishlist') await shot(none.page, 'wishlist-empty');
  }
  assert.deepEqual(none.errors, []);
  await none.context.close();
}

// Every view, both themes, a normal and a small phone.
async function looks(open, theme, width, height) {
  const { context, page, errors, ids } = await open({ theme, width, height });
  const name = `${theme}-${width}`;
  const check = async part => { await settle(page); assert.deepEqual(await problems(page), [], `${name} ${part}`); await shot(page, `${name}-${part}`); };
  await check('shelves');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const [last, bar] = await page.evaluate(() => [[...document.querySelectorAll('.shelf-edge')].at(-1).getBoundingClientRect().bottom, document.querySelector('#mobileBottomNav').getBoundingClientRect().top]);
  assert.ok(last <= bar + 1, `${name}: the last shelf clears the menu bar (${last} vs ${bar})`);
  await page.locator('.shelf-edge button[data-shelf^="finished"]').first().click();
  await check('open');
  await page.locator('[data-action="close-shelf"]').click();
  await page.locator(spine(ids.Dune)).click();
  await check('taken-out');
  await page.locator('[data-action="put-back"]').click();
  await page.locator('[data-action="arrange"]').click();
  await check('arrange');
  assert.deepEqual(errors, []);
  await context.close();
}

async function emptyAndWide(open) {
  const { context, page, errors } = await open({ books: [] });
  await settle(page);
  assert.equal(await view(page), 'empty');
  assert.deepEqual(await problems(page), []);
  await shot(page, 'empty');
  await page.locator('.shelf-first .home-btn').click();
  await page.locator('#searchModal').waitFor();
  assert.deepEqual(errors, []);
  await context.close();

  // Wider screens have a layout of their own, and crossing over redraws it.
  const wide = await open({ width: 1280, height: 800 });
  assert.equal(await wide.page.locator('#libraryPage[data-wide]').count(), 1);
  await wide.page.setViewportSize({ width: 390, height: 800 });
  await wide.page.locator('#libraryPage:not([data-wide])').waitFor();
  await wide.page.setViewportSize({ width: 1280, height: 800 });
  await wide.page.locator('#libraryPage[data-wide]').waitFor();
  assert.deepEqual(wide.errors, []);
  await wide.context.close();

  // A big library draws in parts.
  const many = Array.from({ length: 300 }, (_, i) => ({ ...BOOKS[i % BOOKS.length], title: `Book ${i}`, author: `Author ${i}`, status: 'wishlist' }));
  const big = await open({ books: many });
  assert.ok(await big.page.locator('.home-spine').count() <= 80);
  await big.page.locator('.shelf-edge button[data-shelf="wishlist"]').click();
  assert.equal(await big.page.locator('.shelf-grid .shelf-book').count(), 60);
  await big.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await big.page.waitForFunction(() => document.querySelectorAll('.shelf-grid .shelf-book').length >= 120);
  assert.deepEqual(big.errors, []);
  await big.context.close();
}

await withPhone('library-phone-browser', async open => {
  const results = await Promise.allSettled([shelves(open), arranging(open), searching(open), emptyAndWide(open), statusPages(open)]);
  results.push(...await Promise.allSettled([looks(open, 'dark', 390, 844), looks(open, 'light', 390, 844), looks(open, 'dark', 320, 568), looks(open, 'light', 320, 568)]));
  const failed = results.filter(r => r.status === 'rejected');
  failed.forEach(r => console.error(String(r.reason.stack).split('\n').filter(line => !/node_modules|node:internal/.test(line)).slice(0, 24).join('\n')));
  assert.equal(failed.length, 0, `${failed.length} parts failed`);
});
