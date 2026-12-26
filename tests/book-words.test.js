import { test } from 'node:test';
import assert from 'node:assert/strict';
import { genreNames, languageName } from '../frontend/js/shared/bookWords.js';
import { NormalizeBook } from '../frontend/js/api/normalizeBook.js';
import { MergeBooks } from '../frontend/js/api/mergeBooks.js';
import { createBook } from '../frontend/js/data.js';
import { bookFacts } from '../frontend/js/features/bookDetails/bookDetailsView.js';
import { editValues, readEditForm } from '../frontend/js/features/addBook/addBookView.js';
import { buildYearlyRecap } from '../frontend/js/features/statistics/statisticsCalculations.js';

// What Open Library answers for Piranesi, a book written in English.
const doc = {
  key: '/works/OL20893680W', title: 'Piranesi', author_name: ['Susanna Clarke'], language: ['spa', 'eng', 'ita'],
  subject: ['form:novel', 'genre:fantasy', 'English literature', 'nyt:combined-print-and-e-book-fiction=2020-10-04', 'Labyrinths', 'Fiction', 'Dwellings'],
};
const facts = book => Object.fromEntries(bookFacts(book, { formatDate: String }));

test('catalogue codes are not genres, and a genre code gives its genre', () => {
  assert.deepEqual(genreNames(doc.subject), ['Fantasy', 'English literature', 'Labyrinths', 'Fiction', 'Dwellings']);
  assert.deepEqual(genreNames(['genre:science_fiction', 'Science fiction', 'Fiction: general', '', null]), ['Science fiction', 'Fiction: general']);
  assert.deepEqual(genreNames(undefined), []);
});

test('a language code reads as its name, and words stay as they are', () => {
  assert.deepEqual(['en', 'spa', 'ger', 'chi', 'English', 'Old Norse'].map(languageName), ['English', 'Spanish', 'German', 'Chinese', 'English', 'Old Norse']);
  assert.deepEqual(['und', 'mul', '', null].map(languageName), [null, null, null, null]);
});

test('a list of translations does not say which language your copy is in', () => {
  const found = NormalizeBook.fromOpenLibrary(doc);
  assert.equal(found.language, null);
  assert.deepEqual(found.genres, ['Fantasy', 'English literature', 'Labyrinths', 'Fiction', 'Dwellings']);
  assert.equal(NormalizeBook.fromOpenLibrary({ ...doc, language: ['spa'] }).language, 'Spanish');
  assert.equal(createBook(found).language, null, 'not known, so not guessed');
  assert.equal(createBook({ title: 'By hand' }).language, 'English');
  assert.equal(facts(createBook(found)).Language, undefined);
});

test('Google knows the language of the copy it found', () => {
  const google = NormalizeBook.fromGoogleBooks({ id: 'g', volumeInfo: { title: 'Piranesi', authors: ['Susanna Clarke'], language: 'en' } });
  assert.equal(google.language, 'English');
  const [merged] = MergeBooks.merge([NormalizeBook.fromOpenLibrary(doc)], [google]);
  assert.equal(merged.language, 'English');
});

test('a book saved with codes shows words, and editing something else leaves it alone', () => {
  const saved = { id: 'a', title: 'Piranesi', author: 'Susanna Clarke', status: 'finished', dateFinished: '2026-05-01T12:00:00Z', language: 'en', genres: doc.subject, tags: [] };
  assert.equal(facts(saved).Genre, 'Fantasy, English literature, Labyrinths');
  assert.equal(facts(saved).Language, 'English');
  const values = editValues(saved);
  assert.equal(values.language, 'English');
  assert.doesNotMatch(values.genres, /form:|nyt:/);
  assert.deepEqual(readEditForm({ ...values, title: 'Piranesi!' }, saved).patch, { title: 'Piranesi!' });
  const recap = buildYearlyRecap([{ ...saved, genres: ['form:novel'] }], 2026, { monthLabels: [] });
  assert.equal(recap.topBucket, null);
});
