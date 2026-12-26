import assert from 'node:assert/strict';
import { buildYearlyRecap, getRecapYears, rankRatedBooks } from '../frontend/js/features/statistics/statisticsCalculations.js';

const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const options = { monthLabels };
// The last second of one year and the first of the next, on the reader's own clock.
const yearEnds = new Date(2025, 11, 31, 23, 59, 59).toISOString();
const yearStarts = new Date(2026, 0, 1).toISOString();
const books = [
  { id: 'top', status: 'finished', dateFinished: yearEnds, pageCount: 300, rating: 5, genres: ['Fantasy'], tags: ['Owned'] },
  { id: 'second', status: 'finished', dateFinished: '2025-06-15T12:00:00Z', pageCount: '200', rating: 4, genres: ['Fantasy'], tags: ['Owned'] },
  { id: 'fallback', status: 'finished', updatedAt: '2025-01-02T12:00:00Z', pageCount: 100, rating: 3 },
  { id: 'boundary', status: 'finished', dateFinished: yearStarts, pageCount: 500, rating: 5 },
  { id: 'reading', status: 'reading', dateFinished: '2025-08-01T00:00:00Z', pageCount: 900, rating: 5 },
];

const recap = buildYearlyRecap(books, 2025, options);
assert.equal(recap.finishedCount, 3);
assert.equal(recap.pagesRead, 600);
assert.equal(recap.avgRating, '4.0');
assert.equal(recap.ratedCount, 3);
assert.equal(recap.monthCounts.length, 12);
assert.equal(recap.monthCounts.reduce((sum, value) => sum + value, 0), 3);
assert.deepEqual(recap.highestRatedBooks.map(book => book.id), ['top']);
assert.equal(recap.longestBook.id, 'top');
assert.deepEqual(recap.topBucket, { name: 'Owned', count: 2, type: 'shelf' });
assert.equal(recap.missingFinishDates, 1);

const empty = buildYearlyRecap([], 2025, options);
assert.equal(empty.finishedCount, 0);
assert.equal(empty.pagesRead, 0);
assert.equal(empty.avgRating, null);
assert.equal(empty.ratedCount, 0);
assert.deepEqual(empty.monthCounts, Array(12).fill(0));
assert.deepEqual(empty.highestRatedBooks, []);
assert.equal(empty.longestBook, null);
assert.equal(empty.topBucket, null);

assert.equal(buildYearlyRecap(books, 2026, options).finishedCount, 1);
assert.deepEqual(getRecapYears(books, 2027), [2027, 2026, 2025]);
assert.deepEqual(rankRatedBooks(books).map(book => book.id), ['top', 'boundary', 'reading', 'second', 'fallback']);

// The top rating wins whatever order the library stores the books in. The list
// used to compare against the first book in storage order, so a lower-rated
// book first made Highest Rated show the wrong books.
const stored = [
  { id: 'three', status: 'finished', dateFinished: '2025-03-01T00:00:00Z', rating: 3 },
  { id: 'four-a', status: 'finished', dateFinished: '2025-04-01T00:00:00Z', rating: 4 },
  { id: 'five-old', status: 'finished', dateFinished: '2025-05-01T00:00:00Z', rating: 5 },
  { id: 'four-b', status: 'finished', dateFinished: '2025-06-01T00:00:00Z', rating: 4 },
  { id: 'five-new', status: 'finished', dateFinished: '2025-09-01T00:00:00Z', rating: 5 },
];
assert.deepEqual(buildYearlyRecap(stored, 2025, options).highestRatedBooks.map(book => book.id), ['five-new', 'five-old']);
assert.deepEqual(buildYearlyRecap(stored.slice().reverse(), 2025, options).highestRatedBooks.map(book => book.id), ['five-new', 'five-old'], 'the same in any order');
assert.deepEqual(buildYearlyRecap(stored.slice(0, 2), 2025, options).highestRatedBooks.map(book => book.id), ['four-a'], 'a lone top rating is not mixed with lower ones');

console.log('Statistics calculation tests passed');
