// The five moments in the phone Library that move: coming from Home, taking a book out and
// putting it back, arranging, opening a shelf, and searching.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { BOOKS, withPhone } from './library-phone-fixture.mjs';

const FRAMES = process.env.LIBRARY_MOTION_FRAMES; // a folder to save frames in, to look at the motion
const scene = page => page.evaluate(() => document.querySelector('#libraryPage')?.dataset.scene || '');
// Holds the scene at a moment, so a check never races the clock.
const at = (page, ms) => page.evaluate(ms => document.getAnimations().filter(a => a.id === 'shelf').forEach(a => { a.pause(); a.currentTime = ms; }), ms);
const finish = async page => {
  await page.evaluate(() => document.getAnimations().filter(a => a.id === 'shelf').forEach(a => a.finish()));
  await page.waitForFunction(() => !document.querySelector('#libraryPage').dataset.scene);
};
async function frames(page, name, times) {
  if (!FRAMES) return;
  mkdirSync(FRAMES, { recursive: true });
  for (const ms of times) { await at(page, ms); await page.screenshot({ path: `${FRAMES}/${name}-${String(ms).padStart(4, '0')}.png` }); }
}
const box = (page, selector) => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; }, selector);
const near = (a, b, by, message) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) <= by, `${message} (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
// After a scene nothing it used is left behind.
const clean = async page => assert.equal(await page.evaluate(() => document.querySelectorAll('.shelf-ghost, .shelf-flight, .home-flight-title').length), 0, 'nothing is left over');
const spine = (id, shelf = 'wishlist') => `#shelfBody .shelf[data-shelf="${shelf}"] [data-book-id="${id}"]`;
const quiet = page => page.waitForTimeout(500); // covers and their colours arrive

async function fromHome(open) {
  const { context, page, errors } = await open({ motion: true, route: 'dashboard' });
  await page.waitForTimeout(900);
  const start = await box(page, '.home-book[data-place="front"] .book-3d');
  const id = await page.evaluate(() => document.querySelector('.home-book[data-place="front"]').dataset.bookId);
  await page.locator('.mobile-bottom-item[data-route="library"], #mobileBottomNav [data-page="library"], #mobileBottomNav >> text=Library').first().click();
  await page.waitForSelector('#libraryPage');
  assert.equal(await scene(page), 'enter');
  assert.ok(await page.evaluate(() => document.getAnimations().some(a => a.effect.pseudoElement === '::before' && /translateX/.test(a.effect.getKeyframes()[0].transform))), 'the ribbon slides over from Home');
  await at(page, 0);
  near(await box(page, `${spine(id, 'reading')} .book-3d`), start, 6, 'your book starts where it stood on Home');
  await frames(page, 'm1', [0, 150, 300, 450, 600, 900]);
  await finish(page);
  await clean(page);
  assert.deepEqual(errors, []);
  await context.close();
}

async function outAndBack(open) {
  const { context, page, errors, ids } = await open({ motion: true });
  await finish(page);
  await quiet(page);
  const from = await box(page, spine(ids.Dune));
  await page.locator(spine(ids.Dune)).click();
  assert.equal(await scene(page), 'pull');
  await at(page, 0);
  near(await box(page, '.shelf-stage .b3d-spine'), from, 24, 'the book starts where its spine stood');
  await frames(page, 'm2-out', [0, 120, 260, 420, 600, 780]);
  await finish(page);
  await clean(page);
  await quiet(page);
  await page.locator('[data-action="put-back"]').click();
  assert.equal(await scene(page), 'back');
  await frames(page, 'm2-back', [0, 150, 300, 450, 600, 700]);
  await at(page, 618);
  near(await box(page, '.shelf-flight .b3d-spine'), from, 24, 'and lands there again');
  await finish(page);
  await clean(page);

  // A sync halfway leaves the book on its way; one that changed something shows the end at once.
  await page.locator(spine(ids.Circe)).click();
  await at(page, 200);
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await scene(page), 'pull');
  await page.evaluate(id => { window.LibriqStorage.updateBook(id, { title: 'Circe, renamed' }); window.LibriqNavigation.renderCurrentPage(); }, ids.Circe);
  assert.equal(await scene(page), '');
  assert.equal(await page.evaluate(() => document.querySelector('#libraryPage').dataset.view), 'pulled');
  await clean(page);
  assert.deepEqual(errors, []);
  await context.close();
}

