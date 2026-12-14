// The 3D book is one component. Its shape comes from the book itself: a thick book is
// a thick object, and the page edge shows how far you have read. These tests pin the
// numbers; scripts/test-book3d-browser.mjs checks the rendered result in a real page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bookDepthRatio, readFraction, renderBook3D } from '../frontend/js/shared/book3d.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('a thicker book gets a thicker object, within sane limits', () => {
  const thin = bookDepthRatio(100);
  const normal = bookDepthRatio(300);
  const long = bookDepthRatio(900);
  assert.ok(thin < normal && normal < long, `expected ${thin} < ${normal} < ${long}`);
  assert.ok(thin >= 0.06, 'a pamphlet still has an edge you can see');
  assert.ok(bookDepthRatio(5000) <= 0.45, 'a huge book does not turn into a cube');
  assert.ok(bookDepthRatio(1) >= 0.06);
});

test('a book with no usable page count gets an ordinary paperback depth', () => {
  for (const value of [0, undefined, null, NaN, 'abc', -40]) {
    assert.equal(bookDepthRatio(value), 0.12, `pageCount ${String(value)}`);
  }
});

test('the read fraction follows the status and the current page', () => {
  assert.equal(readFraction({ status: 'reading', pageCount: 200, currentPage: 50 }), 0.25);
  assert.equal(readFraction({ status: 'finished', pageCount: 200, currentPage: 0 }), 1, 'finished is all read');
  assert.equal(readFraction({ status: 'wishlist', pageCount: 200, currentPage: 90 }), 0, 'not started is not read');
  assert.equal(readFraction({ status: 'dnf', pageCount: 200, currentPage: 60 }), 0.3, 'a set-aside book keeps its place');
  assert.equal(readFraction({ status: 'reading', pageCount: 0, currentPage: 10 }), 0, 'no page count, no fraction');
  assert.equal(readFraction({ status: 'reading', pageCount: 100, currentPage: 400 }), 1, 'never more than all of it');
  assert.equal(readFraction({ status: 'reading', pageCount: 100, currentPage: -5 }), 0);
  assert.equal(readFraction({ status: 'reading', pageCount: 100, currentPage: 'x' }), 0);
  assert.equal(readFraction(null), 0);
});

test('renderBook3D builds a six-faced book sized from the book', () => {
  const html = renderBook3D({ title: 'Dune', author: 'Frank Herbert', status: 'reading', pageCount: 300, currentPage: 150 }, { cover: '<div class="the-cover">Dune</div>', width: 160 });
  for (const face of ['front', 'back', 'spine', 'pages', 'top', 'bottom']) {
    assert.match(html, new RegExp(`class="b3d-face b3d-${face}"`), `missing ${face} face`);
  }
  assert.match(html, /<div class="the-cover">Dune<\/div>/, 'the front is the cover that was passed in');
  assert.match(html, /--b3d-w:\s*160px/);
  assert.match(html, /--b3d-h:\s*240px/, 'covers are 2:3');
  assert.match(html, /--b3d-d:\s*28\.8px/, 'depth is the ratio times the width: 160 x 0.18');
  assert.match(html, /--b3d-read:\s*0\.5/);
});

test('only the cover is announced; the spine text and the edges are not read out twice', () => {
  const html = renderBook3D({ title: 'Dune', status: 'reading', pageCount: 300, currentPage: 10 }, { cover: '<div>c</div>' });
  for (const face of ['back', 'spine', 'pages', 'top', 'bottom']) {
    assert.match(html, new RegExp(`class="b3d-face b3d-${face}"[^>]*aria-hidden="true"`), `${face} should be aria-hidden`);
  }
  assert.doesNotMatch(html, /class="b3d-face b3d-front"[^>]*aria-hidden/, 'the front face is the cover and stays readable');
});

test('titles are escaped on the spine', () => {
  const html = renderBook3D({ title: '<img src=x onerror=alert(1)>', author: 'A & B', status: 'wishlist', pageCount: 100 }, { cover: '' });
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /A &amp; B/);
});

test('the component stays still for readers who ask for less motion', async () => {
  const css = await read('frontend/css/components/book-3d.css');
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /\.book-3d-object\s*\{[^}]*transform-style:\s*preserve-3d/s);
  const motion = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(motion, /animation:\s*none/, 'no animation under reduced motion');
});

test('the component stylesheet is part of the bundle', async () => {
  const config = await read('scripts/generate-config.mjs');
  assert.match(config, /'components\/book-3d\.css'/);
});
