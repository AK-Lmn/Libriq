// Which shelf each book stands on, in what order, and which books a search finds.
// Pure functions; bookcaseView.js draws the shelves.
import { Utils } from '../../utils.js';
import { knownCoverColor } from '../../shared/coverColor.js';
import { colorOrder } from '../../shared/roomColor.js';
import { customShelves, sortLibraryBooks } from './libraryDesign.js';

export const SHELVES_BY = [['status', 'Status'], ['year', 'Year'], ['author', 'Author'], ['own', 'My shelves']];
export const SHELF_SORTS = [
  ['recently-added', 'Recently added'], ['recently-updated', 'Recently updated'], ['title-az', 'Title'], ['author-az', 'Author'],
  ['highest-rated', 'Rating'], ['reading-progress', 'Progress'], ['color', 'Color'],
];
export const SHELF_SHOWS = [['spines', 'Spines'], ['covers', 'Covers']];

const tagsOf = book => (Array.isArray(book.tags) ? book.tags : []).map(tag => String(tag || '').trim()).filter(Boolean);
const finishedYear = book => (book.dateFinished && new Date(book.dateFinished).getFullYear()) || null;

export function sortShelf(books, sort, colorOf = knownCoverColor) {
  if (sort !== 'color') return sortLibraryBooks(books, sort, Utils);
  return books.map(book => [colorOrder(colorOf(book)), book]).sort((a, b) => a[0] - b[0]).map(([, book]) => book);
}

function byStatus(books, now) {
  const year = now.getFullYear();
  const having = status => books.filter(book => book.status === status);
  const finished = having('finished');
  const thisYear = finished.filter(book => finishedYear(book) === year);
  const earlier = finished.filter(book => finishedYear(book) !== year);
  const known = ['reading', 'wishlist', 'finished', 'dnf'];
  const optional = [
    { key: 'favorites', name: 'Favorites', books: books.filter(book => book.isFavorite) },
    { key: 'dnf', name: 'Set aside', books: having('dnf') },
    ...customShelves(books).map(tag => ({ key: `own:${tag}`, name: tag, books: books.filter(book => tagsOf(book).includes(tag)) })),
    { key: 'other', name: 'Everything else', books: books.filter(book => !known.includes(book.status)) },
  ].filter(shelf => shelf.books.length);
  return [
    { key: 'reading', name: 'Reading now', books: having('reading') },
    { key: 'wishlist', name: 'Want to read', books: having('wishlist') },
    ...(thisYear.length ? [{ key: 'finished', name: `Finished in ${year}`, books: thisYear }] : []),
    ...(earlier.length || !thisYear.length ? [{ key: 'earlier', name: thisYear.length ? 'Finished earlier' : 'Finished', books: earlier }] : []),
    ...optional,
  ];
}

function byYear(books) {
  const finished = books.filter(book => book.status === 'finished');
  const years = [...new Set(finished.map(finishedYear))].filter(Boolean).sort((a, b) => b - a);
  return [
    ...years.map(year => ({ key: `year:${year}`, name: `Finished in ${year}`, books: finished.filter(book => finishedYear(book) === year) })),
    { key: 'undated', name: 'Finished, no date', books: finished.filter(book => !finishedYear(book)) },
    { key: 'unfinished', name: 'Not finished yet', books: books.filter(book => book.status !== 'finished') },
  ];
}

function byAuthor(books) {
  const shelves = new Map();
  for (const book of books) {
    const name = String(book.author || '').trim();
    const key = name.toLowerCase() || 'unknown author';
    if (!shelves.has(key)) shelves.set(key, { key: `author:${key}`, name: key === 'unknown author' ? 'Unknown author' : name, books: [] });
    shelves.get(key).books.push(book);
  }
  const unknown = shelf => shelf.key === 'author:unknown author';
  return [...shelves.values()].sort((a, b) => unknown(a) - unknown(b) || b.books.length - a.books.length || a.name.localeCompare(b.name));
}

function byOwn(books) {
  return [
    ...customShelves(books).map(tag => ({ key: `own:${tag}`, name: tag, books: books.filter(book => tagsOf(book).includes(tag)) })),
    { key: 'unshelved', name: 'On no shelf of yours', books: books.filter(book => !tagsOf(book).length) },
  ];
}

export function groupShelves(books, { by = 'status', sort = 'recently-added', now = new Date() } = {}) {
  const all = (books || []).filter(Boolean);
  const group = { year: byYear, author: byAuthor, own: byOwn }[by];
  const shelves = group ? group(all).filter(shelf => shelf.books.length) : byStatus(all, now);
  return shelves.map(shelf => ({ ...shelf, books: sortShelf(shelf.books, sort) }));
}

// The shelf behind Reading, Want to Read, Finished, Favorites and Abandoned: the same one however
// the Library is arranged, and with every finished book on it, not only this year's.
const STATUS_SHELVES = { reading: 'Reading now', wishlist: 'Want to read', finished: 'Finished', favorites: 'Favorites', dnf: 'Set aside' };
export function statusShelf(books, status, { sort = 'recently-added' } = {}) {
  const on = (books || []).filter(book => book && (status === 'favorites' ? book.isFavorite : book.status === status));
  return { key: status, name: STATUS_SHELVES[status], books: sortShelf(on, sort) };
}

// "R. F. Kuang", "RF Kuang" and "r f kuang" are the same words; so are Garcia and García.
const words = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ')
  .reduce((text, word, i, all) => text + (i && !(word.length === 1 && all[i - 1].length === 1) ? ' ' : '') + word, '');

export function matchBooks(books, query) {
  const wanted = words(query).split(' ').filter(Boolean);
  if (!wanted.length) return [];
  const isbn = String(query).replace(/[^0-9xX]/g, '').toLowerCase();
  return books.filter(book => {
    const text = words([book.title, book.author, ...tagsOf(book)].join(' '));
    return wanted.every(word => text.includes(word)) || (isbn.length >= 8 && String(book.isbn || '').replace(/-/g, '').toLowerCase().includes(isbn));
  });
}

// How you arranged your shelves, kept on this device.
const KEY = 'libriq_shelf_arrangement';
const CHOICES = { by: SHELVES_BY, sort: SHELF_SORTS, show: SHELF_SHOWS };
const DEFAULTS = { by: 'status', sort: 'recently-added', show: 'spines' };

function browserStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

export function createArrangement(storage = browserStorage()) {
  const valid = value => Object.fromEntries(Object.entries(DEFAULTS).map(([name, fallback]) => [name, CHOICES[name].some(([id]) => id === value?.[name]) ? value[name] : fallback]));
  let current = DEFAULTS;
  try { current = valid(JSON.parse(storage?.getItem(KEY) || '{}')); } catch { /* unreadable: start again */ }
  return {
    get: () => current,
    set(change) {
      current = valid({ ...current, ...change });
      try { storage?.setItem(KEY, JSON.stringify(current)); } catch { /* full or blocked: keep it for this visit */ }
    },
  };
}
