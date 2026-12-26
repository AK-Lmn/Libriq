import assert from 'node:assert/strict';
import { createRecommendationsPage } from '../frontend/js/features/recommendations/recommendationsPage.js';
import { createDiscoverDom } from './discover-page-fixture.mjs';

const { main, root, status, documentRoot } = createDiscoverDom();
const saved = { id: 'saved', title: 'Saved <Book>', author: 'Known Author', status: 'wishlist', rating: 5, isFavorite: true, genres: ['Fantasy'], dateAdded: '2026-01-01T00:00:00Z' };
const pick = { id: 'new', title: 'New <Book>', author: 'New Author', coverUrl: 'https://covers.example/new.png', sources: ['openlibrary'], sourceBadges: ['Open Library'], firstPublishYear: 2020, olid: 'OL1W', isbn: '9780000000001' };
let books = [saved];
let online = true;
let failSubjects = false;
let failClassics = false;
let subjectLoader = async () => failSubjects ? Promise.reject(new Error('unavailable')) : [pick, saved, { ...pick }];
let subjectCalls = 0;
let classicCalls = 0;
let classicsWait = null;
let classicsLoader = null;
const calls = [];
const sanitize = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const render = createRecommendationsPage({
  storage: { getBooks: () => books, getBookById: id => books.find(book => book.id === id) || null },
  library: { setStatus: (id, status) => calls.push(['status', id, status]), showDetailsModal: id => calls.push(['details', id]), showAddModal: book => calls.push(['add', book]) },
  bookApi: {
    isSameBook: (left, right) => left.id === right.id || left.olid && left.olid === right.olid,
    buildSourceBadgeData: book => ({ sourceBadges: book.sourceBadges || [], sources: book.sources || [] }),
    searchBySubject: (...args) => { subjectCalls++; return subjectLoader(...args); },
    searchCuratedClassics: async options => { classicCalls++; await classicsWait; if (classicsLoader) return classicsLoader(options); if (failClassics) throw new Error('unavailable'); return [{ id: 'classic', title: 'A Free Classic', author: 'Classic Author', gutenbergId: 1, sources: ['gutendex'], sourceBadges: ['Project Gutenberg'] }]; },
  },
  utils: { sanitize, formatDisplayName: value => String(value), buildCover: book => '<div class="book-cover">' + sanitize(book.title) + '</div>' },
  constants: { STATUS: { READING: 'reading', WISHLIST: 'wishlist', FINISHED: 'finished' } },
  actions: { isOnline: () => online, openSearch: () => calls.push(['search']), navigate: page => calls.push(['navigate', page]) },
  documentRoot,
});
const clicked = () => main.listeners.find(([type]) => type === 'click')[1];
const click = (action, extra = {}) => clicked()({ target: { closest: () => ({ dataset: { action, ...extra } }) } });
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const pending = render();
assert.match(main.innerHTML, /id="recommendationsPage"/);
assert.match(main.innerHTML, /<h1 class="shelf-title">Discover<\/h1>/);
assert.match(main.innerHTML, /data-subject="fantasy"/, 'the shelf is up before its books');
assert.match(main.innerHTML, /class="discover-gap"/, 'empty places while the books are fetched');
assert.match(main.innerHTML, /What should I read next\?[\s\S]*Waiting on your shelf[\s\S]*Saved &lt;Book&gt;[\s\S]*subjectDiscoveryRoot/, 'your own books come before new ones');
assert.match(main.innerHTML, /data-action="picker-start" data-book-id="saved"/);
assert.doesNotMatch(main.innerHTML, /data-action="picker-(mood|others)"/, 'one book: nothing to choose between');
await pending;
assert.equal(subjectCalls, 1);
assert.equal(classicCalls, 1);
assert.equal(root.attributes['aria-busy'], 'false');
assert.equal(status.textContent, '2 shelves of books found');
assert.match(root.innerHTML, /New &lt;Book&gt;/);
assert.match(root.innerHTML, /Free on Project Gutenberg[\s\S]*A Free Classic/);
assert.equal((root.innerHTML.match(/data-book-id="new"/g) || []).length, 1, 'a book stands once');
assert.doesNotMatch(root.innerHTML, /Saved &lt;Book&gt;|discover-gap|Show others/, 'no book you have, no empty place, nothing more to show');
assert.doesNotMatch(main.innerHTML + root.innerHTML, /onclick=|www.figma.com/);
click('open-search');
click('picker-details', { bookId: 'saved' });
click('open-recommendation', { bookId: 'new' });
assert.deepEqual(calls.slice(0, 2), [['search'], ['details', 'saved']]);
assert.deepEqual(calls[2], ['add', { ...pick, description: 'No description available yet.', genres: [], subjects: [] }]);
// The live saved record wins over a page drawn earlier or a different provider ID.
books.push({ ...pick, id: 'saved-alias' });
click('open-recommendation', { bookId: 'new' });
assert.deepEqual(calls.at(-1), ['details', 'saved-alias']);
books = [saved];
// Starting one takes you Home, where it now stands.
click('picker-start', { bookId: 'saved' });
assert.deepEqual(calls.slice(-2), [['status', 'saved', 'reading'], ['navigate', 'dashboard']]);

