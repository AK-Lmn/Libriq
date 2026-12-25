import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { OpenLibraryAPI } from '../frontend/js/api/openLibrary.js';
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
