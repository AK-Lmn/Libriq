import test from 'node:test';
import assert from 'node:assert/strict';
import { howYouRead, besideLastYear } from '../frontend/js/features/insights/howYouRead.js';
import { insightsModel, renderInsights } from '../frontend/js/features/insights/insightsView.js';

const DAY = 86400000;
let n = 0;
const book = (extra = {}) => ({ id: `b${n += 1}`, title: `Book ${n}`, author: `Author ${n}`, status: 'finished', pageCount: 300, genres: [], ...extra });
const some = (count, extra) => Array.from({ length: count }, () => book(extra));
const timed = (days, extra) => book({ dateStarted: '2026-01-01T12:00:00.000Z', dateFinished: new Date(Date.parse('2026-01-01T12:00:00.000Z') + days * DAY).toISOString(), ...extra });
const find = (books, key) => howYouRead(books).find(entry => entry.key === key);

test('the genre you rate highest is named, next to the rest', () => {
  const entry = find([...some(3, { genres: ['Fantasy', 'Fiction'], rating: 5 }), ...some(4, { genres: ['History'], rating: 3 })], 'genre');
  assert.equal(entry.says, 'Fantasy gets your best ratings.');
  assert.deepEqual(entry.rows, [{ name: 'Fantasy', value: 5, shown: '5.0', books: 3 }, { name: 'Your other books', value: 3, shown: '3.0', books: 4 }]);
});

test('a genre is not named on two books, on a small difference, or with nothing to compare', () => {
  const rest = some(4, { genres: ['History'], rating: 3 });
  assert.equal(find([...some(2, { genres: ['Fantasy'], rating: 5 }), ...rest], 'genre'), undefined);
  assert.equal(find([...some(3, { genres: ['Fantasy'], rating: 3.2 }), ...rest], 'genre'), undefined);
  assert.equal(find(some(6, { genres: ['Fantasy'], rating: 5 }), 'genre'), undefined);
  assert.equal(find([...some(6, { genres: ['Fantasy'], rating: 5 }), ...rest.slice(0, 2)], 'genre'), undefined, 'two other books are not enough to compare with');
  assert.equal(find([...some(3, { genres: ['Fiction'], rating: 5 }), ...rest], 'genre'), undefined, 'a word said of every book is not a genre');
  assert.equal(find([...some(3, { genres: ['Fantasy'] }), ...rest], 'genre'), undefined, 'books without a rating say nothing');
});

test('shorter or longer books, whichever you rate higher', () => {
  const short = rating => some(3, { pageCount: 200, rating });
  const long = rating => some(3, { pageCount: 600, rating });
  assert.equal(find([...short(5), ...long(3)], 'length').says, 'You like shorter books more.');
  assert.equal(find([...short(3), ...long(5)], 'length').says, 'You like longer books more.');
  assert.deepEqual(find([...short(5), ...long(3)], 'length').rows.map(row => row.name), ['Under 350 pages', '350 pages or more']);
  assert.equal(find([...short(4), ...long(4)], 'length'), undefined);
  assert.equal(find([...short(5), ...some(3, { pageCount: 0, rating: 2 })], 'length'), undefined);
  assert.equal(find([...long(5), ...some(3, { pageCount: 0, rating: 2 })], 'length'), undefined, 'a book without a page count has no length');
});

test('how long a book takes is the middle one, so one slow book does not decide it', () => {
  const entry = find([timed(6), timed(8), timed(10), timed(300)], 'time');
  assert.equal(entry.says, 'A book takes you about 9 days.');
  assert.equal(entry.note, 'From 4 books with a start and a finish date.');
  const both = find([timed(5, { pageCount: 200 }), timed(7, { pageCount: 200 }), timed(20, { pageCount: 500 }), timed(30, { pageCount: 500 })], 'time');
  assert.deepEqual(both.rows.map(row => row.shown), ['6 days', '25 days']);
});

