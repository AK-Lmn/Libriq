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

test('free classics come from the plain popular list, which is the one that answers', async () => {
  start(() => ({ results: [free(1, 'Emma'), free(2, 'Still owned', { copyright: true }), free(3, 'A Dictionary', { subjects: ['English language -- Dictionaries'] }), free(4, 'Dracula')] }));
  assert.deepEqual(titles(await BookAPI.searchCuratedClassics({ limit: 12 })), ['Emma', 'Dracula']);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].pathname, '/books/', 'without the last slash it hangs');
  assert.deepEqual([...asked[0].searchParams.keys()].sort(), ['languages', 'sort']);
});

test('the limit counts the books that are left', async () => {
  start(() => ({ results: [free(1, 'Owned', { copyright: true }), free(2, 'Emma'), free(3, 'Dracula'), free(4, 'Hamlet')] }));
  assert.deepEqual(titles(await BookAPI.searchCuratedClassics({ limit: 2 })), ['Emma', 'Dracula']);
});

test('when that site is down Open Library fills the shelf', async () => {
  const docs = [{ key: '/works/OL1W', title: 'Emma', author_name: ['Jane Austen'], cover_i: 5 }, { key: '/works/OL2W', title: 'Братья Карамазовы', author_name: ['F. D.'] }, { key: '/works/OL3W', title: 'Dracula', author_name: ['Bram Stoker'] }];
  for (const broken of [new TypeError('Failed to fetch'), { results: [] }]) {
    start(url => (url.hostname === 'gutendex.com' ? broken : { docs }));
    const found = await BookAPI.searchCuratedClassics({ limit: 12 });
    assert.deepEqual(titles(found), ['Emma', 'Dracula']);
    assert.equal(found[0].author, 'Jane Austen');
    assert.equal(asked.filter(url => url.hostname === 'gutendex.com').length, 1, 'no second wait for a site that is down');
    assert.match(asked.at(-1).searchParams.get('q'), /id_project_gutenberg/, 'still only books that are free there');
  }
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
