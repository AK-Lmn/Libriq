// The library and shelf pages share a cover-first card grid and one toolbar. These source
// guards keep the old chrome (a bordered glass box around every card, a text "Book actions"
// row, three rows of controls above the grid) from coming back. The geometry itself is
// checked in a browser by scripts/test-library-design.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Utils } from '../frontend/js/utils.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('the book grid is a dense auto-fill grid and the card has no glass box', async () => {
  const css = await read('frontend/css/features/library.css');
  assert.match(css, /\.books-grid\s*\{[^}]*repeat\(auto-fill,\s*minmax\(168px/s);
  const card = css.match(/\.book-card\s*\{[^}]*\}/g)?.at(-1) || '';
  assert.doesNotMatch(card, /backdrop-filter:\s*blur|border:\s*1px/, 'the card is not a bordered glass box');
  assert.match(css, /aspect-ratio:\s*2\s*\/\s*3/, 'covers are 2:3');
});

test('toolbar controls that are hidden by the hidden attribute stay hidden', async () => {
  // display: flex on the wrapper would otherwise beat [hidden] and show an empty shelf filter.
  const css = await read('frontend/css/features/library.css');
  assert.match(css, /\.library-sort-wrap\[hidden\]\s*\{\s*display:\s*none/);
});

test('the shelf filter is hidden until there are custom shelves', async () => {
  const { libraryTools } = await import('../frontend/js/features/library/libraryDesign.js');
  const state = { query: '', sort: 'recently-added', shelf: 'all', viewMode: 'grid' };
  const without = libraryTools({ sanitize: String }, state, []);
  assert.match(without, /<div class="library-sort-wrap" hidden>\s*<label class="library-sort-label" for="libraryShelfSelect">/);
  const withShelves = libraryTools({ sanitize: String }, state, ['Owned']);
  assert.doesNotMatch(withShelves, /<div class="library-sort-wrap" hidden>\s*<label class="library-sort-label" for="libraryShelfSelect">/);
  assert.match(withShelves, /<option value="Owned"/);
  assert.match(without, /id="libraryShelfSelect"/, 'the select still exists, so scripts that look for it keep working');
});

test('a cover without an image is typeset: tinted by the title, with the title and author', () => {
  const html = Utils.buildCoverPlaceholder('The Waves', 'Virginia Woolf');
  assert.match(html, /class="book-cover-placeholder"[^>]*style="--cover-from:#[0-9a-f]{6};--cover-to:#[0-9a-f]{6}"/i);
  assert.match(html, /<span class="cover-title">The Waves<\/span>/);
  assert.match(html, /<span class="cover-author">Virginia Woolf<\/span>/);
  assert.match(html, /<span class="cover-initial" aria-hidden="true">T<\/span>/, 'a letter for the smallest covers');
  assert.doesNotMatch(html, /ph-book/, 'no generic book icon');
  assert.equal(Utils.buildCoverPlaceholder('The Waves', 'A'), Utils.buildCoverPlaceholder('The Waves', 'A'), 'the same book always gets the same colour');
  assert.notEqual(Utils.buildCoverPlaceholder('Piranesi', ''), Utils.buildCoverPlaceholder('The Waves', ''), 'different books can differ');
  assert.doesNotMatch(Utils.buildCoverPlaceholder('<img src=x onerror=1>', '<b>x</b>'), /<img|<b>/, 'titles and authors are escaped');
  assert.doesNotMatch(Utils.buildCoverPlaceholder('Untitled', ''), /cover-author/, 'no empty author line');
});

test('the cover carries the author, so a cover that fails to load can be typeset too', () => {
  const html = Utils.buildCover({ title: 'The Waves', author: 'Virginia Woolf', coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg' }, 'cover-md');
  assert.match(html, /data-cover-title="The Waves"/);
  assert.match(html, /data-cover-author="Virginia Woolf"/);
});
