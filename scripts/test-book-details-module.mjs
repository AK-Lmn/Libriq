import assert from 'node:assert/strict';
import { createBookDetailsPage } from '../frontend/js/features/bookDetails/bookDetailsPage.js';

function element(id = '') {
  return {
    id,
    hidden: false,
    value: '',
    textContent: '',
    innerHTML: '',
    className: '',
    title: '',
    dataset: {},
    style: {},
    children: [],
    listeners: {},
    get childElementCount() { return this.children.length; },
    appendChild(child) { this.children.push(child); return child; },
    replaceChildren(...children) { this.children = children; },
    addEventListener(type, handler) { this.listeners[type] = handler; },
    hasAttribute(name) { return name === 'hidden' ? this.hidden : false; },
    focus() { this.focused = true; },
  };
}

const elements = new Map();
const modal = element('bookDetailsModal');
const body = element('bookDetailsBody');
const footer = element('bookDetailsFooter');
const closeButton = element('closeBookDetails');
modal.hidden = true;
modal.classList = { toggle() {} };
modal.querySelector = selector => {
  if (selector === '#bookDetailsFooter') return footer;
  if (selector === '.book-details-modal') return modal;
  if (selector === '.modal-close') return closeButton;
  return null;
};
Object.defineProperty(body, 'innerHTML', {
  get() { return this.html || ''; },
  set(value) {
    this.html = String(value || '');
    for (const match of this.html.matchAll(/id="([^"]+)"/g)) {
      if (!elements.has(match[1])) elements.set(match[1], element(match[1]));
    }
  },
});
body.querySelector = selector => selector.startsWith('#') ? elements.get(selector.slice(1)) || null : null;
elements.set('bookDetailsModal', modal);
elements.set('bookDetailsBody', body);
elements.set('bookDetailsFooter', footer);
const documentRoot = {
  body: { style: {} },
  getElementById: id => elements.get(id) || null,
  createElement: () => element(),
};

let book = {
  id: 'book-1',
  title: 'Dune',
  author: 'Frank Herbert',
  status: 'reading',
  currentPage: 40,
  pageCount: 100,
  rating: 4,
  genres: ['Science Fiction'],
  tags: ['Classic'],
  archiveUrl: 'javascript:alert(1)',
  readableSourceLinks: ['https://archive.org/details/dune', 'https://openlibrary.org/books/fixture', 'javascript:alert(1)'],
  notes: '',
  quotes: [{ id: 'kindle-note', text: '', note: 'Kindle note', page: 44, source: 'kindle' }],
};
const calls = { progress: 0, metadata: 0, favorite: 0, rating: 0, activity: [], renders: 0, badges: 0 };
const toasts = [];
const storage = {
  getBookById: id => id === book.id ? book : null,
  updateBook(id, updates) {
    if (id !== book.id) return null;
    book = { ...book, ...structuredClone(updates) };
    return book;
  },
  removeBook() {},
};
const utils = {
  sanitize: value => String(value ?? ''),
  readingProgress: () => 40,
  formatDate: value => String(value || ''),
  buildCover: () => '',
  statusBadgeClass: () => 'badge-reading',
  statusLabel: () => 'Reading',
  show: target => { target.hidden = false; },
  hide: target => { target.hidden = true; },
  toast: (message, type) => toasts.push({ message, type }),
};
let id = 0;
const feature = createBookDetailsPage({
  storage,
  utils,
  constants: { STATUS: { READING: 'reading', FINISHED: 'finished' } },
  bookApi: { getSourceLabels: () => [], normalizeSource: value => value },
  documentRoot,
  createId: () => `quote-${++id}`,
  confirmAction: () => true,
  actions: {
    logActivity: (...args) => calls.activity.push(args),
    parseShelfInput: value => String(value).split(',').map(item => item.trim()).filter(Boolean),
    showProgressModal: () => { calls.progress += 1; },
    setStatus: () => {},
    setRating: (bookId, rating) => { calls.rating += 1; assert.equal(bookId, book.id); assert.equal(rating, 5); },
    refreshMetadata: async () => { calls.metadata += 1; return { status: 'updated' }; },
    toggleFavorite: () => { calls.favorite += 1; book = { ...book, isFavorite: true }; return book; },
    updateBadges: () => { calls.badges += 1; },
    renderCurrentPage: () => { calls.renders += 1; },
  },
});

