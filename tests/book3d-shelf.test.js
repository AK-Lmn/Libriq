// Phase 2: the shelf is made of the same 3D book as the grid. Each book stands with its spine
// out; pointing at it (or focusing it) pulls it forward and turns it to show the cover.
// The geometry, colour and label come from pure helpers so they can be pinned here; the
// rendered result is checked in a browser by scripts/test-book3d-shelf-browser.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderBook3D } from '../frontend/js/shared/book3d.js';
import { SPINE_PALETTES, packShelves, paletteTint, spineGeometry, spineLabel } from '../frontend/js/features/library/libraryDesign.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const book = { id: 'b1', title: 'Dune', author: 'Frank Herbert', status: 'reading', pageCount: 300, currentPage: 150 };

test('every spine palette gives two hex colours for the spine and back faces', () => {
  for (const palette of SPINE_PALETTES) {
    const tint = paletteTint(palette);
    assert.equal(tint.length, 2);
    for (const colour of tint) assert.match(colour, /^#[0-9a-f]{6}$/i, palette.bg);
  }
});

test('a spine is as thick as the book, with a floor so the title can be read', () => {
  const thin = spineGeometry({ ...book, id: 'x', pageCount: 100 });
  const normal = spineGeometry({ ...book, id: 'x', pageCount: 300 });
  const long = spineGeometry({ ...book, id: 'x', pageCount: 900 });
  assert.equal(thin.depth, 28, 'a pamphlet still gets a readable spine');
  assert.ok(normal.depth >= 28);
  assert.ok(long.depth > normal.depth, `900 pages (${long.depth}) is thicker than 300 (${normal.depth})`);
  assert.ok(long.depth <= Math.round(long.coverWidth * 0.45), 'never more than 45% of the cover width');
  assert.equal(long.coverWidth, Math.round(long.height / 1.5), 'covers are 2:3');
  assert.ok(long.height >= 195 && long.height < 230, 'heights vary a little, as on a real shelf');
});

test('the same book always gets the same height, so a shelf does not reshuffle', () => {
  assert.deepEqual(spineGeometry(book), spineGeometry({ ...book }));
});

test('the spine label says what the book is and how far along it is', () => {
  assert.equal(spineLabel(book), 'Dune by Frank Herbert, reading, 50% read');
  assert.equal(spineLabel({ ...book, status: 'finished', rating: 4 }), 'Dune by Frank Herbert, finished, rated 4 of 5');
  assert.equal(spineLabel({ ...book, status: 'finished', rating: 0 }), 'Dune by Frank Herbert, finished');
  assert.equal(spineLabel({ ...book, status: 'wishlist' }), 'Dune by Frank Herbert, want to read');
  assert.equal(spineLabel({ ...book, status: 'dnf' }), 'Dune by Frank Herbert, set aside');
  assert.equal(spineLabel({ ...book, author: '', status: 'wishlist' }), 'Dune by Unknown author, want to read');
  assert.equal(spineLabel({ ...book, currentPage: 0 }), 'Dune by Frank Herbert, reading');
});

test('minDepth keeps a thin book from getting a paper-thin spine', () => {
  const thin = { title: 'Short', status: 'wishlist', pageCount: 100 };
  assert.match(renderBook3D(thin, { width: 140 }), /--b3d-d:\s*14px/, 'true thickness without a floor: 140 x 0.1');
  assert.match(renderBook3D(thin, { width: 140, minDepth: 28 }), /--b3d-d:\s*28px/);
  const long = { title: 'Long', status: 'wishlist', pageCount: 900 };
  assert.match(renderBook3D(long, { width: 140, minDepth: 28 }), /--b3d-d:\s*58\.8px/, 'a floor never makes a thick book thinner');
});

test('the resting angle is left to the page unless the caller sets one', () => {
  assert.doesNotMatch(renderBook3D(book, { width: 140 }), /--b3d-angle/);
  assert.match(renderBook3D(book, { width: 140, angle: 90 }), /--b3d-angle:\s*90deg/);
});

test('the shelf builds its books from the 3D component and drops the old popover', async () => {
  const js = await read('frontend/js/features/library/libraryDesign.js');
  assert.match(js, /renderBook3D\(/);
  assert.doesNotMatch(js, /spine-popover/, 'the pulled-out cover replaces the popover');
  assert.match(js, /setAttribute\('role', 'button'\)/);
  assert.match(js, /setAttribute\('tabindex', '0'\)/);
  assert.match(js, /e\.key === 'Enter' \|\| e\.key === ' '/);
});

test('shelf CSS: the slot is spine-wide, pointing pulls the book out, reduced motion is instant', async () => {
  const css = await read('frontend/css/features/library.css');
  assert.match(css, /\.book-spine\s*\{[^}]*width:\s*var\(--spine-w/s, 'the slot is as wide as the spine');
  assert.match(css, /\.book-spine \.book-3d\s*\{[^}]*pointer-events:\s*none/s, 'the wide book must not catch the pointer over its neighbours');
  assert.match(css, /\.book-spine:is\(:hover, :focus-visible\) \.book-3d-object\s*\{[^}]*translate3d/s);
  assert.match(css, /\.book-spine:is\(:hover, :focus-visible\) \.b3d-front\s*\{[^}]*pointer-events:\s*auto/s);
  const reduced = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.book-spine[^@]*\}/)?.[0] || '';
  assert.match(reduced, /transition:\s*none/, 'the pull-out still happens, without the animation');
});

test('packShelves fills each shelf by the real width of its spines, never past the row', () => {
  const books = Array.from({ length: 25 }, (_, i) => ({ id: `id-${i}`, title: `Book ${i}`, status: 'wishlist', pageCount: 100 + i * 30 }));
  const rowWidth = row => row.reduce((sum, b) => sum + spineGeometry(b).depth, 0) + 8 * (row.length - 1);
  for (const available of [300, 358, 600, 1100]) {
    const rows = packShelves(books, available);
    assert.deepEqual(rows.flat(), books, `${available}px: every book, in order, once`);
    for (const row of rows) {
      assert.ok(row.length <= 10, 'at most ten to a shelf');
      assert.ok(row.length === 1 || rowWidth(row) <= available, `${available}px: a row of ${row.length} is ${rowWidth(row)}px wide`);
    }
  }
  assert.ok(packShelves(books, 300).length > packShelves(books, 1100).length, 'a phone gets more, shorter shelves');
  assert.equal(packShelves(books, 10).length, 25, 'a row always holds at least one book');
  assert.deepEqual(packShelves([], 500), []);
});

test('the shelf packs by the container width and trims its side padding on a phone', async () => {
  assert.match(await read('frontend/js/features/library/libraryDesign.js'), /packShelves\(books,/);
  assert.match(await read('frontend/css/features/library.css'), /@media \(max-width: 599px\)\s*\{\s*\.bookshelf-spines\s*\{[^}]*padding:\s*40px 16px 2px/s);
});
