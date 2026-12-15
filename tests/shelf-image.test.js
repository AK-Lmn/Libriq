// Phase 4: a "year in books" shelf image, drawn on a canvas so it can be shared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SHELF_IMAGE_SIZE, exportCoverSrc, layoutShelfImage, shelfImageFileName } from '../frontend/js/shared/shelfImage.js';
import { buildYearlyRecap } from '../frontend/js/features/statistics/statisticsCalculations.js';

const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const books = n => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, title: `Book ${i + 1}`, pageCount: 100 + i * 50 }));

test('the image is a 4:5 portrait, the size Instagram and most feeds show whole', () => {
  assert.deepEqual(SHELF_IMAGE_SIZE, { width: 1080, height: 1350 });
});

test('Open Library covers load directly; Google and Archive covers go through /api/cover; others are drawn', () => {
  assert.equal(exportCoverSrc('https://covers.openlibrary.org/b/id/1-L.jpg'), 'https://covers.openlibrary.org/b/id/1-L.jpg');
  assert.equal(exportCoverSrc('https://books.google.com/books/content?id=x&img=1'), `/api/cover?url=${encodeURIComponent('https://books.google.com/books/content?id=x&img=1')}`);
  assert.equal(exportCoverSrc('http://books.google.com/books/content?id=x&img=1'), `/api/cover?url=${encodeURIComponent('https://books.google.com/books/content?id=x&img=1')}`, 'http is upgraded first');
  assert.equal(exportCoverSrc('https://archive.org/services/img/abc'), `/api/cover?url=${encodeURIComponent('https://archive.org/services/img/abc')}`);
  assert.equal(exportCoverSrc('https://evil.example/x.jpg'), '');
  assert.equal(exportCoverSrc('data:image/png;base64,AAAA'), '');
  assert.equal(exportCoverSrc(''), '');
  assert.equal(exportCoverSrc(undefined), '');
});

test('fewer books get bigger covers; every book sits inside the frame, on a shelf', () => {
  const { width, height } = SHELF_IMAGE_SIZE;
  let previous = Infinity;
  for (const n of [1, 3, 6, 12, 20, 24]) {
    const layout = layoutShelfImage(books(n));
    const placed = layout.rows.flatMap(row => row.books);
    assert.equal(placed.length, n, `${n}: every book placed`);
    assert.equal(layout.more, 0);
    const w = placed[0].w;
    assert.ok(w <= previous, `${n} books: covers no bigger than with fewer books`);
    previous = w;
    for (const p of placed) {
      assert.ok(p.x >= 0 && p.x + p.w + p.depth <= width, `${n}: inside horizontally`);
      assert.ok(p.y >= layout.top && p.y + p.h <= layout.bottom, `${n}: inside the shelf area`);
      assert.ok(Math.abs(p.h / p.w - 1.5) < 0.01, 'covers keep 2:3');
    }
    for (const row of layout.rows) {
      for (const p of row.books) assert.ok(Math.abs(p.y + p.h - row.plankY) < 0.5, 'books stand on their plank');
      for (let i = 1; i < row.books.length; i++) assert.ok(row.books[i].x >= row.books[i - 1].x + row.books[i - 1].w + row.books[i - 1].depth, 'no overlap');
    }
    assert.ok(layout.bottom <= height);
  }
});

test('thicker books draw a thicker page edge', () => {
  const layout = layoutShelfImage([{ title: 'thin', pageCount: 100 }, { title: 'thick', pageCount: 900 }]);
  const [thin, thick] = layout.rows[0].books;
  assert.ok(thick.depth > thin.depth * 2);
});

test('past 24 books the image shows the first 24 and counts the rest', () => {
  const layout = layoutShelfImage(books(40));
  assert.equal(layout.rows.flatMap(row => row.books).length, 24);
  assert.equal(layout.more, 16);
  assert.equal(layoutShelfImage([]).rows.length, 0);
});

test('the file is named for the year', () => {
  assert.equal(shelfImageFileName(2026), 'libriq-2026-shelf.png');
});

test('the recap lists the year\'s finished books, oldest first', () => {
  const recap = buildYearlyRecap([
    { id: 'b', title: 'B', status: 'finished', dateFinished: '2026-05-01' },
    { id: 'a', title: 'A', status: 'finished', dateFinished: '2026-02-01' },
    { id: 'x', title: 'X', status: 'finished', dateFinished: '2025-12-30' },
    { id: 'r', title: 'R', status: 'reading' },
  ], 2026, { finishedStatus: 'finished', monthLabels: Array(12).fill('m') });
  assert.deepEqual(recap.finishedBooks.map(book => book.id), ['a', 'b']);
});

test('the Yearly Recap has a share button that opens the shelf image', async () => {
  const page = await read('frontend/js/features/statistics/statisticsPage.js');
  assert.match(page, /data-action="share-recap-shelf"/);
  assert.match(page, /openShelfShare\(/);
  const share = await read('frontend/js/shared/shelfShare.js');
  assert.match(share, /navigator\.canShare\?\.\(\{ files/);
  assert.match(share, /new AccessibleDialog\(/);
  assert.match(share, /download = shelfImageFileName\(/);
});
