import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// On a shared device, what one reader does while signed out must not slip into the next
// reader's account. It is added only when the reader says so, and only once.

const store = new Map();
globalThis.localStorage = {
  get length() { return store.size; },
  key: i => [...store.keys()][i] ?? null,
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); },
};
globalThis.window = globalThis;
globalThis.dispatchEvent = () => true;
globalThis.document ??= { dispatchEvent: () => true };

const { Storage } = await import('../frontend/js/storage.js');
const { offerSignedOutBooks } = await import('../frontend/js/services/signedOutBooks.js');

const titles = () => Storage.getBooks().map(book => book.title);
const isSameBook = (a, b) => a.title === b.title;
const mergeRecords = (mine, theirs) => ({ ...theirs, ...mine, notes: mine.notes || theirs.notes });
const offer = (uid, answer, extra = {}) => offerSignedOutBooks({ storage: Storage, uid, isSameBook, mergeRecords, ask: async () => answer, ...extra });

beforeEach(() => {
  Storage.clearActiveAccountScope();
  store.clear();
  Storage.addBook({ id: 'a1', title: 'Signed out book', author: 'X', status: 'reading', notes: 'mine' });
  Storage.saveProfile({ displayName: 'Alice', bio: 'private' });
  Storage.addActivityEvent({ id: 'e1', type: 'book_added', bookTitle: 'Signed out book', timestamp: '2026-12-01T00:00:00Z' });
});

test('signing in copies nothing from signed-out use by itself', () => {
  Storage.setActiveAccountUid('bob');
  assert.deepEqual(titles(), []);
  assert.deepEqual(Storage.getActivityLog(), []);
  assert.notEqual(Storage.getProfile().displayName, 'Alice');
});

test('a yes moves the books and activity in once, and the next account gets nothing', async () => {
  const queued = [];
  Storage.setActiveAccountUid('alice');
  const result = await offer('alice', true, { queueActivity: event => queued.push(event.id) });
  assert.deepEqual(result, { status: 'added', count: 1 });
  assert.deepEqual(titles(), ['Signed out book']);
  assert.deepEqual(Storage.getActivityLog().map(event => event.id), ['e1']);
  assert.deepEqual(queued, ['e1']);

  Storage.setActiveAccountUid('bob');
  assert.deepEqual(await offer('bob', true), { status: 'none' });
  assert.deepEqual(titles(), []);
  Storage.clearActiveAccountScope();
  assert.deepEqual(titles(), [], 'they are no longer kept for signed-out use');
});

test('books saved by very old versions do not come back after they were added', async () => {
  localStorage.setItem('libriq_books', JSON.stringify([{ id: 'a1', title: 'Signed out book' }]));
  Storage.setActiveAccountUid('alice');
  await offer('alice', true);
  Storage.clearActiveAccountScope();
  assert.deepEqual(titles(), []);
});

test('a no keeps them where they are and is not asked again until there is something new', async () => {
  let asked = 0;
  const ask = async () => { asked += 1; return false; };
  Storage.setActiveAccountUid('bob');
  assert.deepEqual(await offer('bob', false, { ask }), { status: 'declined' });
  assert.deepEqual(await offer('bob', false, { ask }), { status: 'none' });
  assert.equal(asked, 1);
  assert.deepEqual(titles(), []);

  Storage.clearActiveAccountScope();
  assert.deepEqual(titles(), ['Signed out book']);
  Storage.addBook({ id: 'a2', title: 'Another', author: 'Y' });
  Storage.setActiveAccountUid('bob');
  await offer('bob', false, { ask });
  assert.equal(asked, 2);
});

test('when the question could not be shown nothing is decided', async () => {
  Storage.setActiveAccountUid('alice');
  assert.deepEqual(await offer('alice', null), { status: 'later' });
  assert.deepEqual(await offer('alice', true), { status: 'added', count: 1 });
});

test('a yes that arrives after another account signed in changes nothing', async () => {
  Storage.setActiveAccountUid('alice');
  const result = await offer('alice', true, { ask: async () => { Storage.setActiveAccountUid('bob'); return true; } });
  assert.deepEqual(result, { status: 'later' });
  assert.deepEqual(titles(), []);
});

test('a book the account already has is combined, not doubled', async () => {
  Storage.setActiveAccountUid('alice');
  Storage.addBook({ id: 'cloud', title: 'Signed out book', author: 'X', status: 'reading' });
  await offer('alice', true);
  assert.equal(Storage.getBooks().length, 1);
  assert.equal(Storage.getBooks()[0].id, 'cloud');
  assert.equal(Storage.getBooks()[0].notes, 'mine');
});

test('if the device is full the signed-out books stay', async () => {
  Storage.setActiveAccountUid('alice');
  const full = { ...Storage, restoreBook: () => null };
  assert.deepEqual(await offer('alice', true, { storage: full }), { status: 'failed' });
  Storage.clearActiveAccountScope();
  assert.deepEqual(titles(), ['Signed out book']);
});