test('books added after they were read do not count as read in a day', () => {
  assert.equal(find([timed(0), timed(0.01), timed(0.02), timed(0.3), timed(9), timed(9)], 'time'), undefined);
  assert.equal(find([timed(-5), timed(-5), timed(-5), timed(-5)], 'time'), undefined, 'nor with the dates the wrong way round');
  assert.equal(find(some(6, { dateStarted: 'nonsense', dateFinished: '2026-02-01' }), 'time'), undefined);
});

test('an author you have finished three books by', () => {
  const entry = find([...some(3, { author: 'Octavia E. Butler', rating: 4 }), book()], 'author');
  assert.equal(entry.says, 'You keep coming back to Octavia E. Butler.');
  assert.match(entry.note, /^3 books finished: Book \d+, Book \d+ and Book \d+\.$/);
  assert.equal(find(some(2, { author: 'Octavia E. Butler' }), 'author'), undefined);
  assert.equal(find(some(5, { author: 'Unknown author' }), 'author'), undefined);
  assert.match(find(some(6, { author: 'X' }), 'author').note, /^6 books finished: Book \d+, Book \d+, Book \d+ and 3 more\.$/);
});

test('where you set books aside', () => {
  const aside = (currentPage, pageCount = 400) => book({ status: 'dnf', currentPage, pageCount });
  assert.equal(find([aside(50), aside(62), aside(300)], 'aside').says, 'You set books aside around page 62.');
  assert.equal(find([aside(50), aside(62)], 'aside'), undefined);
  assert.equal(find([aside(0), aside(0), aside(50), aside(60)], 'aside'), undefined, 'books never opened say nothing about when');
});

test('nothing breaks on odd data, and nothing is said without books', () => {
  assert.deepEqual(howYouRead([]), []);
  assert.deepEqual(howYouRead([null, {}, { status: 'finished', rating: 'x', pageCount: 'y', genres: 'z', author: null }]), []);
});

test('this year next to the same day last year', () => {
  const now = new Date(2026, 6, 15, 12);
  const done = (year, month, day) => book({ dateFinished: new Date(year, month, day, 10).toISOString() });
  const last = [done(2025, 1, 1), done(2025, 6, 15), done(2025, 6, 16), done(2025, 11, 1)];
  assert.equal(besideLastYear([...last, done(2026, 1, 1), done(2026, 2, 1), done(2026, 3, 1)], 2026, now), '1 more than by this day last year.');
  assert.equal(besideLastYear([...last, done(2026, 1, 1), done(2026, 2, 1)], 2026, now), 'The same as by this day last year.');
  assert.equal(besideLastYear([...last, done(2026, 1, 1)], 2026, now), '1 fewer than by this day last year.');
  assert.equal(besideLastYear([...last, done(2024, 1, 1)], 2025, now), '3 more than in 2024.');
  assert.equal(besideLastYear([done(2026, 1, 1)], 2026, now), '', 'no last year to compare with');
  assert.equal(besideLastYear(last, 2026, now), '', 'nothing finished yet: no need to say so twice');
  assert.equal(besideLastYear([...last, book({ updatedAt: '2025-03-03T12:00:00Z' }), done(2026, 1, 1)], 2026, now), '', 'a guessed date is not good enough');
});

test('the page shows what it found, escaped, and says what is missing otherwise', () => {
  const stats = { reading: 0, finished: 0, wishlist: 0, favorites: 0, totalPages: 0, topGenres: [] };
  const html = books => renderInsights(insightsModel({ books, stats, now: new Date(2026, 6, 15) }));
  const full = html([...some(3, { genres: ['<b>Odd</b>'], rating: 5, author: '<i>A</i>' }), ...some(3, { rating: 2 })]);
  assert.match(full, /How you read[\s\S]*&lt;b&gt;Odd&lt;\/b&gt; gets your best ratings\.[\s\S]*Your other books/);
  assert.doesNotMatch(full, /<b>Odd|<i>A/);
  assert.match(html([book()]), /How you read[\s\S]*Finish and rate a few more books/);
  assert.doesNotMatch(html([]), /How you read/);
});
