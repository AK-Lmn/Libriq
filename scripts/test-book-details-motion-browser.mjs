// Opening Book details: the book travels from the shelf you tapped to its shelf here. Nothing
// moves under reduced motion. A saved quote drops into place.
import assert from 'node:assert/strict';
import { BOOKS, withPhone } from './library-phone-fixture.mjs';

await withPhone('book-details-motion-browser', async open => {
  const { page } = await open({ motion: true, books: BOOKS });
  await page.evaluate(() => window.LibriqNavigation.goTo('dashboard'));
  await page.waitForTimeout(900);
  const id = await page.locator('.home-book[data-place="front"]').getAttribute('data-book-id');
  const start = await page.evaluate(bookId => {
    window.Library.showDetailsModal(bookId);
    const box = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.bottom, r.height]; };
    const from = document.querySelector(`.home-book[data-book-id="${bookId}"] .book-3d`);
    const book = document.querySelector('.book-details-book');
    return { from: box(from), to: box(book.querySelector('.book-3d')), running: book.getAnimations().length };
  }, id);
  assert.equal(start.running, 1, 'the book moves');
  start.from.forEach((value, i) => assert.ok(Math.abs(value - start.to[i]) < 12, `it starts where it was: ${JSON.stringify(start)}`));
  if (process.env.FRAMES) for (let i = 0; i < 6; i += 1) await page.screenshot({ path: `artifacts/look/open-${i}.png` });
  await page.waitForTimeout(1300);
  assert.deepEqual(await page.evaluate(() => document.querySelector('#bookDetailsModal').getAnimations({ subtree: true }).filter(a => a.playState === 'running' && a.animationName !== 'shimmer').map(a => `${a.animationName || a.transitionProperty || 'opening'} on ${a.effect.target.className} ${JSON.stringify(a.effect.getComputedTiming())}`)), [], 'then everything rests (a cover may still be loading)');

  await page.locator('#addBookQuoteBtn').click();
  await page.locator('#bookQuoteTextInput').fill('A line to keep');
  await page.locator('#saveBookQuoteBtn').click();
  assert.equal(await page.locator('.quote-list-item[data-new]').count(), 1);

  const still = await open({ books: BOOKS });
  await still.page.evaluate(bookId => window.Library.showDetailsModal(bookId), still.ids.Pachinko);
  assert.equal(await still.page.evaluate(() => document.querySelector('.book-details-book').getAnimations().length), 0);
});
