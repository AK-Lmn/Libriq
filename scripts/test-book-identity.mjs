import assert from 'node:assert/strict';
import * as BookIdentity from '../frontend/js/api/bookIdentity.js';
import { NormalizeBook } from '../frontend/js/api/normalizeBook.js';
import { MergeBooks } from '../frontend/js/api/mergeBooks.js';

const basics = {
  isbn: BookIdentity.normalizeIsbn('978-0-00-000000-0'),
  title: BookIdentity.normalizeTitle('The Hobbit: An Unexpected Journey!'),
  author: BookIdentity.normalizeAuthor('By J.R.R. Tolkien'),
};
assert.equal(basics.isbn, '9780000000000');
assert.equal(basics.title, 'the hobbit an unexpected journey');
assert.equal(basics.author, 'j r r tolkien');

const ol = NormalizeBook.fromOpenLibrary({
  key: '/books/OL123M', title: 'The Hobbit', author_name: ['J.R.R. Tolkien'],
  isbn: ['9780000000000', '0000000000'], subject: ['Fantasy'], language: ['eng'],
});
const gb = NormalizeBook.fromGoogleBooks({
  id: 'gb-123',
  volumeInfo: {
    title: 'The Hobbit', authors: ['J.R.R. Tolkien'],
    industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780000000000' }],
    categories: ['Fantasy'],
  },
});
assert.ok(BookIdentity.isSameBook(ol, gb));
const merged = MergeBooks.merge([ol], [gb]);
assert.equal(merged.length, 1);
assert.ok(merged[0].sourceBadges.includes('Open Library'));
assert.ok(merged[0].sourceBadges.includes('Google Books'));
assert.ok(BookIdentity.isSameBook({ title: 'The Hobbit', author: 'J.R.R. Tolkien', isbn: '9780000000000' }, gb));
assert.doesNotThrow(() => BookIdentity.getSourceLabels({ title: 'Legacy Book' }));

// Open Library lists a boxed set's ISBN under every book in the set. Owning the first
// book hid the second from the search results.
const work = (key, title, isbn) => NormalizeBook.fromOpenLibrary({ key, title, author_name: ['J. K. Rowling'], isbn });
const stone = work('/works/OL82563W', "Harry Potter and the Philosopher's Stone", ['9780747532699', '3551553009']);
const chamber = work('/works/OL82537W', 'Harry Potter and the Chamber of Secrets', ['9780747538493', '3551553009']);
assert.equal(BookIdentity.isSameBook(stone, chamber), false, 'two works that share a boxed set ISBN');
assert.ok(BookIdentity.isSameBook(stone, work('/works/OL82563W', 'Harry Potter y la piedra filosofal', ['9788478884452'])), 'one work, two titles');
assert.ok(BookIdentity.isSameBook(chamber, work('/works/OL999W', 'Harry Potter and the Chamber of Secrets', [])), 'a work listed twice');

console.log('book identity test passed');
