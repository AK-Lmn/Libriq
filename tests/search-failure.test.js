import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { OpenLibraryAPI } from '../frontend/js/api/openLibrary.js';
import { GutendexAPI } from '../frontend/js/api/gutendex.js';
import { InternetArchiveAPI } from '../frontend/js/api/internetArchive.js';
import { GoogleBooksAPI } from '../frontend/js/api/googleBooks.js';

globalThis.window ??= globalThis; // Google Books looks for its key there
const realFetch = globalThis.fetch;
const warn = console.warn;
afterEach(() => { globalThis.fetch = realFetch; console.warn = warn; });

for (const [name, source] of Object.entries({ OpenLibraryAPI, GoogleBooksAPI })) {
  test(`${name}: a search that never reached the server counts as failed, not as empty`, async () => {
    console.warn = () => {};
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    assert.deepEqual(await source.search('kuang'), []);
    assert.equal(source.hadNetworkFailure(), true);
    globalThis.fetch = async () => new Response('{"docs":[],"items":[]}', { headers: { 'content-type': 'application/json' } });
    assert.deepEqual(await source.search('kuang'), []);
    assert.equal(source.hadNetworkFailure(), false, 'an empty answer is not a failure');
  });
}

const others = {
  GutendexAPI: [GutendexAPI, () => GutendexAPI.searchCuratedClassics({ query: 'emma' }), '{"results":[]}'],
  InternetArchiveAPI: [InternetArchiveAPI, () => InternetArchiveAPI.enrichBookLinks({ title: 'Emma', internetArchiveId: 'emma00aust' }), '{"metadata":{}}'],
};
for (const [name, [source, ask, answer]] of Object.entries(others)) {
  test(`${name}: knows when it could not be reached, and when it can again`, async t => {
    t.mock.getter(globalThis, 'navigator', () => ({ onLine: true }));
    console.warn = () => {};
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await ask();
    assert.equal(source.hadNetworkFailure(), true);
    globalThis.fetch = async () => new Response(answer, { headers: { 'content-type': 'application/json' } });
    await ask();
    assert.equal(source.hadNetworkFailure(), false);
  });
}
