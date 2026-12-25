// Covers without a picture are typeset from the title and author.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Utils } from '../frontend/js/utils.js';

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
