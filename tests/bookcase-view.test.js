import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookcaseModel, foundGroups, renderArrange, renderBookcase } from '../frontend/js/features/library/bookcaseView.js';

const now = new Date('2026-12-26T12:00:00');
const book = (id, status, extra = {}) => ({ id, title: `Title ${id}`, author: `Author ${id}`, status, pageCount: 400, currentPage: 0, dateAdded: '2026-01-01', tags: [], ...extra });
const books = [
  book('r', 'reading', { currentPage: 240 }),
  book('r0', 'reading', { currentPage: 0 }),
  book('w', 'wishlist', { isFavorite: true, pageCount: 559 }),
  ...Array.from({ length: 8 }, (_, i) => book(`f${i}`, 'finished', { rating: i % 6, dateFinished: '2026-02-01' })),
];
const arrangement = { by: 'status', sort: 'recently-added', show: 'spines' };
const model = (state = {}, list = books, how = {}) => bookcaseModel(list, { ...arrangement, ...how }, state, now);
const html = (...args) => renderBookcase(model(...args));
const count = (text, pattern) => (text.match(pattern) || []).length;

test('each state of the page draws its own view', () => {
  assert.equal(model().view, 'shelves');
  assert.equal(model({}, []).view, 'empty');
  assert.equal(model({ open: 'wishlist' }).view, 'open');
  assert.equal(model({ open: 'gone' }).view, 'shelves', 'a shelf that no longer exists falls back to the bookcase');
  assert.equal(model({ query: 'title' }).view, 'search');
  assert.equal(model({ query: '' }).view, 'shelves', 'the bookcase stays until you type');
  assert.equal(model({ pulledId: 'w', query: 'title' }).view, 'pulled');
  assert.equal(model({ pulledId: 'removed' }).view, 'shelves');
});

test('the bookcase names every shelf on its edge, and the whole edge opens it', () => {
  const page = html();
  assert.match(page, /<h1[^>]*>Library<\/h1>/);
  assert.match(page, />11 books</);
  assert.match(page, /data-action="open-shelf" data-shelf="wishlist" aria-label="Want to read, 1 book"/);
  assert.match(page, /aria-label="Finished in 2026, 8 books"/);
});

test('books you are reading stand cover out with a bookmark where you stopped', () => {
  const page = html();
  assert.match(page, /class="shelf-ribbon"[^>]*>60%</);
  assert.equal(count(page, /class="shelf-ribbon"/g), 1, 'no bookmark in a book you have not begun');
  assert.match(page, /aria-label="Title r by Author r, reading, 60% read"/);
  assert.match(page, /data-action="open-search" aria-label="Add a book"/);
});

