import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compareTimes } from '../frontend/js/services/compareTimes.js';
import { followCleared, keepCleared, mergeBooks } from '../frontend/js/services/syncMerge.js';

// Simple stand-ins for the sync helpers: content equality by JSON, field merge
// as a spread, local conversion as a copy.
const helpers = {
  fingerprint: book => JSON.stringify({ title: book.title, updatedAt: book.updatedAt, isFavorite: Boolean(book.isFavorite), deletedAt: book.deletedAt ?? null }),
  normalize: book => book,
  mergeOne: (local, remote) => ({ ...local, ...remote }),
  toLocal: remote => ({ ...remote, local: true }),
};
const T1 = '2026-11-18T10:00:00.000Z';
const T2 = '2026-11-18T11:00:00.000Z';
const run = (localBooks, remoteBooks) => mergeBooks({ localBooks, remoteBooks, ...helpers });

test('compareTimes orders ISO timestamps and treats invalid as equal', () => {
  assert.equal(compareTimes(T2, T1), 1);
  assert.equal(compareTimes(T1, T2), -1);
  assert.equal(compareTimes(T1, T1), 0);
  assert.equal(compareTimes('not a date', T1), 0);
});

test('a remote book this device lacks is added', () => {
  const r = run([], [{ id: 'a', title: 'A', updatedAt: T1 }]);
  assert.equal(r.changed, true);
  assert.deepEqual(r.books.map(b => [b.id, b.local]), [['a', true]]);
  assert.equal(r.conflicts, 0);
});

test('a newer remote copy is merged in; an older one queues our upload', () => {
  const local = [{ id: 'a', title: 'Old', updatedAt: T1 }];
  const newer = run(local, [{ id: 'a', title: 'New', updatedAt: T2 }]);
  assert.equal(newer.changed, true);
  assert.equal(newer.books[0].title, 'New');
  assert.equal(newer.uploadNeeded, false);

  const older = run([{ id: 'a', title: 'Mine', updatedAt: T2 }], [{ id: 'a', title: 'Theirs', updatedAt: T1 }]);
  assert.equal(older.changed, false);
  assert.equal(older.books[0].title, 'Mine', 'local newer is kept');
  assert.equal(older.uploadNeeded, true, 'and pushed back up');
});

test('a tombstone removes the book only when it is at least as new as the local edit', () => {
  const removed = run([{ id: 'a', title: 'A', updatedAt: T1 }], [{ id: 'a', deletedAt: T2, updatedAt: T2 }]);
  assert.equal(removed.changed, true);
  assert.deepEqual(removed.books, []);

  const kept = run([{ id: 'a', title: 'A', updatedAt: T2 }], [{ id: 'a', deletedAt: T1, updatedAt: T1 }]);
  assert.equal(kept.books.length, 1, 'an edit after the delete wins');
});

test('timestamp ties: an identical copy is an echo, a favourite flip is applied, anything else is a conflict', () => {
  const echo = run([{ id: 'a', title: 'A', updatedAt: T1 }], [{ id: 'a', title: 'A', updatedAt: T1 }]);
  assert.deepEqual([echo.changed, echo.conflicts], [false, 0], 'own upload coming back is not a conflict');

  const favourite = run([{ id: 'a', title: 'A', updatedAt: T1, isFavorite: false }], [{ id: 'a', title: 'A', updatedAt: T1, isFavorite: true }]);
  assert.equal(favourite.changed, true);
  assert.equal(favourite.books[0].isFavorite, true);

  const conflict = run([{ id: 'a', title: 'Mine', updatedAt: T1 }], [{ id: 'a', title: 'Theirs', updatedAt: T1 }]);
  assert.deepEqual([conflict.changed, conflict.conflicts], [false, 1]);
  assert.equal(conflict.books[0].title, 'Mine', 'the local copy is kept on a real conflict');
});

test('remote entries without an id are ignored, and inputs are not mutated', () => {
  const local = [{ id: 'a', title: 'A', updatedAt: T1 }];
  const snapshot = JSON.stringify(local);
  run(local, [{ title: 'no id' }, null, { id: 'a', title: 'B', updatedAt: T2 }]);
  assert.equal(JSON.stringify(local), snapshot);
});

