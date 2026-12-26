import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whatNext } from '../frontend/js/shared/nextBook.js';

const nextBooks = (books, mood) => whatNext(books, mood).picks;
const nextMoods = books => whatNext(books).moods;

const book = (title, fields = {}) => ({ id: title, title, author: `Author of ${title}`, status: 'wishlist', pageCount: 300, genres: [], subjects: [], dateAdded: '2026-06-10T12:00:00', ...fields });
const read = (title, fields = {}) => book(title, { status: 'finished', ...fields });
const titles = picks => picks.map(pick => pick.book.title);
const reasonFor = (picks, title) => picks.find(pick => pick.book.title === title).reason;

test('only books you want to read are offered', () => {
  const shelf = [book('Wanted'), read('Done'), book('Now', { status: 'reading' }), book('Left', { status: 'dnf' }), null];
  assert.deepEqual(titles(nextBooks(shelf)), ['Wanted']);
  assert.deepEqual(nextBooks([]), []);
  assert.deepEqual(nextBooks(undefined), []);
});

test('an author you loved comes first, and the reason names the book', () => {
  const picks = nextBooks([
    book('Older', { dateAdded: '2025-01-05T12:00:00' }),
    book('Piranesi', { author: 'Susanna Clarke' }),
    read('Jonathan Strange', { author: 'Susanna  clarke', rating: 5 }),
  ]);
  assert.equal(titles(picks)[0], 'Piranesi');
  assert.equal(picks[0].reason, 'By the author of Jonathan Strange, which you gave 5 stars.');
});

test('a shared genre counts, whether it is a favorite, a rating or only finished', () => {
  const picks = liked => nextBooks([book('Next', { genres: ['Fantasy'] }), read('Circe', { genres: ['genre:fantasy'], ...liked })])[0].reason;
  assert.equal(picks({ isFavorite: true }), 'Fantasy, like Circe, one of your favorites.');
  assert.equal(picks({ rating: 4 }), 'Fantasy, like Circe, which you gave 4 stars.');
  assert.equal(picks({ rating: 4.5 }), 'Fantasy, like Circe, which you gave 4.5 stars.');
  assert.equal(picks({}), 'Fantasy, like Circe, which you finished.');
});

test('a book you did not like is never the reason', () => {
  for (const disliked of [{ rating: 2 }, { rating: 3 }, { status: 'dnf' }]) {
    const [pick] = nextBooks([book('Next', { genres: ['Horror'] }), read('Bad', { genres: ['Horror'], ...disliked })]);
    assert.equal(pick.reason, 'On your shelf since June 2026.');
  }
});

test('words that say nothing about a book, and catalogue codes, are not a shared genre', () => {
  const [pick] = nextBooks([book('Next', { genres: ['Fiction', 'nyt:hardcover=2020'], subjects: ['Large type books'] }), read('Circe', { genres: ['Fiction', 'nyt:hardcover=2020'], subjects: ['Large type books'], rating: 5 })]);
  assert.equal(pick.reason, 'On your shelf since June 2026.');
});

test('an unknown author is not the same author', () => {
  const [pick] = nextBooks([book('Next', { author: 'Unknown Author' }), read('Circe', { author: 'Unknown Author', rating: 5 })]);
  assert.equal(pick.reason, 'On your shelf since June 2026.');
});

test('every third pick is the book that has waited longest', () => {
  const picks = nextBooks([
    ...['A', 'B', 'C'].map(name => book(name, { genres: ['Fantasy'] })),
    book('Forgotten', { dateAdded: '2024-03-02T12:00:00' }),
    read('Circe', { genres: ['Fantasy'], rating: 5 }),
  ]);
  assert.deepEqual(titles(picks), ['A', 'B', 'Forgotten', 'C']);
  assert.equal(reasonFor(picks, 'Forgotten'), 'Waiting longest, since March 2024.');
});

