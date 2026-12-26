import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MERGED_WRITER, agreedCopy, mergeThree, sameCopy, withQuoteIds } from '../frontend/js/services/bookMerge.js';

const T1 = '2026-11-18T10:00:00.000Z';
const T2 = '2026-11-18T11:00:00.000Z';
const T3 = '2026-11-18T12:00:00.000Z';
const quote = (id, text = id, updatedAt = T1) => ({ id, text, page: null, note: '', createdAt: T1, updatedAt });
const BASE = {
  id: 'a', title: 'Book', author: 'Writer', status: 'reading', currentPage: 10, pages: 300, pageCount: 300, rating: null, notes: 'Mine', notesUpdatedAt: T1,
  description: 'About', tags: ['x'], shelves: ['one'], quotes: [quote('q1'), quote('q2')], updatedAt: T1, appVersion: `1${MERGED_WRITER}`,
};
const merge = (mine, theirs, base = BASE) => mergeThree({ ...BASE, ...mine }, { ...BASE, ...theirs }, base && agreedCopy(base));

test('an old copy with one edit keeps the newer edits made elsewhere', () => {
  const r = merge({ rating: 5, updatedAt: T3 }, { title: 'Better title', currentPage: 90, updatedAt: T2 });
  assert.deepEqual([r.book.rating, r.book.title, r.book.currentPage], [5, 'Better title', 90]);
  assert.deepEqual([r.changed, r.upload], [true, true]);
});

test('the same detail changed on both: the later edit wins, whichever side it is on', () => {
  assert.equal(merge({ title: 'Mine', updatedAt: T3 }, { title: 'Theirs', updatedAt: T2 }).book.title, 'Mine');
  assert.equal(merge({ title: 'Mine', updatedAt: T2 }, { title: 'Theirs', updatedAt: T3 }).book.title, 'Theirs');
});

test('status, page and finish date move together', () => {
  const r = merge({ currentPage: 40, updatedAt: T2 }, { status: 'finished', currentPage: 300, dateFinished: T3, updatedAt: T3 });
  assert.deepEqual([r.book.status, r.book.currentPage, r.book.dateFinished], ['finished', 300, T3]);
});

test('nothing new on one side means nothing to save or send', () => {
  const same = merge({}, {});
  assert.deepEqual([same.changed, same.upload], [false, false]);
  const theirs = merge({}, { title: 'New', updatedAt: T2 });
  assert.deepEqual([theirs.changed, theirs.upload, theirs.book.updatedAt], [true, false, T2]);
  const mine = merge({ title: 'New', updatedAt: T2 }, {});
  assert.deepEqual([mine.changed, mine.upload], [false, true]);
});

test('a combined copy is dated after both, so every device takes it', () => {
  const r = merge({ rating: 5, updatedAt: T2 }, { title: 'New', updatedAt: T3 });
  assert.ok(r.book.updatedAt > T3);
});

test('deleting the last quote elsewhere deletes it here', () => {
  assert.deepEqual(merge({}, { quotes: [], updatedAt: T2 }).book.quotes, []);
  assert.deepEqual(merge({}, { quotes: [quote('q2')], updatedAt: T2 }).book.quotes.map(q => q.id), ['q2']);
});

test('quotes added on both devices are all kept, and a deleted one stays deleted', () => {
  const r = merge({ quotes: [quote('mine'), quote('q1'), quote('q2')], updatedAt: T3 }, { quotes: [quote('theirs'), quote('q2')], updatedAt: T2 });
  assert.deepEqual(r.book.quotes.map(q => q.id).sort(), ['mine', 'q2', 'theirs']);
  const gone = merge({ quotes: [quote('q2')], updatedAt: T2 }, { title: 'New', updatedAt: T3 });
  assert.deepEqual(gone.book.quotes.map(q => q.id), ['q2'], 'deleted here, untouched there');
});

test('a quote reworded on one device survives being deleted on the other', () => {
  assert.equal(merge({ quotes: [quote('q1', 'Reworded', T2), quote('q2')], updatedAt: T2 }, { quotes: [quote('q2')], updatedAt: T3 }).book.quotes.find(q => q.id === 'q1')?.text, 'Reworded');
  assert.equal(merge({ quotes: [quote('q2')], updatedAt: T3 }, { quotes: [quote('q1', 'Reworded', T2), quote('q2')], updatedAt: T2 }).book.quotes.find(q => q.id === 'q1')?.text, 'Reworded');
});

test('a copy written by an older app version cannot delete quotes, notes or a review', () => {
  const r = mergeThree({ ...BASE, review: 'Good' }, { ...BASE, quotes: [], notes: '', notesUpdatedAt: null, review: null, updatedAt: T2, appVersion: '4.8.4' }, agreedCopy({ ...BASE, review: 'Good' }));
  assert.deepEqual([r.book.quotes.length, r.book.notes, r.book.review], [2, 'Mine', 'Good']);
  assert.equal(r.upload, true, 'and they are sent back');
});

test('tags and shelves changed on both devices are combined', () => {
  const r = merge({ tags: ['x', 'mine'], updatedAt: T3 }, { tags: ['theirs'], shelves: [], updatedAt: T2 });
  assert.deepEqual(r.book.tags.sort(), ['mine', 'theirs']);
  assert.deepEqual(r.book.shelves, []);
});

test('without an agreed copy there is nothing to compare with', () => {
  assert.equal(merge({}, {}, null), null);
  assert.equal(mergeThree(BASE, BASE, { v: 'other' }), null);
});

test('the agreed copy ignores key order, dates and which device wrote it', () => {
  const [q] = BASE.quotes;
  const shuffled = { ...BASE, updatedAt: T3, deviceId: 'z', quotes: [BASE.quotes[1], { updatedAt: T3, note: '', text: q.text, page: null, id: q.id }], sourceIds: { b: '2', a: '1' } };
  assert.ok(sameCopy(agreedCopy(shuffled), agreedCopy({ ...BASE, sourceIds: { a: '1', b: '2' } })));
  assert.ok(!sameCopy(agreedCopy({ ...BASE, rating: 1 }), agreedCopy(BASE)));
});

test('quotes without an id get the same one every time', () => {
  const [a] = withQuoteIds([{ text: 'Line', createdAt: T1 }]);
  assert.ok(a.id);
  assert.equal(withQuoteIds([{ text: 'Line', createdAt: T1 }])[0].id, a.id);
});