test('sync.js delegates its merge decisions to mergeBooks', async () => {
  const sync = await readFile(new URL('../frontend/js/sync.js', import.meta.url), 'utf8');
  const apply = sync.slice(sync.indexOf('function applyRemoteBooks'), sync.indexOf('function applyInitialRemoteBooks'));
  assert.ok(apply.includes('mergeBooks({'), 'applyRemoteBooks uses mergeBooks');
  assert.ok(!apply.includes('remoteBooks.forEach'), 'the inline merge loop is gone');
});

test('a tombstone is superseded when the same book exists locally with a newer edit', async () => {
  const { supersededTombstoneIds } = await import('../frontend/js/services/syncMerge.js');
  const books = [
    { id: 'restored', updatedAt: '2026-11-19T10:05:00.000Z' },
    { id: 'old-copy', updatedAt: '2026-11-19T09:00:00.000Z' },
  ];
  const tombstones = [
    { id: 'restored', deletedAt: '2026-11-19T10:00:00.000Z' },
    { id: 'old-copy', deletedAt: '2026-11-19T10:00:00.000Z' },
    { id: 'gone', deletedAt: '2026-11-19T10:00:00.000Z' },
  ];
  assert.deepEqual(supersededTombstoneIds(books, tombstones), ['restored']);
  assert.deepEqual(supersededTombstoneIds([], tombstones), []);
});

test('uploads drop superseded tombstones instead of deleting a restored book', async () => {
  const sync = await readFile(new URL('../frontend/js/sync.js', import.meta.url), 'utf8');
  const upload = sync.slice(sync.indexOf('async function uploadLocalBooks'), sync.indexOf('async function uploadLocalBooks') + 4000);
  assert.ok(upload.includes('supersededTombstoneIds('), 'uploadLocalBooks checks for superseded tombstones');
});

test('a description emptied on purpose stays that way when the synced library replaces this one', () => {
  const local = [{ id: 'a', descriptionCleared: true }, { id: 'b' }, { id: 'c', descriptionCleared: true }];
  const remote = [{ id: 'a', description: null }, { id: 'b', description: null }, { id: 'c', description: 'Written on another device' }, { id: 'd', description: null }];
  assert.deepEqual(keepCleared(remote, local).map(b => [b.id, Boolean(b.descriptionCleared)]), [['a', true], ['b', false], ['c', false], ['d', false]]);
});

const NOTE = '2026-11-01T10:00:00.000Z';
const mine = { id: 'a', description: 'Text', coverUrl: 'c', genres: ['x'], rating: 4, dateFinished: T1, notes: 'Mine', notesUpdatedAt: NOTE, quotes: [{ id: 'q' }], updatedAt: T1 };
const emptied = { id: 'a', description: '', cover: null, coverUrl: null, genres: [], rating: null, dateFinished: null, notes: '', notesUpdatedAt: null, quotes: [], updatedAt: T2 };
const follow = (remote, options) => followCleared({ ...mine, ...{ updatedAt: remote.updatedAt } }, mine, remote, options);

test('a detail emptied on another device is emptied here', () => {
  const book = follow(emptied);
  assert.deepEqual([book.description, book.coverUrl, book.genres, book.rating, book.dateFinished, book.descriptionCleared], [null, null, [], null, null, true]);
});

test('nothing is emptied by a field that was never sent, a copy no newer than ours, or while we have unsent changes', () => {
  assert.deepEqual(follow({ id: 'a', updatedAt: T2 }), { ...mine, updatedAt: T2 }, 'an old kind of record');
  assert.equal(follow({ ...emptied, updatedAt: T1 }).description, 'Text');
  assert.equal(follow(emptied, { unsent: true }).description, 'Text');
});

test('a note goes only when it was emptied after ours was written, and quotes are never emptied this way', () => {
  assert.equal(follow(emptied).notes, 'Mine', 'the other device may never have seen the note');
  assert.equal(follow({ ...emptied, notesUpdatedAt: T2 }).notes, '');
  assert.equal(follow({ ...emptied, notesUpdatedAt: T2 }, { unsent: true }).notes, '');
  assert.equal(follow({ ...emptied, notesUpdatedAt: T2 }).quotes.length, 1);
});

test('a description that is gone from the synced library is not looked up again here', () => {
  assert.equal(keepCleared([{ id: 'a', description: null }], [{ id: 'a', description: 'Text' }])[0].descriptionCleared, true);
});
