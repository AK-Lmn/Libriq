import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampPage, homeModel, ringOffset, renderHome, renderPanel, stepFront } from '../frontend/js/features/dashboard/homeView.js';
import { coverColorKey, coverSampleSrc, createColorStore } from '../frontend/js/shared/coverColor.js';

const book = (id, status, extra = {}) => ({ id, title: `Title ${id}`, author: `Author ${id}`, status, pageCount: 400, currentPage: 0, dateAdded: '2026-01-01', ...extra });
const reading = [
  book('a', 'reading', { currentPage: 294, pageCount: 490, dateUpdated: '2026-05-03' }),
  book('b', 'reading', { currentPage: 10, dateUpdated: '2026-05-02' }),
  book('c', 'reading', { currentPage: 20, dateUpdated: '2026-05-01' }),
];
const others = [book('d', 'finished'), book('e', 'wishlist')];

test('the most recently touched reading book stands in front, and a chosen one replaces it', () => {
  assert.equal(homeModel([...others, ...reading].reverse()).front.id, 'a');
  assert.equal(homeModel([...others, ...reading], 'c').front.id, 'c');
  assert.equal(homeModel([...others, ...reading], 'd').front.id, 'a', 'a book you are no longer reading cannot stay in front');
});

test('the shelf below holds every other book, not the ones already standing above', () => {
  const model = homeModel([...reading, ...others]);
  assert.deepEqual(model.shelf.map(b => b.id).sort(), ['d', 'e']);
  assert.equal(model.total, 5);
});

test('there are three states: no books, books but none being read, and reading', () => {
  assert.equal(homeModel([]).state, 'empty');
  assert.equal(homeModel(null).state, 'empty');
  assert.equal(homeModel(others).state, 'idle');
  assert.equal(homeModel([...reading, ...others]).state, 'reading');
});

test('swiping goes round, and the neighbours stand on both sides', () => {
  assert.equal(stepFront(reading, 'a', 1).id, 'b');
  assert.equal(stepFront(reading, 'a', -1).id, 'c');
  assert.equal(stepFront(reading, 'c', 1).id, 'a');
  assert.equal(stepFront([reading[0]], 'a', 1).id, 'a');
  assert.deepEqual([0, 1, 2].map(i => ringOffset(i, 0, 3)), [0, 1, -1]);
  assert.deepEqual([0, 1].map(i => ringOffset(i, 0, 2)), [0, 1]);
  assert.deepEqual([0, 1, 2, 3].map(i => ringOffset(i, 1, 4)), [-1, 0, 1, 2]);
});

test('a page number is always whole and inside the book', () => {
  assert.equal(clampPage('294', 490), 294);
  assert.equal(clampPage(500, 490), 490);
  assert.equal(clampPage(-3, 490), 0);
  assert.equal(clampPage('12.7', 490), 12);
  assert.equal(clampPage('', 490), null);
  assert.equal(clampPage('abc', 490), null);
  assert.equal(clampPage(5000, 0), 5000, 'no page count, no upper limit');
});

test('reading: the book, where you are, and one main action', () => {
  const html = renderHome(homeModel([...reading, ...others]));
  assert.match(html, /<h1 class="sr-only">Home<\/h1>/);
  assert.match(html, /<h2 class="home-title">Title a<\/h2>/);
  assert.match(html, /Page 294 of 490/);
  assert.match(html, /196 pages left/);
  assert.match(html, /role="progressbar"[^>]*aria-valuenow="60"/);
  assert.equal(html.match(/data-action="edit-page"/g).length, 1);
  assert.match(html, /data-action="show-book-details" data-book-id="a"/);
  assert.match(html, /data-action="front-book" data-book-id="b"/);
  assert.match(html, /5 books/);
  assert.doesNotMatch(html, /onclick=|NaN|undefined/);
  assert.doesNotMatch(html, /Dashboard|Reading Momentum|Recently Updated/);
});

test('a book with no page count says only what is known', () => {
  const html = renderPanel(book('n', 'reading', { pageCount: null, currentPage: 45 }));
  assert.match(html, /Page 45/);
  assert.doesNotMatch(html, /progressbar|pages left|of 0|NaN/);
  assert.doesNotMatch(renderPanel(book('n', 'reading', { pageCount: null }), { page: 45 }), /type="range"/);
});

test('updating the page happens in place, and the button says what will be saved', () => {
  const html = renderPanel(reading[0], { page: 300 });
  assert.match(html, /<label[^>]*for="homePageInput"[^>]*>What page are you on\?<\/label>/);
  assert.match(html, /id="homePageInput"[^>]*value="300"/);
  assert.match(html, /type="range"[^>]*max="490"[^>]*value="300"/);
  assert.match(html, /Save page 300/);
  assert.match(html, /data-action="finish-book"/);
  assert.match(html, /data-action="cancel-page"/);
  assert.match(renderPanel(reading[0], { page: 490 }), /Finish the book/, 'saving the last page finishes the book, so say so');
});

