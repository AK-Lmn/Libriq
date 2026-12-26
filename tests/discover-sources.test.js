import test from 'node:test';
import assert from 'node:assert/strict';
import { BookAPI } from '../frontend/js/api/index.js';

let asked = [];
let answer = () => ({});
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
globalThis.fetch = async url => {
  asked.push(new URL(String(url)));
  const body = answer(new URL(String(url)));
  if (body instanceof Error) throw body;
  return { ok: true, status: 200, json: async () => body };
};
const start = next => { asked = []; answer = next; };
const free = (id, title, extra = {}) => ({ id, title, authors: [{ name: 'A' }], languages: ['en'], copyright: false, bookshelves: [], subjects: [], formats: {}, ...extra });
const titles = books => books.map(book => book.title);

test('a genre is asked for by its own name, punctuation and all', async () => {
  const asks = { 'Business & Economics': 'business_&_economics', 'Comics & Graphic Novels': 'comics', 'Graphic novels': 'comics', 'Self-help': 'self-help', "Children's stories": "children's_stories", ' Science  Fiction ': 'science_fiction', 'a/b?c#d': 'a_b_c_d' };
  for (const [name, path] of Object.entries(asks)) {
    start(() => ({ works: [] }));
    await BookAPI.searchBySubject(name, { limit: 12 });
    assert.equal(decodeURIComponent(asked[0].pathname), `/subjects/${path}.json`, name);
    assert.equal(asked[0].search, '?limit=12', name);
  }
});

const docs = [{ key: '/works/OL1W', title: 'Emma', author_name: ['Jane Austen'], cover_i: 5 }, { key: '/works/OL2W', title: 'Братья Карамазовы', author_name: ['F. D.'] }, { key: '/works/OL3W', title: 'Dracula', author_name: ['Bram Stoker'] }];

test('a shelf can ask for enough books to share with the others', async () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ key: `/works/OL${i}W`, title: `Book ${i}`, author_name: ['A'] }));
  start(url => { const list = many.slice(0, Number(url.searchParams.get('limit'))); return { works: list, docs: list }; });
  assert.equal((await BookAPI.searchBySubject('fantasy', { limit: 48 })).length, 48);
  assert.equal((await BookAPI.searchCuratedClassics({ limit: 48 })).length, 48);
});

test('free classics come from Open Library, without waiting for Gutendex', async () => {
  start(() => ({ docs }));
  const found = await BookAPI.searchCuratedClassics({ limit: 12 });
  assert.deepEqual(titles(found), ['Emma', 'Dracula']);
  assert.equal(found[0].author, 'Jane Austen');
  assert.deepEqual(asked.map(url => url.hostname), ['openlibrary.org']);
  assert.match(asked[0].searchParams.get('q'), /id_project_gutenberg/, 'only books that are free there');
  assert.doesNotMatch(asked[0].searchParams.get('fields'), /isbn|publisher|language/, 'half a megabyte for books with thousands of editions');
});

test('a free classic keeps its genres and says where to read it', async () => {
  start(() => ({ docs: [{ key: '/works/OL4W', title: 'Wuthering Heights [a novel]', author_name: ['Emily Brontë'], subject: ['Fiction, romance, historical'] }] }));
  const [book] = await BookAPI.searchCuratedClassics({ limit: 12 });
  assert.match(asked[0].searchParams.get('fields'), /subject/);
  assert.deepEqual(book.genres, ['Fiction, romance, historical']);
  const link = new URL(book.readableSourceLinks[0]);
  assert.equal(link.origin + link.pathname, 'https://www.gutenberg.org/ebooks/search/');
  assert.equal(link.searchParams.get('query'), 'Wuthering Heights Emily Bronte l.en');
});

test('when Open Library has none, Gutendex fills the shelf from its plain popular list', async () => {
  const results = [free(1, 'Owned', { copyright: true }), free(2, 'A Dictionary', { subjects: ['English language -- Dictionaries'] }), free(3, 'Emma'), free(4, 'Dracula'), free(5, 'Hamlet')];
  start(url => (url.hostname === 'gutendex.com' ? { results } : { docs: [] }));
  assert.deepEqual(titles(await BookAPI.searchCuratedClassics({ limit: 2 })), ['Emma', 'Dracula'], 'the limit counts the books that are left');
  const request = asked.at(-1);
  assert.equal(request.pathname, '/books/');
  assert.deepEqual([...request.searchParams.keys()].sort(), ['languages', 'sort']);
});

test('with both down, or offline, there is just no shelf', async () => {
  start(() => new TypeError('Failed to fetch'));
  assert.deepEqual(await BookAPI.searchCuratedClassics({ limit: 12 }), []);
  navigator.onLine = false;
  start(() => ({}));
  assert.deepEqual(await BookAPI.searchCuratedClassics({ limit: 12 }), []);
  assert.equal(asked.length, 0);
  navigator.onLine = true;
});
