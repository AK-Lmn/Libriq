import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createArrangement, groupShelves, matchBooks, sortShelf } from '../frontend/js/features/library/shelves.js';
import { buildYearlyRecap, getRecapYears } from '../frontend/js/features/statistics/statisticsCalculations.js';
import { colorOrder } from '../frontend/js/shared/roomColor.js';

const now = new Date('2026-12-26T12:00:00');
const book = (id, status, extra = {}) => ({ id, title: `Title ${id}`, author: `Author ${id}`, status, pageCount: 400, currentPage: 0, dateAdded: '2026-01-01', tags: [], ...extra });
const names = shelves => shelves.map(shelf => shelf.name);
const ids = shelf => shelf.books.map(b => b.id);

const books = [
  book('r', 'reading'),
  book('w', 'wishlist', { isFavorite: true, tags: ['Holiday'] }),
  book('f26', 'finished', { dateFinished: '2026-03-01T10:00:00' }),
  book('f24', 'finished', { dateFinished: '2024-03-01T10:00:00', tags: ['Holiday', ' '] }),
  book('fx', 'finished'),
  book('d', 'dnf'),
];

test('one shelf for each status, then favorites, set aside and your own shelves', () => {
  const shelves = groupShelves(books, { by: 'status', now });
  assert.deepEqual(names(shelves), ['Reading now', 'Want to read', 'Finished in 2026', 'Finished earlier', 'Favorites', 'Set aside', 'Holiday']);
  assert.deepEqual(ids(shelves[2]).sort(), ['f26', 'fx'], 'no finish date: the year Insights counts it in');
  assert.deepEqual(ids(shelves[3]), ['f24']);
  assert.deepEqual(ids(shelves[6]).sort(), ['f24', 'w']);
  assert.equal(new Set(shelves.map(s => s.key)).size, shelves.length, 'every shelf has its own key');
});

test('the three main shelves are always there; the others only when they hold a book', () => {
  assert.deepEqual(names(groupShelves([], { now })), ['Reading now', 'Want to read', 'Finished']);
  assert.deepEqual(names(groupShelves([books[3]], { now })), ['Reading now', 'Want to read', 'Finished', 'Holiday'], 'nothing finished this year: one plain shelf');
  assert.deepEqual(names(groupShelves([books[2]], { now })), ['Reading now', 'Want to read', 'Finished in 2026']);
});

test('one shelf for each year you finished books in, newest first', () => {
  const shelves = groupShelves(books, { by: 'year', now });
  assert.deepEqual(names(shelves), ['Finished in 2026', 'Finished in 2024', 'Not finished yet']);
  assert.deepEqual(ids(shelves[0]).sort(), ['f26', 'fx']);
  assert.deepEqual(ids(shelves[2]).sort(), ['d', 'r', 'w']);
  assert.deepEqual(names(groupShelves([book('x', 'finished', { dateFinished: 'nonsense', dateAdded: null })], { by: 'year', now })), ['Finished, no date']);
});

test('one shelf for each author, fullest first, unknown authors last', () => {
  const list = [book('1', 'finished', { author: 'Zadie Smith' }), book('2', 'finished', { author: 'Ann Patchett' }), book('3', 'finished', { author: 'zadie smith ' }), book('4', 'finished', { author: '' }), book('5', 'finished', { author: '' }), book('6', 'finished', { author: 'Unknown Author' })];
  const shelves = groupShelves(list, { by: 'author', now });
  assert.deepEqual(names(shelves), ['Zadie Smith', 'Ann Patchett', 'Unknown author']);
  assert.deepEqual(shelves.map(s => s.books.length), [2, 1, 3]);
});

test('one shelf for each of your own shelves, with the rest at the end', () => {
  assert.deepEqual(names(groupShelves(books, { by: 'own', now })), ['Holiday', 'On no shelf of yours']);
});

test('every book is on a shelf whatever the arrangement', () => {
  for (const by of ['status', 'year', 'author', 'own', 'nonsense']) {
    const shown = new Set(groupShelves([...books, book('odd', 'mystery')], { by, now }).flatMap(ids));
    assert.equal(shown.size, books.length + 1, by);
  }
});

