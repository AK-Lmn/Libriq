// What a spine says, and how thick a book stands on a shelf.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderBook3D } from '../frontend/js/shared/book3d.js';
import { spineLabel } from '../frontend/js/features/library/libraryDesign.js';

const book = { id: 'b1', title: 'Dune', author: 'Frank Herbert', status: 'reading', pageCount: 300, currentPage: 150 };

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

