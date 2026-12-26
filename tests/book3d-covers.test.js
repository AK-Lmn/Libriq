// Phase 1: the 3D book reaches real pages through the one cover builder. Pages opt in with
// { threeD: true }; every other caller keeps the flat cover it has today. The 3D book is
// fluid: its width comes from the page's CSS, so a grid cell or a hero slot can size it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderBook3D } from '../frontend/js/shared/book3d.js';
import { Utils } from '../frontend/js/utils.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const book = { id: 'b1', title: 'Dune', author: 'Frank Herbert', status: 'reading', pageCount: 300, currentPage: 150 };

test('a fluid book carries ratios, not pixel sizes, so CSS can size it', () => {
  const html = renderBook3D(book, { cover: '<div>c</div>', fluid: true });
  assert.match(html, /data-fluid="true"/);
  assert.match(html, /--b3d-r:\s*0\.18/, 'depth ratio, 60 + 300 x 0.0004 -> 0.18');
  assert.match(html, /--b3d-read:\s*0\.5/);
  assert.doesNotMatch(html, /--b3d-w:|--b3d-h:|--b3d-d:/, 'no fixed pixel sizes in the markup');
});

test('the fixed-size book from Phase 0 is unchanged', () => {
  const html = renderBook3D(book, { cover: '', width: 160 });
  assert.match(html, /--b3d-w:\s*160px/);
  assert.doesNotMatch(html, /data-fluid/);
});

test('buildCover stays flat unless a page opts in', () => {
  assert.doesNotMatch(Utils.buildCover(book, 'cover-md'), /book-3d/);
  assert.doesNotMatch(Utils.buildCover(book, 'cover-md', {}), /book-3d/);
  assert.doesNotMatch(Utils.buildCover(book, 'cover-md', { threeD: false }), /book-3d/);
});

test('buildCover with threeD puts the same flat cover on the front of a fluid book', () => {
  const flat = Utils.buildCover(book, 'cover-md');
  const html = Utils.buildCover(book, 'cover-md', { threeD: true });
  assert.match(html, /class="book-3d"[^>]*data-fluid="true"/);
  assert.ok(html.includes(flat.trim()), 'the existing cover markup is the front face, so its selectors and fallback keep working');
  assert.match(html, /--b3d-read:\s*0\.5/);
});

test('a cover with an image keeps its error fallback hook inside the front face', () => {
  const withImage = { ...book, coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg' };
  const html = Utils.buildCover(withImage, 'cover-md', { threeD: true });
  assert.match(html, /b3d-front">\s*<div class="book-cover[^"]*" data-cover-fallback="true"/);
  assert.match(html, /<img /);
});

test('the spine and back take their colour from the same palette as the typeset cover', () => {
  const html = Utils.buildCover(book, 'cover-md', { threeD: true });
  const placeholder = Utils.buildCoverPlaceholder(book.title, book.author);
  const from = /--cover-from:(#[0-9a-f]{6})/i.exec(placeholder)[1];
  assert.ok(html.includes(`--b3d-from:${from}`), `expected spine colour ${from}`);
});

test('a finished book is fully shaded and a wishlist book is not', () => {
  assert.match(Utils.buildCover({ ...book, status: 'finished' }, 'cover-md', { threeD: true }), /--b3d-read:\s*1(;|")/);
  assert.match(Utils.buildCover({ ...book, status: 'wishlist' }, 'cover-md', { threeD: true }), /--b3d-read:\s*0(;|")/);
});

test('the Library, Home, book details, Discover and Quotes opt in; search stays flat', async () => {
  assert.match(await read('frontend/js/features/library/bookcaseView.js'), /Utils\.buildCover\(book, [^{}]*\{ threeD: true \}\)/);
  assert.match(await read('frontend/js/features/dashboard/homeView.js'), /class="home-book"[\s\S]*?Utils\.buildCover\(book, [^{}]*\{ threeD: true \}\)/);
  assert.match(await read('frontend/js/features/bookDetails/bookDetailsView.js'), /[Uu]tils\.buildCover\(book, 'cover-xl', \{ threeD: true, spineText: true \}\)/);
  assert.match(await read('frontend/js/features/recommendations/recommendationsPage.js'), /buildCover\(book, 'cover-md', \{ threeD: true \}\)/);
  assert.match(await read('frontend/js/features/quotes/quotesPage.js'), /buildCover\?\.\(book, 'cover-md', \{ threeD: true \}\)/);
  assert.doesNotMatch(await read('frontend/js/search.js'), /threeD/, 'search stays flat for now');
});

test('fluid sizing is done in container units, and the front face resets the flat cover chrome', async () => {
  const css = await read('frontend/css/components/book-3d.css');
  assert.match(css, /\.book-3d\[data-fluid\]\s*\{[^}]*container-type:\s*inline-size/s);
  assert.match(css, /\.book-3d\[data-fluid\][^{]*\{[^}]*100cqw/s);
  assert.match(css, /\.book-3d \.b3d-front > \.book-cover\s*\{[^}]*transform:\s*none\s*!important/s);
});

test('a fluid book has no spine text unless asked: it faces away on these pages', () => {
  const quiet = renderBook3D(book, { cover: '', fluid: true });
  assert.doesNotMatch(quiet, /b3d-spine-title|b3d-spine-author/, 'unseen text would only add DOM and trip contrast checks');
  assert.match(quiet, /class="b3d-face b3d-spine"/, 'the face itself is still there for the turn');
  const shelf = renderBook3D(book, { cover: '', fluid: true, spineText: true });
  assert.match(shelf, /b3d-spine-title">Dune</);
  assert.match(renderBook3D(book, { cover: '', width: 160 }), /b3d-spine-title">Dune</, 'fixed-size books keep their spine text');
});
