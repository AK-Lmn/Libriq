import { homeModel, renderHome } from '../frontend/js/features/dashboard/homeView.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';

let fetchCalls = 0;
globalThis.fetch = async () => {
  fetchCalls += 1;
  throw new Error('Dashboard import must not fetch');
};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

const eventListeners = new Map();
globalThis.window = globalThis;
globalThis.addEventListener = (type, listener) => {
  const list = eventListeners.get(type) || [];
  list.push(listener);
  eventListeners.set(type, list);
};
globalThis.dispatchEvent = (event) => {
  for (const listener of eventListeners.get(event.type) || []) listener(event);
  return true;
};

const main = { hidden: true, style: {}, innerHTML: '' };
globalThis.document = {
  getElementById: id => id === 'mainContent' ? main : null,
};
globalThis.LIBRIQ = {
  STATUS: { READING: 'reading', FINISHED: 'finished', WISHLIST: 'wishlist' },
};
globalThis.Utils = {
  sanitize: value => String(value ?? ''),
  formatDisplayName: value => String(value || ''),
  formatEmailPrefixName: value => String(value || '').split('@')[0],
  readingProgress: (current, total) => total ? Math.round(current / total * 100) : 0,
  buildCover: () => '<div class="cover"></div>',
  formatDate: value => String(value || ''),
  formatNumber: value => String(value ?? 0),
  genreColor: () => '#000',
  timeAgo: () => 'now',
};
const { Utils } = await import('../frontend/js/utils.js');
Object.assign(Utils, globalThis.Utils);
globalThis.LibriqSyncBeta = { getState: () => ({ status: 'synced', enabled: true }) };
globalThis.LibriqFirebase = { getState: () => ({ user: null }) };

let books = [];
globalThis.Storage = {
  getStats: () => ({
    total: books.length,
    reading: books.filter(book => book.status === 'reading').length,
    finishedThisYear: books.filter(book => book.status === 'finished').length,
    totalPagesRead: 220,
    avgRating: 4,
    readGenres: books.length ? [['Fiction', books.length]] : [],
    monthlyPages: Array(12).fill(0),
  }),
  getStreak: () => ({ current: 3, longest: 5 }),
  getOnboarding: () => ({ dismissed: true, goalSet: true }),
  getActivityLog: () => [],
  getGoals: () => ({ yearly: 12 }),
  getProfile: () => ({ name: 'Module Reader' }),
  getBooksByStatus: status => books.filter(book => book.status === status),
  getBooks: () => books,
};
const { Storage } = await import('../frontend/js/storage.js');
Object.assign(Storage, globalThis.Storage);

const { Dashboard } = await import('../frontend/js/dashboard.js');
assert.equal(fetchCalls, 0);
assert.equal(globalThis.Dashboard, undefined);
assert.deepEqual(Object.keys(Dashboard), ['render']);

Dashboard.render();
assert.match(main.innerHTML, /What are you reading\?/);

books = [
  {
    id: 'reading-1', title: 'Reading Book', author: 'Reader', status: 'reading',
    currentPage: 40, pageCount: 200, dateAdded: '2026-01-01', genres: ['Fiction'],
  },
  {
    id: 'finished-1', title: 'Finished Book', author: 'Finisher', status: 'finished',
    currentPage: 220, pageCount: 220, rating: 4, dateFinished: '2026-02-01', genres: ['Fiction'],
  },
];
Dashboard.render();
assert.match(main.innerHTML, /Reading Book/);
assert.match(main.innerHTML, /Page 40 of 200/);
assert.match(main.innerHTML, /Finished Book/, 'finished books stand on the shelf below');
assert.match(main.innerHTML, /data-action="edit-page" data-book-id="reading-1"/);
assert.match(main.innerHTML, /data-action="show-book-details" data-book-id="reading-1"/);
assert.doesNotMatch(main.innerHTML, /onclick=/);
assert.match(main.innerHTML, /1 of 12/, 'the yearly goal is on the wall');
assert.match(main.innerHTML, /3 days/, 'so is the streak');
// Saving is only mentioned when it goes wrong.
assert.doesNotMatch(main.innerHTML, /Reading Momentum|Ready|home-notice/);
globalThis.LibriqSyncBeta = { getState: () => ({ status: 'error', enabled: true }) };
Dashboard.render();
assert.match(main.innerHTML, /home-notice/);
globalThis.LibriqSyncBeta = { getState: () => ({ status: 'synced', enabled: true }) };

books = books.filter(book => book.status !== 'reading');
Dashboard.render();
assert.match(main.innerHTML, /What’s next\?/);
const idle = statuses => renderHome(homeModel(statuses.map((status, i) => ({ id: `idle-${i}`, title: `Idle ${i}`, status }))));
assert.match(idle(['wishlist', 'finished']), /data-route="recommendations">Help me choose<[\s\S]*data-route="wishlist">Choose from Want to Read</, 'the picker first, then the whole shelf');
assert.match(idle(['finished']), /data-route="library">Choose from your library<[\s\S]*Add a new book/);
assert.doesNotMatch(idle(['finished']), /Help me choose/, 'nothing waiting to choose from');
assert.doesNotMatch(main.innerHTML, /data-action="edit-page"|NaN|Infinity/);

assert.equal(globalThis.Dashboard, undefined);

const source = fs.readFileSync('frontend/js/dashboard.js', 'utf8');
assert.doesNotMatch(source, /import\s+\{\s*Library\s*\}\s+from\s+'\.\/library\.js'/);
assert.doesNotMatch(source, /import\s+\{\s*Search\s*\}\s+from\s+'\.\/search\.js'/);
assert.doesNotMatch(source, /window\.(?:BookAPI|Library|Search)|globalThis\.(?:BookAPI|Library|Search)/);
assert.doesNotMatch(source, /onclick=/);

const html = fs.readFileSync('frontend/index.html', 'utf8');
assert.doesNotMatch(html, /<script[^>]+src="js\/dashboard\.js"/);
assert.equal((html.match(/src="js\/boot\.js"/g) || []).length, 1);

console.log('Dashboard module tests passed');