// Six stand on a shelf; "Show others" brings the rest, then starts again.
subjectLoader = async () => Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, title: `Number ${i}`, author: 'A' }));
click('refresh-recommendations');
await flush();
assert.equal(subjectCalls, 2);
assert.equal(classicCalls, 2);
assert.equal(main.listeners.length, 1);
assert.match(root.innerHTML, /data-action="show-others" data-subject="fantasy"/);
assert.match(root.innerHTML, /Number 5/);
assert.doesNotMatch(root.innerHTML, /Number 6/);
const row = { innerHTML: '', scrollLeft: 40 };
const showOthers = () => clicked()({ target: { closest: () => ({ dataset: { action: 'show-others', subject: 'fantasy' }, closest: () => ({ querySelector: () => row }) }) } });
showOthers();
assert.match(row.innerHTML, /Number 6[\s\S]*Number 7/);
assert.doesNotMatch(row.innerHTML, /Number 5/);
assert.equal(row.scrollLeft, 0);
showOthers();
assert.match(row.innerHTML, /Number 0/);
subjectLoader = async () => { if (failSubjects) throw new Error('unavailable'); return [pick]; };

// Genres share their best known books. Each shelf takes twelve at most, so the last still fills.
const popular = ({ limit }) => Array.from({ length: limit }, (_, i) => ({ id: `p${i}`, title: `Popular ${i}`, author: 'A' }));
books = [{ ...saved, genres: ['Fantasy', 'Romance', 'Horror'] }];
subjectLoader = async (key, options) => popular(options);
classicsLoader = async options => popular(options);
await render();
assert.deepEqual(root.innerHTML.split('<section').slice(1).map(shelf => [(shelf.match(/class="shelf-book"/g) || []).length, /show-others/.test(shelf)]), Array(4).fill([6, true]), 'four full shelves with others to show');
assert.equal(new Set(root.innerHTML.match(/Popular \d+/g)).size, 24, 'and no book on two of them');
books = [saved];
classicsLoader = null;
subjectLoader = async () => { if (failSubjects) throw new Error('unavailable'); return [pick]; };
subjectCalls = classicCalls = 2;

// One slow book site does not hold back the others.
let releaseClassics;
classicsWait = new Promise(resolve => { releaseClassics = resolve; });
const slow = render();
await flush();
assert.match(root.innerHTML, /New &lt;Book&gt;/, 'the shelf that is ready shows its books');
assert.match(root.innerHTML, /Free on Project Gutenberg[\s\S]*discover-gap/, 'the slow shelf still waits');
assert.equal(root.attributes['aria-busy'], 'true');
releaseClassics();
await slow;
assert.match(root.innerHTML, /A Free Classic/);
assert.equal(root.attributes['aria-busy'], 'false');
classicsWait = null;
subjectCalls = 2;

online = false;
await render();
assert.match(main.innerHTML, /You are offline/);
assert.match(main.innerHTML, /Saved &lt;Book&gt;/);
assert.equal(subjectCalls, 2);
online = true;
failSubjects = true;
await render();
assert.match(root.innerHTML, /A Free Classic/);
assert.doesNotMatch(root.innerHTML, /data-subject="fantasy"/, 'a shelf with nothing on it comes down');
failClassics = true;
await render();
assert.match(root.innerHTML, /No new books right now[\s\S]*data-action="refresh-recommendations"/);

// A late reply cannot replace a page drawn after it.
failSubjects = failClassics = false;
let release;
subjectLoader = () => new Promise(resolve => { release = resolve; });
const stale = render();
await flush();
const releaseStale = release;
books = [];
subjectLoader = async key => [{ id: `for-${key}`, title: `For ${key}`, author: 'A' }];
await render();
releaseStale([pick]);
await stale;
// A new reader gets shelves too, not an empty page.
assert.match(main.innerHTML, /Some good places to start/);
assert.match(root.innerHTML, /For fiction[\s\S]*For fantasy[\s\S]*For romance/);
assert.doesNotMatch(main.innerHTML, /Waiting on your shelf|What should I read next/);
assert.doesNotMatch(root.innerHTML, /data-book-id="new"/);
assert.equal(main.listeners.length, 1);
console.log('Discover page tests passed (shelves, providers, show others, refresh, errors, offline, stale replies, new reader).');
