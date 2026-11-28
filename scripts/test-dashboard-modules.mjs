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
let activity = [];
globalThis.Storage = {
  getStats: () => ({
    total: books.length,
    reading: books.filter(book => book.status === 'reading').length,
    finishedThisYear: books.filter(book => book.status === 'finished').length,
    totalPagesRead: 220,
    avgRating: 4,
    topGenres: books.length ? [['Fiction', books.length]] : [],
    monthlyPages: Array(12).fill(0),
  }),
  getStreak: () => ({ current: 3, longest: 5 }),
  getGoals: () => ({ yearly: 12 }),
  getProfile: () => ({ name: 'Module Reader' }),
  getBooksByStatus: status => books.filter(book => book.status === status),
  getBooks: () => books,
  getActivityLog: () => activity,
};
const { Storage } = await import('../frontend/js/storage.js');
Object.assign(Storage, globalThis.Storage);

const { Dashboard } = await import('../frontend/js/dashboard.js');
assert.equal(fetchCalls, 0);
assert.equal(globalThis.Dashboard, undefined);
assert.deepEqual(Object.keys(Dashboard), ['render']);

Dashboard.render();
assert.match(main.innerHTML, /Your next session starts here/);
assert.match(main.innerHTML, /Reading Goal/);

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
activity = [{
  type: 'book_finished', bookTitle: 'Finished Book', bookAuthor: 'Finisher',
  timestamp: '2026-02-01', payload: { status: 'finished' },
}];
Dashboard.render();
assert.match(main.innerHTML, /Reading Book/);
assert.match(main.innerHTML, /Finished this year/);
assert.match(main.innerHTML, /Finished Book/);
// The streak has one home, in Reading Momentum.
assert.match(main.innerHTML, /Day streak<\/span>\s*<strong>3<\/strong>/);
assert.doesNotMatch(main.innerHTML, /dashboard-mini-card|Quick Workspace/);
assert.match(main.innerHTML, /data-action="update-progress" data-book-id="reading-1"/);
assert.match(main.innerHTML, /data-action="show-book-details" data-book-id="reading-1"/);
assert.doesNotMatch(main.innerHTML, /onclick=/);
// The title is the page, not a greeting, and filler lines are gone.
assert.match(main.innerHTML, /<header class="page-header dashboard-header">[\s\S]*<h1 class="page-title">Dashboard<\/h1>/);
assert.match(main.innerHTML, /<p class="page-subtitle"><time datetime="\d{4}-\d{2}-\d{2}">/, 'the date is the subtitle');
assert.match(main.innerHTML, /<\/div><div class="dashboard-actions">[\s\S]*data-action="open-search"/, 'sync status and Add Book are the header aside');
assert.doesNotMatch(main.innerHTML, /Welcome back|Good (morning|afternoon|evening)|A quiet moment|greeting-label|greeting-subtitle/);
assert.doesNotMatch(main.innerHTML, /Continue from where you left off|dashboard-hero-quote/, 'no filler quote when the book has no note');
assert.doesNotMatch(main.innerHTML, /dashboard-pill">Reading now/, 'no pill that repeats the card title');
assert.match(main.innerHTML, /<span class="dashboard-pill">Fiction<\/span>/, 'the pill carries the real genre from genres[]');
assert.match(main.innerHTML, /<p class="dashboard-hero-author">by Reader<\/p>/, 'pages left is said once, in the progress row');
assert.match(main.innerHTML, /Page 40 of 200/);
// Reading Momentum is numbers and labels, with no icons or restated labels.
assert.doesNotMatch(main.innerHTML, /dashboard-compact-card">\s*<span class="dashboard-icon"/);
assert.doesNotMatch(main.innerHTML, /All saved titles|Active progress updates|Since January 1|Consecutive reading days/);
// The goal is said once: the ring, then what is left.
assert.doesNotMatch(main.innerHTML, /more stor|Every story|challenge|Keep reading at your own pace|goal-stat/);
assert.match(main.innerHTML, /<p class="dashboard-goal-togo">\d+ books? to go<\/p>/);
assert.match(main.innerHTML, /<p class="dashboard-goal-time">\d+ weeks? left in \d{4}<\/p>/);
// One series in Top Genres: the leader takes the accent, the rest stay neutral.
assert.match(main.innerHTML, /class="genre-row" data-tone="accent"/);
assert.doesNotMatch(main.innerHTML, /genre-row[^>]*>[\s\S]*?progress-fill" style="[^"]*background/);
assert.doesNotMatch(main.innerHTML, /monthly reading goal|Active focus session/);
assert.match(main.innerHTML, /id="goalRingFill"/);

books = books.filter(book => book.status !== 'reading');
Dashboard.render();
assert.match(main.innerHTML, /Your next session starts here/);
assert.doesNotMatch(main.innerHTML, /data-action="update-progress"/);

Storage.getGoals = () => ({ yearly: 0 });
Dashboard.render();
assert.doesNotMatch(main.innerHTML, /NaN|Infinity/);

const RealDate = globalThis.Date;
const originalTimezone = process.env.TZ;
try {
  process.env.TZ = 'America/Los_Angeles';
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : ['2026-10-13T06:30:00Z']));
    }
  };
  Dashboard.render();
  assert.match(main.innerHTML, /<time datetime="2026-10-12">Monday, October 12, 2026<\/time>/);
} finally {
  globalThis.Date = RealDate;
  if (originalTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = originalTimezone;
}

assert.equal(globalThis.Dashboard, undefined);

const source = fs.readFileSync('frontend/js/dashboard.js', 'utf8');
assert.doesNotMatch(source, /import\s+\{\s*Library\s*\}\s+from\s+'\.\/library\.js'/);
assert.doesNotMatch(source, /import\s+\{\s*Search\s*\}\s+from\s+'\.\/search\.js'/);
assert.doesNotMatch(source, /window\.(?:BookAPI|Library|Search)|globalThis\.(?:BookAPI|Library|Search)/);
assert.match(source, /data-action="open-search"/);
assert.match(source, /data-action="open-manual-entry"/);
assert.match(source, /data-action="toggle-favorite"/);
assert.doesNotMatch(source, /onclick=/);

const html = fs.readFileSync('frontend/index.html', 'utf8');
assert.doesNotMatch(html, /<script[^>]+src="js\/dashboard\.js"/);
assert.equal((html.match(/src="js\/boot\.js"/g) || []).length, 1);

console.log('Dashboard module tests passed');