test('sorting by color goes round the color wheel, with black, grey and white at the end', () => {
  const colors = { red: [190, 30, 30], grey: [120, 120, 120], blue: [30, 60, 190], green: [30, 150, 50], black: [8, 8, 8], yellow: [220, 190, 30] };
  const list = Object.keys(colors).map(id => book(id, 'wishlist'));
  assert.deepEqual(sortShelf(list, 'color', b => colors[b.id]).map(b => b.id), ['red', 'yellow', 'green', 'blue', 'black', 'grey']);
  assert.ok(colorOrder([200, 20, 60]) < colorOrder([200, 90, 20]), 'crimson and orange sit next to each other, not at both ends');
});

test('the older ways to sort still work, and sorting never changes the list it was given', () => {
  const list = [book('b', 'finished', { title: 'B', rating: 2, dateAdded: '2026-02-01' }), book('a', 'finished', { title: 'A', rating: 5 })];
  assert.deepEqual(sortShelf(list, 'title-az').map(b => b.id), ['a', 'b']);
  assert.deepEqual(sortShelf(list, 'highest-rated').map(b => b.id), ['a', 'b']);
  assert.deepEqual(sortShelf(list, 'recently-added').map(b => b.id), ['b', 'a']);
  assert.deepEqual(list.map(b => b.id), ['b', 'a']);
});

test('search looks at title, author, ISBN and your shelves, every word, accents ignored', () => {
  const list = [book('1', 'finished', { title: 'Cien años de soledad', author: 'Gabriel García Márquez', isbn: '9780307474728', description: 'magic' }), book('2', 'finished', { title: 'Yellowface', author: 'R. F. Kuang', tags: ['Book club'] })];
  const find = q => matchBooks(list, q).map(b => b.id);
  assert.deepEqual(find('garcia anos'), ['1']);
  assert.deepEqual(find('kuang yellow'), ['2']);
  assert.deepEqual(find('rf kuang'), ['2'], 'dots in initials do not matter');
  assert.deepEqual(find('978-0307474728'), ['1']);
  assert.deepEqual(find('book club'), ['2']);
  assert.deepEqual(find('magic'), [], 'a word somewhere in a description is not a match you would expect');
  assert.deepEqual(find('  '), []);
});

test('the arrangement is remembered, and a damaged or blocked store falls back to the default', () => {
  const kept = new Map();
  const storage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.deepEqual(createArrangement(storage).get(), { by: 'status', sort: 'recently-added', show: 'spines' });
  createArrangement(storage).set({ sort: 'color' });
  assert.deepEqual(createArrangement(storage).get(), { by: 'status', sort: 'color', show: 'spines' });
  createArrangement(storage).set({ by: '<script>' });
  assert.equal(createArrangement(storage).get().by, 'status');
  for (const key of kept.keys()) kept.set(key, '{oops');
  assert.equal(createArrangement(storage).get().sort, 'recently-added');
  const blocked = createArrangement({ getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } });
  blocked.set({ show: 'covers' });
  assert.equal(blocked.get().show, 'covers', 'still works for this visit');
});

test('Library and Insights count the same books in the same year', () => {
  const newYearsEve = new Date(2025, 11, 31, 23, 30).toISOString(); // the reader's own evening, whatever the time zone
  const morning = new Date(2026, 0, 1, 0, 30).toISOString();
  const list = [...books, book('eve', 'finished', { dateFinished: newYearsEve }), book('morning', 'finished', { dateFinished: morning })];
  const shelves = groupShelves(list, { by: 'year', now });
  for (const year of getRecapYears(list, 2026)) {
    const recap = buildYearlyRecap(list, year, { monthLabels: [] });
    assert.deepEqual(ids(shelves.find(shelf => shelf.key === `year:${year}`)).sort(), recap.finishedBooks.map(b => b.id).sort(), String(year));
  }
  assert.ok(ids(shelves.find(shelf => shelf.key === 'year:2025')).includes('eve'));
});
