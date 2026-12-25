import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SHOWCASE, authCopy, bringForward, renderBoot, renderSession, renderStageBooks } from '../frontend/js/features/session/sessionView.js';
import { PENDING_KEYS, dropPendingBook, peekPendingBook, savePendingBook } from '../frontend/js/services/pendingIntents.js';
import { Utils } from '../frontend/js/utils.js';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const squash = html => html.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
const [circe, dune, hailMary] = SHOWCASE;

test('the heading says what the form does, and names the book you picked', () => {
  assert.deepEqual(authCopy('signup').title, 'A shelf for every book you read');
  assert.equal(authCopy('signin').title, 'Welcome back');
  assert.equal(authCopy('reset', dune).title, 'Reset your password');
  assert.equal(authCopy('signup', dune).title, 'Keep Dune on your shelf');
  assert.match(authCopy('signup', dune).copy, /^Make an account/);
  assert.match(authCopy('signin', dune).copy, /^Sign in/);
  assert.equal(authCopy('signup', { title: 'A very long title '.repeat(5) }).title, 'Keep this book on your shelf');
});

test('a showcase book you pick comes forward; one you searched for takes the front place', () => {
  assert.deepEqual(bringForward(SHOWCASE, 0, dune), { ring: SHOWCASE, front: 1 });
  assert.equal(bringForward(SHOWCASE, 0, { title: 'DUNE', author: 'frank herbert', id: 'ol-1' }).front, 1);
  const emma = { title: 'Emma', author: 'Jane Austen' };
  const next = bringForward(SHOWCASE, 2, emma);
  assert.deepEqual(next, { ring: [circe, dune, emma], front: 2 });
  assert.equal(SHOWCASE[2], hailMary, 'the showcase itself is not changed');
});

test('each book on the shelf is a button that says whether it is picked', () => {
  const html = renderStageBooks(SHOWCASE, 1, true, Utils);
  assert.equal((html.match(/<button class="home-book"/g) || []).length, 3);
  assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1);
  assert.match(html, /aria-label="Dune by Frank Herbert" aria-pressed="true"/);
  assert.match(renderStageBooks([{ title: '<b>x</b>', author: '"y"' }], 0, false, Utils), /aria-label="&lt;b&gt;x&lt;\/b&gt; by &quot;y&quot;" aria-pressed="false"/);
});

test('in-app browsers get email and a way out, never a Google button that fails', () => {
  const base = { form: true, ring: SHOWCASE, front: 0, picked: false, utils: Utils };
  const embedded = renderSession({ ...base, inAppBrowser: true });
  assert.doesNotMatch(embedded, /googleSignInBtn/);
  assert.match(embedded, /Open in Safari \/ Chrome/);
  const normal = renderSession(base);
  assert.match(normal, /id="googleSignInBtn"/);
  assert.doesNotMatch(normal, /Safari|without an account|guest/i);
});

test('the boot screen in index.html is the one the app draws', () => {
  const page = read('frontend/index.html');
  const shipped = page.slice(page.indexOf('<div class="session-page session-page--boot">'), page.indexOf('<!-- Static copy for readers'));
  assert.equal(squash(shipped), squash(renderBoot(Utils)));
});

test('a pick can be read back, and put back', () => {
  const map = new Map();
  const storage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
  savePendingBook(dune, { storage, now: 0 });
  assert.deepEqual(peekPendingBook({ storage, now: 1 }), dune);
  assert.ok(map.has(PENDING_KEYS.BOOK), 'reading keeps it');
  dropPendingBook({ storage });
  assert.equal(peekPendingBook({ storage, now: 1 }), null);
});
