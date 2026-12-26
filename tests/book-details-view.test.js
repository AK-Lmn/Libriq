// Book details: the book on its shelf, with your quotes and notes kept beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookFacts, progressLine, readLinks, renderDescription, renderDetails, renderQuotes, shelfName } from '../frontend/js/features/bookDetails/bookDetailsView.js';

const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const utils = { sanitize: esc, formatDate: value => `date:${value}`, buildCover: () => '<div class="book-3d"></div>' };
const base = { id: 'a', title: 'Dune', author: 'Frank Herbert', status: 'reading', currentPage: 40, pageCount: 100, rating: null, tags: [], genres: [], quotes: [], notes: '' };
const draw = extra => renderDetails({ ...base, ...extra }, { utils, sources: [] });

test('the shelf the book stands on says where it is', () => {
  assert.equal(shelfName('reading'), 'Reading now');
  assert.equal(shelfName('wishlist'), 'Want to read');
  assert.equal(shelfName('finished'), 'Finished');
  assert.equal(shelfName('dnf'), 'Set aside');
  assert.match(draw({ status: 'wishlist' }), /class="book-details-shelf"[^>]*>\s*<span>Want to read<\/span>/);
});

test('progress is told in pages, and only while you read', () => {
  assert.deepEqual(progressLine(base), { percent: 40, at: 'Page 40 of 100', left: '60 pages left' });
  assert.equal(progressLine({ ...base, currentPage: 99 }).left, '1 page left');
  assert.equal(progressLine({ ...base, currentPage: 400 }).at, 'Page 100 of 100', 'never past the end');
  assert.equal(progressLine({ ...base, pageCount: 0 }), null);
  assert.equal(progressLine({ ...base, status: 'finished' }), null);
  assert.match(draw({}), /role="progressbar"[^>]*aria-valuenow="40"/);
  assert.doesNotMatch(draw({ status: 'wishlist' }), /progressbar/);
});

test('one main button, and it is the next thing to do with the book', () => {
  assert.match(draw({}), /id="bookDetailsPrimaryBtn"[^>]*data-next="progress"[^>]*>Update page</);
  assert.match(draw({}), /id="bookDetailsFinishBtn"[^>]*>Mark finished</);
  assert.match(draw({ status: 'wishlist' }), /data-next="start"[^>]*>Start reading</);
  assert.match(draw({ status: 'wishlist' }), /id="bookDetailsFinishBtn"[^>]*>I’ve read it</);
  assert.doesNotMatch(draw({ status: 'finished' }), /bookDetailsPrimaryBtn|bookDetailsFinishBtn/);
});

test('stars wait until you have started the book', () => {
  assert.doesNotMatch(draw({ status: 'wishlist' }), /set-book-rating/);
  assert.match(draw({ status: 'wishlist', rating: 3 }), /set-book-rating/, 'a rating you gave is never hidden');
  const html = draw({ rating: 4 });
  assert.equal(html.match(/class="star filled"/g).length, 4);
  assert.match(html, /data-rating="4" aria-pressed="true" aria-label="Rate 4 out of 5"/);
  assert.match(html, /book-details-rating-text">Your rating</);
  assert.match(draw({}), /book-details-rating-text">Not rated</);
});

test('a quote slip has the words, the page and your thought', () => {
  const html = renderQuotes([
    { id: '1', text: 'Fear <is>', page: 3, note: 'Mine' },
    { id: '2', text: '', note: 'Only a note', page: 9, source: 'kindle' },
    { id: '3', text: '', note: '' },
  ], esc);
  assert.match(html, /<blockquote class="quote-list-text">Fear &lt;is&gt;<\/blockquote>/);
  assert.match(html, /p\. 3/);
  assert.match(html, /Mine/);
  assert.match(html, /<p class="quote-list-text">Only a note<\/p>/, 'a note is not set as a quote');
  assert.match(html, /Kindle note/);
  assert.match(html, /Untitled quote/);
  assert.match(renderQuotes([], esc), /None yet\. Keep a line you want to come back to\./);
});

test('the quote form and tag form stay closed until you ask for them', () => {
  assert.match(draw({}), /id="bookQuoteForm"[^>]*hidden/);
  assert.match(draw({ tags: ['Club'] }), /id="bookTagsForm"[^>]*hidden/);
  assert.match(draw({ tags: ['Club'] }), /id="editBookTagsBtn"[^>]*>Edit</);
  assert.match(draw({}), /id="editBookTagsBtn"[^>]*>Add tags</);
});

test('facts list only what is known', () => {
  assert.deepEqual(bookFacts({ status: 'reading' }, utils), []);
  assert.deepEqual(bookFacts({ publishYear: 2017, publisher: 'Grand Central', pageCount: 1490, genres: ['a', 'b', 'c', 'd'], dateStarted: 'x' }, utils, ['Open Library']), [
    ['Published', '2017, Grand Central'], ['Pages', '1,490'], ['Genre', 'a, b, c'], ['Started', 'date:x'], ['Details from', 'Open Library'],
  ]);
});

test('only web links are offered for reading, each once', () => {
  assert.deepEqual(readLinks({ archiveUrl: 'javascript:alert(1)', readableSourceLinks: ['https://archive.org/details/x', 'https://archive.org/details/x', 'https://openlibrary.org/b/1', 'nope'] }), [
    { href: 'https://archive.org/details/x', label: 'Read it on Internet Archive' },
    { href: 'https://openlibrary.org/b/1', label: 'Read it on openlibrary.org' },
  ]);
  assert.deepEqual(readLinks({}), []);
});

test('a long description is folded, a short one is not, and markup is dropped', () => {
  assert.doesNotMatch(renderDescription('Short <b>one</b>.', esc), /<button|<b>/);
  assert.match(renderDescription('Long. '.repeat(100), esc), /class="book-details-desc-text is-folded"[\s\S]*<button[^>]*aria-expanded="false"[^>]*>Read more</);
  assert.equal(renderDescription('', esc), '');
});

test('any book can be edited, and one you are reading can be set aside', () => {
  for (const status of ['reading', 'wishlist', 'finished', 'dnf']) assert.match(draw({ status }), /id="editBookBtn"[^>]*>Edit book</, status);
  assert.match(draw({}), /id="bookDetailsSetAsideBtn"[^>]*>Set aside</);
  assert.doesNotMatch(draw({ status: 'wishlist' }), /bookDetailsSetAsideBtn/);
  assert.match(draw({ status: 'dnf' }), /data-next="start"[^>]*>Pick it up again</);
});

test('a book you are reading says when you will finish it, once that is known', () => {
  const line = 'At your pace, you’ll finish around Jan 5.';
  assert.match(renderDetails(base, { utils, finish: line }), /class="home-finish">At your pace/);
  assert.doesNotMatch(draw(), /home-finish/);
  assert.doesNotMatch(renderDetails({ ...base, status: 'finished' }, { utils, finish: line }), /home-finish/);
});
