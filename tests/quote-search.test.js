import test from 'node:test';
import assert from 'node:assert/strict';
import { searchWords, markWords, excerpt } from '../frontend/js/shared/searchWords.js';
import { aggregateLibraryQuotes, createQuotesPage, filterLibraryQuotes, quoteLines } from '../frontend/js/features/quotes/quotesPage.js';
import { bookcaseModel, renderBookcase } from '../frontend/js/features/library/bookcaseView.js';
import { matchBooks } from '../frontend/js/features/library/shelves.js';

const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const line = (id, text, extra = {}) => ({ id, text, note: '', page: null, ...extra });
const books = [
  { id: 'left', title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', status: 'finished', quotes: [
    line('scattered', 'The matter, in the end, is that a journey ends.'),
    line('curly', 'You don’t know what you’re doing,\nand that is all right.', { source: 'kindle' }),
  ] },
  { id: 'sea', title: 'Circe', author: 'Madeline Miller', status: 'finished', quotes: [
    line('phrase', 'It is the journey that matters.'),
    line('accent', 'Café tables under the moonlight.', { note: 'Read aloud to José' }),
  ] },
];
const quotes = aggregateLibraryQuotes(books);
const ids = (query, options) => filterLibraryQuotes(quotes, { query, ...options }).map(quote => quote.id);

test('apostrophes, accents, line breaks and punctuation do not get in the way', () => {
  for (const query of ["don't know", 'don’t know', 'dont know', 'doing and that', 'DOING, AND']) assert.deepEqual(ids(query), ['curly'], query);
  assert.deepEqual(ids('cafe'), ['accent']);
  assert.deepEqual(ids('jose'), ['accent'], 'notes are searched too');
});

test('words are found in any order, and across the quote and its book', () => {
  assert.deepEqual(ids('moonlight tables'), ['accent']);
  assert.deepEqual(ids('miller journey'), ['phrase']);
  assert.deepEqual(ids('light'), ['accent'], 'part of a word is enough');
  assert.deepEqual(ids('journey zebra'), []);
});

test('the exact phrase comes before the same words scattered about', () => {
  assert.deepEqual(ids('journey that matter'), ['phrase', 'scattered']);
  assert.deepEqual(ids('the journey'), ['phrase', 'scattered']);
});

test('a search with no words in it still looks for what was typed', () => {
  const emoji = aggregateLibraryQuotes([{ id: 'a', quotes: [line('book', 'memoria 📚'), line('none', 'plain')] }]);
  assert.deepEqual(filterLibraryQuotes(emoji, { query: '📚' }).map(quote => quote.id), ['book']);
  assert.deepEqual(filterLibraryQuotes(emoji, { query: ' ' }).length, 2);
});

test('book search forgives a missing apostrophe as well', () => {
  const list = [{ id: 'h', title: 'The Handmaid’s Tale', author: 'Margaret Atwood' }];
  for (const query of ['handmaids', "handmaid's tale", 'handmaid’s']) assert.equal(matchBooks(list, query).length, 1, query);
  assert.equal(searchWords('R. F. Kuang'), 'rf kuang');
});

test('matched words are marked in the original text, and everything is escaped', () => {
  assert.equal(markWords('You don’t know', "don't", esc), 'You <mark>don’t</mark> know');
  assert.equal(markWords('Café & <b>cafe</b>', 'cafe', esc), '<mark>Café</mark> &amp; &lt;b&gt;<mark>cafe</mark>&lt;/b&gt;');
  assert.equal(markWords('moonlight', 'light', esc), 'moon<mark>light</mark>');
  assert.equal(markWords('百年孤独の本', '孤独', esc), '百年<mark>孤独</mark>の本');
  assert.equal(markWords('A wizard and a cat', 'a wizard', esc), '<mark>A</mark> <mark>wizard</mark> and <mark>a</mark> cat', 'a short word is only marked on its own');
  assert.equal(markWords('Cafe\u0301 time', 'cafe', esc), '<mark>Cafe\u0301</mark> time', 'an accent stays with its letter');
  assert.equal(markWords('<i>plain</i>', '', esc), '&lt;i&gt;plain&lt;/i&gt;');
});

