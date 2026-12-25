import test from 'node:test';
import assert from 'node:assert/strict';
import { addLabel, bookLine, readAddForm, renderByHand, renderChosen, renderResult, renderUpdatePage } from '../frontend/js/features/addBook/addBookView.js';
import { Utils } from '../frontend/js/utils.js';

const book = { title: 'Circe', author: 'Madeline Miller', publishYear: 2018, pageCount: 393 };
const checked = html => /value="(\w+)" checked/.exec(html)?.[1];

test('the button says which shelf the book goes to', () => {
  assert.equal(addLabel('reading'), 'Add to Reading now');
  assert.equal(addLabel('wishlist'), 'Add to Want to read');
  assert.equal(addLabel('finished'), 'Add to Finished');
  assert.equal(addLabel('dnf'), 'Add to Set aside');
});

test('a result shows its year and pages, and leaves out what is not known', () => {
  assert.equal(bookLine(book), '2018, 393 pages');
  assert.equal(bookLine({ publishYear: 2018 }), '2018');
  assert.equal(bookLine({ pageCount: 1 }), '1 page');
  assert.equal(bookLine({ pageCount: 0 }), '');
});

test('a new book offers Add; one of yours says its shelf and opens instead', () => {
  const found = renderResult(book, { utils: Utils });
  assert.match(found, /data-add-book/);
  assert.match(found, /2018, 393 pages/);
  const own = renderResult({ ...book, status: 'wishlist' }, { utils: Utils, own: true });
  assert.doesNotMatch(own, /data-add-book/);
  assert.match(own, /Want to read/);
});

test('text from the web is escaped everywhere it is drawn', () => {
  const bad = { title: '<img src=x onerror=1>', author: '"><b>x', description: '<script>1</script>Hi <b>there</b>', status: 'reading' };
  for (const html of [renderResult(bad, { utils: Utils }), renderChosen(bad, { utils: Utils }), renderByHand(bad, { utils: Utils }), renderUpdatePage(bad, { utils: Utils })]) {
    assert.doesNotMatch(html, /<img src=x|<script|"><b>x/);
  }
});

test('a chosen book starts on Want to read, with the page and stars put away', () => {
  const html = renderChosen(book, { utils: Utils });
  assert.equal(checked(html), 'wishlist');
  assert.match(html, /id="pageProgressGroup"[^>]*hidden/);
  assert.match(html, /id="ratingGroup"[^>]*hidden/);
  assert.match(html, /book-details-shelf"><span[^>]*>Want to read/);
  assert.doesNotMatch(html, /value="dnf"/);
  assert.doesNotMatch(html, /About this book/, 'no heading over nothing');
  assert.match(renderChosen({ ...book, description: 'A witch.' }, { utils: Utils }), /About this book[\s\S]*A witch\./);
});

test('by hand keeps the rarely used fields folded, unless one is filled in', () => {
  const empty = renderByHand({}, { utils: Utils });
  assert.match(empty, /id="addMoreFields" hidden/);
  assert.match(empty, /value="dnf"/);
  const filled = renderByHand({ ...book, status: 'finished', rating: 4 }, { utils: Utils });
  assert.doesNotMatch(filled, /id="addMoreFields" hidden/);
  assert.equal(checked(filled), 'finished');
  assert.match(filled, /id="ratingInput"[^>]*value="4"/);
});

const read = (values, options) => readAddForm({ status: 'wishlist', ...values }, options);

test('by hand needs a title and an author', () => {
  const { problems } = read({ title: ' ', author: '' }, { byHand: true });
  assert.deepEqual(problems.map(([id]) => id), ['manualTitleInput', 'manualAuthorInput']);
});

test('a page past the end, or a page count that is not one, is pointed at', () => {
  const ids = (values, options) => read(values, options).problems.map(([id]) => id);
  assert.deepEqual(ids({ status: 'reading', currentPage: '400' }, { pageCount: 393 }), ['currentPageInput']);
  assert.deepEqual(ids({ status: 'reading', currentPage: '-1' }, {}), ['currentPageInput']);
  assert.deepEqual(ids({ status: 'finished', currentPage: '400' }, { pageCount: 393 }), [], 'a hidden page is not checked');
  assert.deepEqual(ids({ title: 'A', author: 'B', pageCount: '0' }, { byHand: true }), ['manualPageCountInput']);
  assert.deepEqual(ids({ title: 'A', author: 'B', pageCount: '100', status: 'reading', currentPage: '150' }, { byHand: true }), ['currentPageInput']);
  assert.deepEqual(ids({ title: 'A', author: 'B', coverUrl: 'javascript:alert(1)' }, { byHand: true }), ['manualCoverInput']);
});

test('only what belongs to the shelf is kept', () => {
  const values = { currentPage: '42', rating: '5', tags: 'Classics, , Classics, Greek' };
  assert.deepEqual(read({ ...values, status: 'reading' }, { pageCount: 393 }).fields, { status: 'reading', currentPage: 42, rating: null, tags: ['Classics', 'Greek'] });
  assert.deepEqual(read({ ...values, status: 'finished' }, { pageCount: 393 }).fields, { status: 'finished', currentPage: 0, rating: 5, tags: ['Classics', 'Greek'] });
  assert.equal(read({ ...values, status: 'nonsense' }, {}).fields.status, 'wishlist');
});

test('by hand returns the whole book', () => {
  const { fields, problems } = read({ title: ' Letters ', author: 'Rosa', pageCount: '212', coverUrl: 'https://a.test/c.jpg', publishYear: '1998', publisher: '', language: '', genres: 'Memoir, Letters', description: ' x ' }, { byHand: true });
  assert.deepEqual(problems, []);
  assert.deepEqual(fields, { status: 'wishlist', currentPage: 0, rating: null, tags: [], title: 'Letters', author: 'Rosa', pageCount: 212, coverUrl: 'https://a.test/c.jpg', publishYear: 1998, publisher: null, language: 'English', genres: ['Memoir', 'Letters'], description: 'x' });
});

test('updating the page: a slider when the length is known, and Finished it', () => {
  const html = renderUpdatePage({ ...book, status: 'reading', currentPage: 120 }, { utils: Utils });
  assert.match(html, /id="progressPageInput"[^>]*value="120"/);
  assert.match(html, /type="range"[^>]*max="393"/);
  assert.match(html, /Save page 120/);
  assert.match(html, /Finished it/);
  assert.doesNotMatch(renderUpdatePage({ ...book, pageCount: 0, currentPage: 5 }, { utils: Utils }), /type="range"/);
});
