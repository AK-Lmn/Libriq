import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishEstimate, finishLine } from '../frontend/js/shared/finishEstimate.js';

const now = new Date(2026, 11, 26, 20, 0);
const book = { id: 'b', status: 'reading', currentPage: 200, pageCount: 400 };
const daysAgo = (days, hour = 20) => new Date(2026, 11, 26 - days, hour, 0).toISOString();
const read = (days, currentPage, extra = {}) => ({ type: 'progress_updated', bookId: 'b', timestamp: daysAgo(days), payload: { currentPage }, ...extra });
const steady = [read(8, 40), read(4, 120), read(0, 200)]; // 160 pages in 8 days

test('pages a day come from the page updates, and the date from the pages left', () => {
  const { perDay, date } = finishEstimate(book, steady, now);
  assert.equal(perDay, 20);
  assert.equal(date.toDateString(), new Date(2027, 0, 5).toDateString());
  assert.equal(finishLine(book, steady, now), 'At your pace, you’ll finish around Jan 5.');
});

test('the order of the history does not matter, and other books do not count', () => {
  const mixed = [...steady].reverse().concat(read(1, 390, { bookId: 'other' }));
  assert.equal(finishEstimate(book, mixed, now).perDay, 20);
});

test('it stays quiet until there are updates on three different days', () => {
  assert.equal(finishEstimate(book, [], now), null);
  assert.equal(finishEstimate(book, undefined, now), null);
  assert.equal(finishEstimate(book, [read(4, 120), read(0, 200)], now), null);
  const oneEvening = [read(0, 120), { ...read(0, 160), timestamp: daysAgo(0, 18) }, { ...read(0, 200), timestamp: daysAgo(0, 19) }];
  assert.equal(finishEstimate(book, oneEvening, now), null);
});

test('days without reading slow the pace, and after ten of them it says nothing', () => {
  const paused = [read(16, 40), read(12, 120), read(8, 200)];
  assert.equal(finishEstimate(book, paused, now).perDay, 10);
  assert.equal(finishEstimate(book, [read(19, 40), read(15, 120), read(11, 200)], now), null);
});

test('only the last three weeks count', () => {
  assert.equal(finishEstimate(book, [read(60, 1), ...steady], now).perDay, 20);
});

test('a page typed wrong and then corrected is left out', () => {
  assert.equal(finishEstimate(book, [read(8, 40), read(6, 390), read(4, 120), read(0, 200)], now).perDay, 20);
});

test('reading a book again starts from the second time', () => {
  const again = [read(18, 10), read(15, 30), { type: 'book_finished', bookId: 'b', timestamp: daysAgo(12), payload: {} }, ...steady];
  assert.equal(finishEstimate(book, again, now).perDay, 20);
});

test('no date for a book without a length, one that is done, or one that is not being read', () => {
  assert.equal(finishEstimate({ ...book, pageCount: 0 }, steady, now), null);
  assert.equal(finishEstimate({ ...book, currentPage: 400 }, steady, now), null);
  assert.equal(finishEstimate({ ...book, status: 'dnf' }, steady, now), null);
  assert.equal(finishEstimate(null, steady, now), null);
});

test('no date when no pages were read, or when it is too far off to mean anything', () => {
  assert.equal(finishEstimate(book, [read(8, 200), read(4, 200), read(0, 200)], now), null);
  assert.equal(finishEstimate({ ...book, pageCount: 9000 }, steady, now), null);
});

test('near dates are said in words', () => {
  assert.equal(finishLine({ ...book, pageCount: 203 }, steady, now), 'At your pace, you’ll finish today.');
  assert.equal(finishLine({ ...book, pageCount: 215 }, steady, now), 'At your pace, you’ll finish tomorrow.');
  assert.equal(finishLine(book, [], now), '');
});