test('other shelves show spines, or covers if you chose covers', () => {
  assert.equal(count(html(), /data-action="take-out"[^>]*class="home-spine|class="home-spine"/g), 10, 'nine books, the favorite twice');
  const covers = html({}, books, { show: 'covers' });
  assert.equal(count(covers, /class="home-spine"/g), 0);
  assert.match(covers, /class="spine-star|shelf-star/, 'a favorite keeps its star');
});

test('a very full shelf shows the first books and a way to all of them', () => {
  const many = Array.from({ length: 200 }, (_, i) => book(`m${i}`, 'wishlist'));
  const page = html({}, many);
  assert.ok(count(page, /class="home-spine"/g) <= 40);
  assert.match(page, />All 200</);
});

test('an open shelf stands three covers to a row with the rating under each', () => {
  const page = html({ open: 'finished' });
  assert.match(page, /<h1[^>]*>Finished in 2026<\/h1>/);
  assert.match(page, /data-action="close-shelf"/);
  assert.equal(count(page, /class="shelf-grid"/g), 3);
  assert.match(page, /class="shelf-mark"[^>]*>.*?5</s);
});

test('a book taken out says what it is to you and offers one next step', () => {
  const wanted = html({ pulledId: 'w', from: 'wishlist' });
  assert.match(wanted, /Want to read, 559 pages/);
  assert.match(wanted, /class="home-btn"[^>]*data-action="start-reading"/);
  assert.match(wanted, /data-action="show-book-details"[^>]*>See details/);
  assert.match(wanted, /data-action="put-back"/);
  assert.match(wanted, /class="shelf-gap"/, 'its place on the shelf is empty');
  assert.match(html({ pulledId: 'r' }), /class="home-btn"[^>]*data-action="update-progress"/);
  assert.match(html({ pulledId: 'f1' }), /class="home-btn"[^>]*data-action="show-book-details"/);
});

test('with no books there are empty shelves to fill, and nothing to arrange', () => {
  const page = html({}, []);
  assert.match(page, /No books yet/);
  assert.match(page, /What are you reading\?/);
  assert.match(page, /data-action="import-goodreads"[^>]*>Bring your books from Goodreads/);
  assert.doesNotMatch(page, /Kindle/, 'the Kindle file brings highlights, not books');
  assert.doesNotMatch(page, /data-action="arrange"/);
});

test('search finds your books first, then books you do not have', () => {
  const poppy = { title: 'The Poppy War', author: 'Author w' };
  const other = { title: 'Something else', author: 'Another' };
  const groups = foundGroups([books[2]], [other, poppy], 'author w');
  assert.deepEqual(groups.map(g => [g.title, g.books.map(b => b.title)]), [['More by Author w', ['The Poppy War']], ['Also found', ['Something else']]]);
  assert.deepEqual(foundGroups([], [other], 'some').map(g => g.title), ['Not on your shelves yet']);
  const page = renderBookcase(model({ query: 'title w', found: { status: 'done', books: [poppy] } }));
  assert.match(page, /On your shelves/);
  assert.match(page, /data-action="add-found" data-found="0" aria-label="Add The Poppy War by Author w"/);
});

test('search says plainly when it cannot look further, and offers a way on', () => {
  const page = status => renderBookcase(model({ query: 'zzz', found: { status, books: [] } }));
  assert.match(page('offline'), /offline/i);
  assert.match(page('failed'), /data-action="retry-search"/);
  assert.match(page('done'), /data-action="open-manual-entry"/);
  assert.match(page('busy'), /Looking for more/);
});

test('titles, shelf names and searches cannot inject markup', () => {
  const nasty = '"><img src=x onerror=alert(1)>';
  const list = [book('x', 'wishlist', { title: nasty, author: nasty, tags: [nasty] }), book('y', 'reading', { title: nasty, currentPage: 5 })];
  for (const state of [{}, { open: `own:${nasty}` }, { pulledId: 'x' }, { query: nasty, found: { status: 'done', books: [{ title: nasty, author: nasty }] } }]) {
    for (const show of ['spines', 'covers']) assert.doesNotMatch(html(state, list, { show }), /<img src=x/);
  }
});

test('a title with dollar signs in it is shown as it is', () => {
  const page = html({ pulledId: 'x', from: 'wishlist' }, [book('x', 'wishlist', { title: 'Rich $& $1 Poor' })]);
  assert.match(page, /aria-label="Details for Rich \$&amp; \$1 Poor"/);
  assert.match(page, /class="shelf-gap" style="--w:\d+px;--h:\d+px"/);
});

test('a status page is one opened shelf, however the Library is arranged', () => {
  const list = [...books, book('old', 'finished', { dateFinished: '2019-05-01' }), book('gone', 'dnf')];
  const opened = (status, how) => model({ status }, list, how).opened;
  for (const by of ['status', 'year', 'author', 'own']) {
    assert.deepEqual(['reading', 'wishlist', 'finished', 'favorites', 'dnf'].map(status => [opened(status, { by }).name, opened(status, { by }).books.length]),
      [['Reading now', 2], ['Want to read', 1], ['Finished', 9], ['Favorites', 1], ['Set aside', 1]]);
  }
  assert.equal(model({ status: 'finished' }, list).view, 'open');
  assert.equal(model({ status: 'finished', query: '' }, list).view, 'open', 'it stays until you type');
  assert.equal(model({ status: 'finished', pulledId: 'old' }, list).from.name, 'Finished', 'a book goes back where you took it from');
  assert.equal(model({ status: 'finished', query: 'title w' }, list).matches.length, 1, 'search looks on every shelf');
});

test('an empty status page says what goes there', () => {
  const page = status => html({ status }, []);
  for (const status of ['reading', 'wishlist']) assert.match(page(status), /class="shelf-hint"[\s\S]*data-action="open-search"[^>]*>Find a book/);
  for (const status of ['finished', 'favorites', 'dnf']) {
    assert.match(page(status), /class="shelf-hint"/);
    assert.doesNotMatch(page(status), /Find a book/);
  }
  assert.match(page('dnf'), /No books/);
  assert.match(page('dnf'), /data-action="close-shelf"/);
  assert.doesNotMatch(page('dnf'), /data-action="arrange"/);
});

test('on a status page only the order can be arranged', () => {
  const sheet = renderArrange({ by: 'author', sort: 'color', show: 'covers' }, { orderOnly: true });
  assert.equal(count(sheet, /data-name="sort"/g), 7);
  assert.doesNotMatch(sheet, /data-name="(by|show)"/);
});

test('the arrange sheet marks the current choices', () => {
  const sheet = renderArrange({ by: 'author', sort: 'color', show: 'covers' });
  assert.equal(count(sheet, /aria-pressed="true"/g), 3);
  assert.match(sheet, /data-name="sort" data-value="color" aria-pressed="true"/);
  assert.equal(count(sheet, /data-name="sort"/g), 7);
});
