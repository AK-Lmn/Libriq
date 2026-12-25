import test from 'node:test';
import assert from 'node:assert/strict';
import { readCoverColor } from '../frontend/js/shared/coverColor.js';

const book = { title: 'Dune', author: 'Frank Herbert', coverUrl: 'https://covers.openlibrary.org/b/id/5-L.jpg' };

// A page whose covers are all one colour, counting how many it loads.
function redPage() {
  const loads = [];
  class Image {
    naturalWidth = 40;
    set src(value) { loads.push(value); queueMicrotask(() => this.onload()); }
  }
  const data = Uint8ClampedArray.from({ length: 32 * 32 * 4 }, (_, i) => [140, 35, 56, 255][i % 4]);
  const createElement = () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data }) }) });
  return { loads, doc: { defaultView: { Image }, createElement } };
}

test('a cover is read once, and whoever asks later still gets its color', async () => {
  const { doc, loads } = redPage();
  const first = await readCoverColor(book, { doc });
  assert.equal(first?.length, 3);
  // The Library can redraw its spines while their covers are being read: the new ones ask again.
  assert.deepEqual(await readCoverColor(book, { doc }), first);
  assert.equal(loads.length, 1);
});

test('a book without a cover has no color to read', async () => {
  assert.equal(await readCoverColor({ title: 'Dune' }, redPage()), null);
});