assert.equal(feature.render('book-1'), undefined);
assert.equal(modal.hidden, false);
assert.match(body.html, /Dune/);
assert.match(body.html, /Page 40 of 100/);
assert.match(body.html, /60 pages left/);
assert.match(body.html, /Your rating</);
assert.match(elements.get('bookQuotesList').innerHTML, /Kindle note/);
assert.match(elements.get('bookQuotesList').innerHTML, /p\. 44/);
assert.doesNotMatch(body.html, /onclick\s*=/i);
assert.doesNotMatch(body.html, /href="javascript:/i);
assert.match(body.html, /href="https:\/\/archive.org\/details\/dune"/);
assert.match(body.html, /href="https:\/\/openlibrary.org\/books\/fixture"/);
assert.match(body.html, /role="progressbar"[^>]*aria-valuenow="40"/);
assert.match(body.html, /for="bookQuoteTextInput"/);
assert.match(body.html, /for="bookQuotePageInput"/);
assert.match(body.html, /for="bookQuoteNoteInput"/);

const saveNote = elements.get('saveBookNoteBtn');
elements.get('bookNotesTextarea').value = 'Updated thoughts';
elements.get('bookNotesTextarea').listeners.input();
assert.equal(saveNote.hidden, false, 'Save appears once the note changes');
saveNote.listeners.click();
assert.equal(book.notes, 'Updated thoughts');
assert.equal(saveNote.hidden, true);

elements.get('addBookQuoteBtn').listeners.click();
assert.equal(elements.get('bookQuoteForm').hidden, false);

elements.get('bookQuoteTextInput').value = 'New quote';
elements.get('bookQuotePageInput').value = '12';
elements.get('bookQuoteNoteInput').value = 'Context';
elements.get('saveBookQuoteBtn').listeners.click();
assert.equal(book.quotes[0].text, 'New quote');
const createdId = book.quotes[0].id;
const quoteCount = book.quotes.length;
assert.equal(elements.get('bookQuoteForm').hidden, true, 'the form closes once the quote is kept');
elements.get('bookQuoteTextInput').value = 'Invalid page quote';
elements.get('bookQuotePageInput').value = '1.5';
elements.get('saveBookQuoteBtn').listeners.click();
assert.equal(book.quotes.length, quoteCount);
assert.ok(toasts.some(toast => toast.message === 'Page number must be a positive number.'));

elements.get('bookQuotesList').listeners.click({ target: { closest: () => ({ dataset: { quoteAction: 'edit', quoteId: createdId } }) } });
elements.get('bookQuoteTextInput').value = 'Edited quote';
elements.get('saveBookQuoteBtn').listeners.click();
assert.equal(book.quotes.find(quote => quote.id === createdId).text, 'Edited quote');

await elements.get('bookQuotesList').listeners.click({ target: { closest: () => ({ dataset: { quoteAction: 'delete', quoteId: createdId } }) } });
assert.equal(book.quotes.some(quote => quote.id === createdId), false);

elements.get('bookDetailsRating').listeners.click({ target: { closest: () => ({ dataset: { rating: '5' } }) } });
assert.equal(calls.rating, 1);
for (const rating of ['0', '6', '2.5', 'not-a-rating']) {
  elements.get('bookDetailsRating').listeners.click({ target: { closest: () => ({ dataset: { rating } }) } });
}
assert.equal(calls.rating, 1);

elements.get('bookDetailsPrimaryBtn').listeners.click();
assert.equal(calls.progress, 1);
assert.equal(modal.hidden, true);

feature.render('book-1');
await elements.get('refreshBookBtn').listeners.click();
assert.equal(calls.metadata, 1);
assert.ok(calls.renders >= 1);

elements.get('bookDetailsFavorite').listeners.click();
assert.equal(calls.favorite, 1);
assert.ok(calls.badges >= 1);

// Leaving keeps a note you typed and didn't save, whichever way you leave.
elements.get('bookNotesTextarea').value = 'Typed, not saved';
closeButton.listeners.click();
assert.equal(modal.hidden, true);
assert.equal(book.notes, 'Typed, not saved');
feature.render('book-1');
elements.get('bookNotesTextarea').value = 'Then Escape';
modal.listeners['dialog:close']({ target: modal });
assert.equal(book.notes, 'Then Escape');

assert.ok(calls.activity.some(args => args[0] === 'note_saved'));
assert.ok(calls.activity.some(args => args[0] === 'quote_saved'));
assert.ok(calls.activity.some(args => args[0] === 'quote_updated'));
assert.ok(calls.activity.some(args => args[0] === 'quote_deleted'));
assert.ok(toasts.some(toast => toast.message === 'Quote saved'));

console.log('Book Details module tests passed.');
