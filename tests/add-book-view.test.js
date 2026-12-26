import test from 'node:test';
import assert from 'node:assert/strict';
import { addLabel, bookLine, editValues, readAddForm, readEditForm, renderByHand, renderChosen, renderEdit, renderResult, renderUpdatePage } from '../frontend/js/features/addBook/addBookView.js';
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

// Editing a book you already have.
const NOW = new Date(2026, 5, 15, 9, 30);
const day = (y, m, d) => new Date(y, m - 1, d, 20, 0).toISOString();
const mine = { id: 'a', title: 'Circe', author: 'Madeline Miller', status: 'reading', pageCount: 393, currentPage: 120, rating: null, tags: [], genres: ['Myth'], subjects: ['Greek'],
  publishYear: 2018, publisher: 'Bloomsbury', language: 'English', coverUrl: 'https://a.test/c.jpg', description: 'A <i>witch</i>.', dateStarted: day(2026, 5, 2), dateFinished: null };
const edit = (typed, book = mine) => readEditForm({ ...editValues(book), ...typed }, book, NOW);
const patch = (typed, book) => { const { problems, patch: made } = edit(typed, book); assert.deepEqual(problems, []); return made; };
const local = iso => { const at = new Date(iso); return [at.getFullYear(), at.getMonth() + 1, at.getDate()]; };

test('editing starts from the book as it is, and saving it untouched changes nothing', () => {
  const html = renderEdit(mine, { utils: Utils, now: NOW });
  assert.match(html, /id="manualTitleInput"[^>]*value="Circe"/);
  assert.match(html, /id="manualPageCountInput"[^>]*value="393"/);
  assert.match(html, /id="addMoreFields" hidden/, 'the rarely used fields wait');
  assert.match(html, /id="startedInput"[^>]*value="2026-05-02"[^>]*max="2026-06-15"/);
  assert.match(html, /id="finishedGroup" hidden/);
  assert.match(html, /id="addBookSubmit">Save changes</);
  assert.doesNotMatch(html, /show-add-tags/, 'tags have their own place on the page behind');
  assert.equal(checked(html), 'reading');
  assert.deepEqual(patch({}), {});
  assert.deepEqual(patch({}, { ...mine, status: 'finished', dateFinished: day(2026, 6, 1), currentPage: 393, rating: 4, publishYear: -700 }), {});
  assert.deepEqual(patch({}, { id: 'b', title: 'Old', author: 'Import', status: 'finished' }), {}, 'a book with little known about it');
  assert.doesNotMatch(renderEdit({ ...mine, title: '"><script>x' }, { utils: Utils, now: NOW }), /<script/);
});

test('only what you changed is saved', () => {
  assert.deepEqual(patch({ pageCount: '333' }), { pageCount: 333 });
  assert.deepEqual(patch({ title: ' Kirke ', genres: 'Myth, Novel' }), { title: 'Kirke', genres: ['Myth', 'Novel'] });
  assert.deepEqual(patch({ publisher: '', publishYear: '', language: '', coverUrl: '' }), { coverUrl: null, publishYear: null, publisher: null, language: null });
  assert.deepEqual(patch({ description: 'New' }), { description: 'New', shortDescription: 'New' });
  assert.deepEqual(patch({ currentPage: '200' }), { currentPage: 200 });
  assert.deepEqual(patch({ description: '' }), { description: null, shortDescription: null, descriptionCleared: true }, 'emptied on purpose, so it is not looked up again');
});

test('mistakes are pointed at', () => {
  const ids = (typed, book) => edit(typed, book).problems.map(([id]) => id);
  assert.deepEqual(ids({ title: '', author: '' }), ['manualTitleInput', 'manualAuthorInput']);
  assert.deepEqual(ids({ pageCount: '100' }), ['currentPageInput'], 'you are past the new last page');
  assert.deepEqual(ids({ dateStarted: '2026-06-16' }), ['startedInput'], 'not in the future');
  assert.deepEqual(ids({ status: 'finished', dateFinished: '2026-05-01' }), ['finishedInput'], 'not before you started');
  assert.deepEqual(ids({ dateFinished: '' }, { ...mine, status: 'finished', dateFinished: day(2026, 6, 1) }), ['finishedInput'], 'a finished book keeps its day');
  assert.deepEqual(ids({ status: 'wishlist', dateStarted: '2027-01-01' }), [], 'a hidden day is not checked');
});

test('moving a book to another shelf takes its page and days along', () => {
  const finished = { ...mine, status: 'finished', currentPage: 393, dateFinished: day(2026, 6, 1), rating: 5 };
  const done = patch({ status: 'finished', rating: '4' });
  assert.deepEqual(done, { status: 'finished', currentPage: 393, rating: 4, dateFinished: NOW.toISOString() });
  const typed = patch({ status: 'finished', dateFinished: '2026-05-20' });
  assert.deepEqual(local(typed.dateFinished), [2026, 5, 20]);
  assert.deepEqual(patch({ status: 'dnf' }), { status: 'dnf' }, 'set aside keeps your page and the day you started');
  assert.deepEqual(patch({ status: 'reading', currentPage: '50' }, finished), { status: 'reading', currentPage: 50, dateFinished: null }, 'your rating stays');
  assert.deepEqual(patch({ status: 'wishlist' }, finished), { status: 'wishlist', currentPage: 0, dateStarted: null, dateFinished: null });
  assert.equal(patch({ status: 'reading' }, { ...mine, status: 'wishlist', currentPage: 0, dateStarted: null }).dateStarted, NOW.toISOString());
  assert.equal(editValues(finished).currentPage, '0', 'a book marked finished by mistake does not start at its last page');
});

test('a new length moves the page of a finished book, and never leaves you past the end', () => {
  assert.deepEqual(patch({ pageCount: '400' }, { ...mine, status: 'finished', currentPage: 393, dateFinished: day(2026, 6, 1) }), { pageCount: 400, currentPage: 400 });
  assert.deepEqual(patch({ pageCount: '100' }, { ...mine, status: 'dnf' }), { pageCount: 100, currentPage: 100 });
});

test('a day you type stays that day, and today is never later than now', () => {
  assert.deepEqual(local(patch({ dateStarted: '2026-05-01' }).dateStarted), [2026, 5, 1]);
  assert.equal(patch({ dateStarted: '2026-06-15' }).dateStarted, NOW.toISOString());
});