test('an excerpt shows the part that matched', () => {
  const long = `${'Before it there was nothing to see. '.repeat(12)}Then a lighthouse appeared. ${'After it the road went on. '.repeat(12)}`;
  const part = excerpt(long, 'lighthouse');
  assert.match(part, /^….*lighthouse appeared.*…$/);
  assert.ok(part.length < 170, `${part.length}`);
  assert.equal(excerpt('A short\nline.', 'line'), 'A short line.');
});

test('Library search finds what a line says, not every line of a book you named', () => {
  const found = query => quoteLines(quotes, query).map(quote => quote.id);
  assert.deepEqual(found('circe'), []);
  assert.deepEqual(found('journey'), ['scattered', 'phrase']);
  assert.deepEqual(found('the'), [], 'words that are in everything find nothing');
  assert.deepEqual(found('th'), []);
  assert.deepEqual(found('light'), [], 'whole words from their start, so books stay the main thing');
  assert.deepEqual(found('moon'), ['accent']);
});

test('the Library shows matching quotes between your books and new ones', () => {
  const arrangement = { by: 'status', sort: 'recently-added', show: 'spines' };
  const html = query => renderBookcase(bookcaseModel(books, arrangement, { query }));
  assert.match(html('journey'), /In your quotes[\s\S]*<mark>journey<\/mark>[\s\S]*data-action="open-quotes" data-query="journey"[^>]*>See them in Quotes[\s\S]*id="shelfWeb"/);
  assert.match(html('moon'), /data-query="moon"[^>]*>See it in Quotes/);
  assert.doesNotMatch(html('circe'), /In your quotes/);
});

test('the Quotes page can be opened on a search', () => {
  const elements = { mainContent: { innerHTML: '', addEventListener() {} }, quotesLibraryList: { innerHTML: '' }, quotesResultsStatus: { textContent: '' } };
  const render = createQuotesPage({ storage: { getBooks: () => books }, utils: { sanitize: esc }, documentRoot: { getElementById: id => elements[id] } });
  render.search('journey');
  render();
  assert.match(elements.mainContent.innerHTML, /value="journey"/);
  assert.match(elements.quotesLibraryList.innerHTML, /the <mark>journey<\/mark> that matters/);
  assert.equal(elements.quotesResultsStatus.textContent, '2 of 4 quotes');
  render.search('');
  render();
  assert.doesNotMatch(elements.quotesLibraryList.innerHTML, /<mark>/);
});

test('a big collection is drawn a part at a time, and a book carries on where it stopped', () => {
  const big = [0, 1].map(k => ({ id: `b${k}`, title: `Book ${k}`, author: 'A', quotes: Array.from({ length: 60 }, (_, i) => line(`${k}-${i}`, `line ${k}-${i}.`)) }));
  let click;
  let slips = '';
  const last = { insertAdjacentHTML: (_, html) => { slips += html; } };
  const list = { innerHTML: '', insertAdjacentHTML(_, html) { this.innerHTML += html; }, querySelector: () => last };
  const more = { hidden: true, dataset: { action: 'more-quotes' } };
  const elements = { mainContent: { innerHTML: '', addEventListener: (type, run) => { if (type === 'click') click = run; } }, quotesLibraryList: list, quotesMore: more };
  const render = createQuotesPage({ storage: { getBooks: () => big }, utils: { sanitize: esc }, documentRoot: { getElementById: id => elements[id] } });
  const count = html => (html.match(/<article/g) || []).length;
  const showMore = () => click({ target: { closest: () => more } });
  render();
  assert.equal(count(list.innerHTML), 40);
  assert.equal(more.hidden, false);
  showMore();
  assert.equal(count(slips), 20, 'the rest of the first book goes under the first book');
  assert.equal(count(list.innerHTML), 60, 'and the second book starts');
  assert.equal((list.innerHTML.match(/class="quotes-book"/g)).length, 2);
  slips = '';
  render();
  assert.equal(count(list.innerHTML), 80, 'coming back from a book, as much is drawn as before');
  showMore();
  assert.equal(count(slips), 40);
  assert.equal(more.hidden, true, 'nothing left to show');
  render.search('line');
  render();
  assert.equal(count(list.innerHTML), 40, 'a new search starts from the top');
});
