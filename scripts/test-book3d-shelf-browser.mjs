// The 3D shelf, in a real page (render-only: the real stylesheets, cover builder and shelf renderer).
// - books stand with the spine out, one slot each, no overlap, nothing past the row
// - pointing at a book (or tabbing to it) pulls it out to show the cover, without moving its neighbours
// - Enter and Space open the book; every book can be reached from the keyboard
// - reduced motion: the book still comes out, without the animation
// - a phone gets shorter shelves instead of a sideways scroll
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startBook3dFixture } from './book3d-fixture.mjs';

const fixture = await startBook3dFixture();
const browser = await chromium.launch({ headless: true });

const STATUSES = ['reading', 'finished', 'wishlist', 'dnf'];
const BOOKS = Array.from({ length: 14 }, (_, i) => ({
  id: `shelf-${i}`, title: `Shelf Book ${i + 1}`, author: i % 5 === 4 ? '' : `Author ${i + 1}`,
  status: STATUSES[i % 4], pageCount: 90 + i * 70, currentPage: i % 4 === 0 ? 30 + i * 10 : 0,
  isFavorite: i === 2, rating: i % 4 === 1 ? 4 : 0,
  coverUrl: i % 3 === 0 ? '/assets/icons/icon-192.png' : '',
}));

async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, ...options });
  const page = await context.newPage();
  await page.goto(fixture.origin, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__b3dReady === true);
  await page.evaluate(books => {
    document.documentElement.dataset.theme = document.documentElement.dataset.theme || 'dark';
    const stage = document.getElementById('stage');
    stage.style.padding = '24px 0';
    stage.innerHTML = '<div id="grid" class="books-shelf-mode"></div>';
    window.opened = [];
    window.b3d.shelf.renderBookshelfView(books, document.getElementById('grid'), window.b3d.Utils, { showBookDetails: id => window.opened.push(id) });
    return document.fonts.ready;
  }, BOOKS);
  await page.waitForTimeout(250);
  return { context, page };
}

const hit = (page, x, y) => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('.b3d-face')?.className || '', [x, y]);
const rect = (page, selector, index = 0) => page.locator(selector).nth(index).evaluate(el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; });