test('no books yet: an empty place on the shelf, add or import', () => {
  const html = renderHome(homeModel([]));
  assert.match(html, /What are you reading\?/);
  assert.match(html, /data-action="open-search"/);
  assert.match(html, /data-action="import-goodreads"/);
  assert.match(html, /Every book you add stands here/);
  assert.doesNotMatch(html, /data-action="edit-page"|0 books/);
});

test('books but none being read: pick one, starting from the ones you want to read', () => {
  assert.match(renderHome(homeModel(others)), /data-action="navigate" data-route="wishlist"/);
  assert.match(renderHome(homeModel([others[0]])), /data-action="navigate" data-route="library"/);
});

test('titles from outside are escaped everywhere they appear', () => {
  const nasty = '<img src=x onerror=alert(1)>"';
  const html = renderHome(homeModel([{ ...reading[0], title: nasty, author: nasty }, { ...others[0], title: nasty, author: nasty }]));
  assert.doesNotMatch(html, /<img src=x/);
});

test('a problem with saving is said once, in plain words', () => {
  assert.match(renderHome(homeModel(reading), { notice: 'offline' }), /You’re offline/);
  assert.match(renderHome(homeModel(reading), { notice: 'sync-error' }), /data-route="settings"/);
  assert.doesNotMatch(renderHome(homeModel(reading)), /home-notice/);
});

test('cover colours are read from the smallest copy we are allowed to read', () => {
  assert.equal(coverSampleSrc('https://covers.openlibrary.org/b/id/123-L.jpg'), 'https://covers.openlibrary.org/b/id/123-S.jpg');
  assert.match(coverSampleSrc('https://books.google.com/books/content?id=x'), /^\/api\/cover\?url=/);
  assert.equal(coverSampleSrc('https://example.com/cover.jpg'), '');
  assert.equal(coverSampleSrc(''), '');
});

test('colours are remembered between visits without naming the book, and old ones make room', () => {
  const map = new Map();
  const storage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
  const url = 'https://covers.openlibrary.org/b/id/123-L.jpg';
  createColorStore({ storage }).set(url, [1, 2, 3]);
  assert.deepEqual(createColorStore({ storage }).get(url), [1, 2, 3]);
  assert.doesNotMatch([...map.values()].join(), /openlibrary|123-L/);
  const small = createColorStore({ storage, limit: 2 });
  small.set('x', [4, 4, 4]); small.set('y', [5, 5, 5]);
  assert.equal(small.get(url), null);
  assert.deepEqual(small.get('y'), [5, 5, 5]);
  assert.notEqual(coverColorKey('x'), coverColorKey('y'));
});

test('broken or blocked storage does not break Home', () => {
  const broken = { getItem: () => '{nope', setItem: () => { throw new Error('full'); } };
  const store = createColorStore({ storage: broken });
  assert.equal(store.get('x'), null);
  store.set('x', [1, 1, 1]);
  assert.deepEqual(store.get('x'), [1, 1, 1]);
  assert.equal(createColorStore({ storage: { getItem: () => '{"k":"red"}', setItem() {} } }).get('x'), null);
});

test('a book taken off the shelf stands in front, alone, until it goes back', () => {
  const model = homeModel([...reading, ...others], 'b', 'e');
  assert.equal(model.state, 'pulled');
  assert.equal(model.front.id, 'e');
  assert.equal(homeModel([...reading, ...others], 'b', 'c').front.id, 'b', 'a book you are reading is not on the shelf');
  assert.equal(homeModel([...reading, ...others], 'b', 'gone').front.id, 'b');

  const html = renderHome(model);
  assert.equal(html.match(/class="home-book"/g).length, 1);
  assert.match(html, /class="home-spine"[^>]*data-book-id="e"[^>]*data-out="true"/, 'its place on the shelf stays open');
  assert.match(html, /<h2 class="home-title">Title e<\/h2>/);
  assert.match(html, /400 pages/);
  assert.match(html, /data-action="start-reading" data-book-id="e"/);
  assert.match(html, /data-action="put-back"/);
  assert.doesNotMatch(html, /data-action="edit-page"/);
});

test('a finished book off the shelf offers its details, not a fresh start', () => {
  const html = renderHome(homeModel([...reading, ...others], null, 'd'));
  assert.doesNotMatch(html, /start-reading/);
  assert.match(html, /class="home-btn"[^>]*data-action="show-book-details" data-book-id="d"/);
});

test('a spine takes its book off the shelf', () => {
  assert.match(renderHome(homeModel([...reading, ...others])), /class="home-spine"[^>]*data-action="pull-book" data-book-id="d"/);
});

test('the finish date stands under the pages left, and never as an empty line', () => {
  const line = 'At your pace, you’ll finish around Jan 5.';
  assert.match(renderPanel(reading[0], null, line), /class="home-finish">At your pace, you’ll finish around Jan 5\.</);
  assert.match(renderHome(homeModel(reading), { finish: line }), /home-finish/);
  assert.doesNotMatch(renderPanel(reading[0]), /home-finish/);
  assert.doesNotMatch(renderPanel(reading[0], { page: 300 }, line), /home-finish/, 'not while the page is being changed');
});