async function arrange(open) {
  const { context, page, errors, ids } = await open({ motion: true });
  await finish(page);
  await quiet(page);
  const before = await box(page, spine(ids.Babel));
  await page.locator('[data-action="arrange"]').click();
  await page.locator('[data-value="title-az"]').click();
  assert.equal(await scene(page), 'arrange');
  await at(page, 0);
  near(await box(page, spine(ids.Babel)), before, 12, 'every book starts where it stood');
  await frames(page, 'm3', [0, 150, 300, 450, 600, 840]);
  await finish(page);
  assert.ok((await box(page, spine(ids.Babel))).x < before.x - 50, 'and ends in its new place');
  await clean(page);
  assert.deepEqual(errors, []);
  await context.close();
}

async function openShelf(open) {
  const { context, page, errors, ids } = await open({ motion: true });
  await finish(page);
  await quiet(page);
  const from = await box(page, spine(ids.Circe));
  await page.locator('.shelf-edge button[data-shelf="wishlist"]').click();
  assert.equal(await scene(page), 'open');
  await at(page, 0);
  near(await box(page, `#shelfBody .shelf-grid [data-book-id="${ids.Circe}"] .b3d-spine`), from, 24, 'a cover starts as its spine');
  await frames(page, 'm4', [0, 150, 300, 450, 600, 850]);
  await finish(page);
  await clean(page);
  await page.locator('[data-action="close-shelf"]').click();
  assert.equal(await scene(page), 'close');
  await finish(page);
  await clean(page);
  assert.deepEqual(errors, []);
  await context.close();
}

async function search(open) {
  const { context, page, errors, ids } = await open({ motion: true, web: [['Katabasis', 'R. F. Kuang']] });
  await finish(page);
  await quiet(page);
  const from = await box(page, spine(ids.Babel));
  await page.locator('#mobileSearchBtn').click();
  await page.keyboard.type('k');
  assert.equal(await scene(page), 'search');
  await finish(page);
  await page.locator('#librarySearchInput').fill('');
  await finish(page).catch(() => {});
  await page.locator('#librarySearchInput').fill('kuang');
  await at(page, 0);
  near(await box(page, `[data-row="matches"] [data-book-id="${ids.Babel}"] .b3d-spine`), from, 60, 'a match comes from its shelf');
  await frames(page, 'm5', [0, 120, 240, 360, 480, 640]);
  await finish(page);
  await clean(page);
  assert.deepEqual(errors, []);
  await context.close();
}

async function lessMotion(open) {
  const { context, page, ids } = await open();
  await page.locator(spine(ids.Dune)).click();
  assert.equal(await scene(page), '', 'with reduced motion the book is simply out');
  assert.equal(await page.evaluate(() => document.getAnimations().filter(a => a.id === 'shelf' && a.effect.getKeyframes().some(k => k.translate || k.transform)).length), 0);
  await context.close();
}

assert.ok(BOOKS.length);
await withPhone('library-motion-browser', async open => {
  const results = await Promise.allSettled([fromHome, outAndBack, arrange, openShelf, search, lessMotion].map(part => part(open)));
  const failed = results.filter(r => r.status === 'rejected');
  failed.forEach(r => console.error(String(r.reason.stack).split('\n').filter(line => !/node_modules|node:internal/.test(line)).slice(0, 14).join('\n')));
  assert.equal(failed.length, 0, `${failed.length} parts failed`);
});