test('without anything finished or rated, the longest wait leads', () => {
  const picks = nextBooks([book('New'), book('Old', { dateAdded: '2025-02-02T12:00:00' })]);
  assert.deepEqual(titles(picks), ['Old', 'New']);
  assert.equal(picks[0].reason, 'Waiting longest, since February 2025.');
});

test('a book alone, or with no date, does not claim to have waited longest', () => {
  assert.equal(nextBooks([book('Only')])[0].reason, 'On your shelf since June 2026.');
  assert.equal(nextBooks([book('Undated', { dateAdded: 'nonsense' })])[0].reason, 'Waiting on your shelf.');
  const same = nextBooks([book('One'), book('Two')]);
  assert.ok(same.every(pick => pick.reason === 'On your shelf since June 2026.'), 'imported together');
});

test('the order is the same every time and the books are left alone', () => {
  const shelf = Object.freeze([book('A'), book('B'), book('C')].map(Object.freeze));
  assert.deepEqual(titles(nextBooks(shelf)), titles(nextBooks(shelf)));
});

test('short and long go by pages, and a book with no page count is in neither', () => {
  const shelf = [book('Tiny', { pageCount: 96 }), book('Slim', { pageCount: 250 }), book('Usual', { pageCount: 320 }), book('Big', { pageCount: 500 }), book('Huge', { pageCount: 1100 }), book('Unknown', { pageCount: 0 })];
  assert.deepEqual(titles(nextBooks(shelf, 'short')), ['Tiny', 'Slim']);
  assert.equal(nextBooks(shelf, 'short')[0].reason, 'Only 96 pages.');
  assert.deepEqual(titles(nextBooks(shelf, 'long')), ['Huge', 'Big']);
  assert.equal(nextBooks(shelf, 'long')[0].reason, '1,100 pages to settle into.');
});

test('like my favorites leaves out what only shares a genre with a finished book', () => {
  const shelf = [
    book('Close', { genres: ['Fantasy'] }), book('Far', { genres: ['History'] }),
    read('Circe', { genres: ['Fantasy'], isFavorite: true }), read('SPQR', { genres: ['History'] }),
  ];
  assert.deepEqual(titles(nextBooks(shelf, 'favorites')), ['Close']);
});

test('something different is a genre you have not finished yet', () => {
  const shelf = [
    book('Same', { genres: ['Fantasy'] }), book('Mixed', { genres: ['Fantasy', 'Poetry'] }), book('New', { genres: ['Poetry'] }), book('Blank'),
    read('Circe', { genres: ['Fantasy'] }),
  ];
  assert.deepEqual(titles(nextBooks(shelf, 'different')), ['New']);
  assert.equal(nextBooks(shelf, 'different')[0].reason, 'You haven’t finished any Poetry here yet.');
});

test('a mood is offered only when it narrows the shelf down to something', () => {
  const keys = shelf => nextMoods(shelf).map(mood => mood.key);
  const four = ['A', 'B', 'C', 'D'].map(name => book(name));
  assert.deepEqual(keys(four), [], 'nothing to choose between');
  assert.deepEqual(keys([book('Tiny', { pageCount: 90 }), book('Big', { pageCount: 700 })]), [], 'three or fewer already stand there');
  assert.deepEqual(keys([...four, book('Tiny', { pageCount: 90 })]), ['any', 'short']);
  assert.deepEqual(keys([...four, book('Tiny', { pageCount: 90 }), book('Big', { pageCount: 700 }), book('Fan', { genres: ['Fantasy'] }), book('Poem', { genres: ['Poetry'] }), read('Circe', { genres: ['Fantasy'], rating: 5 })]), ['any', 'short', 'long', 'favorites', 'different']);
  assert.deepEqual(keys(four.map(item => ({ ...item, pageCount: 90 }))), [], 'all of them are short');
});

test('an unknown mood is no mood', () => {
  assert.deepEqual(titles(nextBooks([book('A')], 'sideways')), ['A']);
});
