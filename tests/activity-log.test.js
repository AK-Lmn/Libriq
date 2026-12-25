import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createActivityLog, filterActivityEvents, groupActivityByDate, whatHappened } from '../frontend/js/features/activity/activityLog.js';

const root = new URL('../frontend/js/', import.meta.url);
const jsFiles = async () => Promise.all((await readdir(root, { recursive: true })).filter(name => name.endsWith('.js') && !name.includes('bundle')).map(name => readFile(new URL(name.replaceAll('\\', '/'), root), 'utf8')));

const events = [
  { type: 'note_saved', bookId: 'u', bookTitle: '<Unsafe>', timestamp: '2026-08-10T08:00:00Z' },
  { type: 'book_added', bookId: 'f', bookTitle: 'First', timestamp: '2026-08-09T08:00:00Z' },
  { type: 'progress_updated', bookId: 's', bookTitle: 'Second', timestamp: '2026-08-10T09:00:00Z', payload: { currentPage: 40, pageCount: 200 } },
];
const utils = { sanitize: value => String(value).replaceAll('<', '&lt;') };
function make(list = events) {
  const kept = new Map();
  return createActivityLog({ storage: { getActivityLog: () => list }, utils, session: { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) } });
}

test('events come newest first, and by kind', () => {
  assert.deepEqual(filterActivityEvents(events, 'all').map(event => event.bookTitle), ['Second', '<Unsafe>', 'First']);
  assert.deepEqual(filterActivityEvents(events, 'progress').map(event => event.bookTitle), ['Second']);
  assert.equal(filterActivityEvents([{ type: 'quote_saved' }], 'notes').length, 1);
  assert.equal(groupActivityByDate(events, new Date('2026-08-10T12:00:00Z'))[0].label, 'Today');
});

test('kind, book and order narrow the list and are remembered', () => {
  const log = make();
  assert.match(log.render(), /3 events/);
  assert.match(log.render(), /&lt;Unsafe>/);
  log.choose('filter', 'notes');
  assert.match(log.render(), /1 event</);
  log.choose('filter', 'all');
  log.choose('sort', 'oldest');
  assert.ok(log.render().lastIndexOf('First') < log.render().lastIndexOf('Page 40 of 200'));
  log.choose('book', 'f');
  assert.match(log.render(), /1 event</);
});

test('a long history starts short and can be shown whole', () => {
  const log = make(Array.from({ length: 20 }, (_, i) => ({ type: 'book_added', bookId: String(i), bookTitle: `B${i}`, timestamp: Date.UTC(2026, 7, 1, i) })));
  assert.equal(log.render().match(/<li>/g).length, 8);
  log.showAll();
  assert.equal(log.render().match(/<li>/g).length, 20);
});

test('events say what happened, and nothing yet says what will', () => {
  assert.equal(whatHappened({ type: 'rating_updated', payload: { rating: 4 } }), 'Rated 4 out of 5');
  assert.equal(whatHappened({ type: 'from_the_future' }), 'Activity');
  assert.match(make([]).render(), /are listed here/);
});

test('every kind of event the app writes has words and a filter', async () => {
  const types = new Set();
  for (const file of await jsFiles()) {
    for (const [, args] of file.matchAll(/(?:buildActivityEvent|logActivity)(?:\?\.)?\(([^,)]+)/g)) for (const [, type] of args.matchAll(/'([a-z_]+)'/g)) types.add(type);
  }
  assert.ok(types.size >= 12, [...types].join());
  for (const type of types) {
    assert.notEqual(whatHappened({ type }), 'Activity', type);
    assert.ok(['books', 'notes', 'backups', 'metadata'].some(kind => filterActivityEvents([{ type }], kind).length), type);
  }
});