try {
  // Rest state, desktop.
  {
    const { context, page } = await open();
    const info = await page.evaluate(() => [...document.querySelectorAll('.book-spine')].map(el => {
      const r = el.getBoundingClientRect();
      return { role: el.getAttribute('role'), tab: el.tabIndex, label: el.getAttribute('aria-label'), left: r.left, right: r.right, bottom: r.bottom,
        spineVar: parseFloat(el.style.getPropertyValue('--spine-w')), has3d: Boolean(el.querySelector('.book-3d .b3d-front')), row: el.parentElement.className };
    }));
    assert.equal(info.length, BOOKS.length);
    for (const [i, spine] of info.entries()) {
      assert.equal(spine.role, 'button'); assert.equal(spine.tab, 0); assert.ok(spine.has3d, `book ${i} is a 3D book`);
      assert.ok(Math.abs((spine.right - spine.left) - spine.spineVar) < 0.5, `book ${i}: the slot is as wide as its spine`);
      assert.match(spine.label, /^Shelf Book \d+ by /);
    }
    assert.match(info[0].label, /reading, \d+% read$/); assert.match(info[1].label, /finished, rated 4 of 5$/);
    assert.match(info[2].label, /want to read$/); assert.match(info[3].label, /set aside$/);
    assert.match(info[4].label, /by Unknown author/);
    // Same row: no overlap, and sitting on one baseline.
    const rows = [...new Set(info.map(s => s.row))];
    assert.ok(rows.length >= 1);
    for (let i = 1; i < info.length; i++) if (Math.abs(info[i].bottom - info[i - 1].bottom) < 1) assert.ok(info[i].left >= info[i - 1].right, `slots ${i - 1} and ${i} do not overlap`);
    // The face you see is the spine, with the title on it.
    const box = await rect(page, '.book-spine', 5);
    // The slot takes the pointer (the wide book is pointer-events: none), so check the faces' geometry:
    // the spine face fills the slot, and the cover is edge-on.
    const faces = () => page.locator('.book-spine').nth(5).evaluate(el => {
      const w = selector => el.querySelector(selector).getBoundingClientRect().width;
      return { spine: w('.b3d-spine'), front: w('.b3d-front') };
    });
    const rest = await faces();
    assert.ok(Math.abs(rest.spine - box.width) < box.width * 0.2, `the spine face (${rest.spine.toFixed(1)}px) fills its slot (${box.width.toFixed(1)}px)`);
    assert.ok(rest.front < 3, `the cover is edge-on at rest (${rest.front.toFixed(1)}px)`);
    assert.equal(await page.locator('.book-spine').nth(5).locator('.b3d-spine-title').textContent(), 'Shelf Book 6');
    // Fewer than ten to a shelf is fine; never more.
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.bookshelf-spines')].every(row => row.children.length <= 10)));
    // The row never pushes the page sideways.
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);

    // Pointing pulls the book out and shows its cover, and nothing else moves.
    const before = await rect(page, '.book-spine', 6);
    await page.locator('.book-spine').nth(5).hover();
    await page.waitForTimeout(700);
    const object = await rect(page, '.book-spine:nth-child(6) .b3d-front');
    assert.match(await hit(page, object.left + object.width / 2, object.top + object.height / 2), /b3d-front/, 'the cover faces the viewer once pulled out');
    assert.ok(object.width > box.width * 2, `pulled-out cover (${object.width.toFixed(0)}px) is much wider than the spine (${box.width.toFixed(0)}px)`);
    const after = await rect(page, '.book-spine', 6);
    assert.equal(after.left, before.left, 'neighbours do not move');
    assert.equal(await page.locator('.book-spine:hover').count(), 1, 'only the pointed-at book reacts');
    // The cover stays under the pointer: moving onto it keeps the book out.
    await page.mouse.move(object.left + object.width * 0.7, object.top + object.height / 2);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.book-spine:hover').count(), 1, 'moving over the cover keeps the book pulled out');
    // Clicking opens it.
    await page.mouse.click(object.left + object.width * 0.7, object.top + object.height / 2);
    assert.deepEqual(await page.evaluate(() => window.opened), ['shelf-5']);
    // Moving away puts it back.
    await page.mouse.move(5, 5);
    await page.waitForTimeout(700);
    const back = await faces();
    assert.ok(back.front < 3 && Math.abs(back.spine - box.width) < box.width * 0.2, 'it goes back on the shelf');
    await context.close();
  }

  // Keyboard: every book is reachable; focus pulls it out; Enter and Space open it.
  {
    const { context, page } = await open();
    await page.locator('.book-spine').first().focus();
    const seen = [];
    for (let i = 0; i < BOOKS.length; i++) {
      seen.push(await page.evaluate(() => document.activeElement?.dataset?.bookId));
      if (i < BOOKS.length - 1) await page.keyboard.press('Tab');
    }
    assert.deepEqual(seen, BOOKS.map(b => b.id), 'Tab reaches every book, in order');
    await page.locator('.book-spine').nth(2).focus();
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
    await page.waitForTimeout(700);
    const front = await rect(page, '.book-spine:nth-child(3) .b3d-front');
    assert.match(await hit(page, front.left + front.width / 2, front.top + front.height / 2), /b3d-front/, 'keyboard focus pulls the book out');
    await page.keyboard.press('Enter'); await page.keyboard.press('Space');
    assert.deepEqual(await page.evaluate(() => window.opened), ['shelf-2', 'shelf-2']);
    await context.close();
  }

  // Reduced motion: the book still comes out, with no animation.
  {
    const { context, page } = await open({ reducedMotion: 'reduce' });
    const duration = await page.locator('.book-spine .book-3d-object').first().evaluate(el => parseFloat(getComputedStyle(el).transitionDuration));
    assert.ok(duration <= 0.001, `no animation under reduced motion, got ${duration}s`); // the base stylesheet uses 1e-5s for "none"
    await page.locator('.book-spine').nth(3).hover();
    await page.waitForTimeout(100);
    const front = await rect(page, '.book-spine:nth-child(4) .b3d-front');
    assert.match(await hit(page, front.left + front.width / 2, front.top + front.height / 2), /b3d-front/, 'pulled out at once, no waiting for an animation');
    await context.close();
  }

  // Light theme and a phone.
  {
    const { context, page } = await open({ viewport: { width: 320, height: 640 } });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no sideways scroll at 320px');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.bookshelf-spines')].map(r => ({ n: r.children.length, right: Math.max(...[...r.children].map(c => c.getBoundingClientRect().right)) })));
    assert.ok(rows.length > 2, `a phone gets several shelves, got ${rows.length}`);
    assert.ok(rows.every(r => r.right <= 320), `spines stay inside the screen: ${JSON.stringify(rows)}`);
    await context.close();
  }
  console.log('Book 3D shelf browser test passed');
} finally {
  await browser.close().catch(() => {});
  await fixture.close();
}
