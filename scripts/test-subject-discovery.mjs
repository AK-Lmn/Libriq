import assert from 'node:assert/strict';
import { createDiscoverDom } from './discover-page-fixture.mjs';
import { createRecommendationsPage, favouriteSubjects } from '../frontend/js/features/recommendations/recommendationsPage.js';

const context = {
  utils: {
    formatDisplayName: (value) => String(value || '').replace(/\b\w/g, c => c.toUpperCase()),
    sanitize: (value) => String(value ?? ''),
  },
  bookApi: {
    isSameBook: (left, right) => String(left?.title || '').toLowerCase() === String(right?.title || '').toLowerCase(),
  },
  constants: {
    STATUS: { READING: 'reading', FINISHED: 'finished', WISHLIST: 'wishlist' },
  },
};
assert.deepEqual(favouriteSubjects([]), []);
assert.deepEqual(favouriteSubjects([
  { subjects: ['Science Fiction'], status: 'finished' },
  { genres: ['Mystery', 'Classics'], isFavorite: true, rating: 5 },
]), ['mystery', 'classics', 'science fiction'], 'most liked first');
assert.deepEqual(favouriteSubjects([{ subjects: ['Fantasy', 'fantasy'], genres: ['Adventure'] }]), ['fantasy', 'adventure']);

// What catalogues say about a book is not a genre, unless you wrote it on two books.
const summer = { genres: ['Interpersonal relations', 'Juvenile fiction', 'Beaches', 'Summer'] };
assert.deepEqual(favouriteSubjects([summer, { genres: ['Comics & Graphic Novels'] }]), ['comics & graphic novels']);
const codes = { subjects: ['nyt:hardcover-fiction=2020', 'award:hugo', '1900-1950', 'Magic'] };
assert.deepEqual(favouriteSubjects([codes, codes]), ['magic'], 'catalogue codes do not name a shelf');

const { root, documentRoot } = createDiscoverDom();
const saved = { id: 'beta', title: 'Beta', author: 'Author', genres: ['Fiction'], isFavorite: true };
const render = createRecommendationsPage({
  storage: { getBooks: () => [saved], getBookById: () => null },
  library: {}, constants: context.constants,
  utils: { ...context.utils, buildCover: () => '' },
  bookApi: {
    ...context.bookApi, buildSourceBadgeData: () => ({}),
    searchBySubject: async (subject, options) => {
      assert.ok(options.limit > 12, 'enough for Show others, and to share with the other shelves');
      return [{ id: 'alpha', title: 'Alpha', author: 'Author' }, { id: 'alpha-copy', title: 'Alpha', author: 'Author' }, saved];
    },
    searchCuratedClassics: async () => [],
  },
  actions: { isOnline: () => true },
  documentRoot,
});
await render();
const filtered = root.innerHTML;
assert.equal((filtered.match(/data-action="open-recommendation"/g) || []).length, 1);
assert.match(filtered, /Alpha/);
assert.doesNotMatch(filtered, /Beta/);

// Only library labels: say these are places to start, and do not call them yours.
const start = createDiscoverDom();
const asked = [];
await createRecommendationsPage({
  storage: { getBooks: () => [summer], getBookById: () => null }, library: {}, constants: context.constants,
  utils: { ...context.utils, buildCover: () => '' },
  bookApi: { ...context.bookApi, searchBySubject: async subject => { asked.push(subject); return []; }, searchCuratedClassics: async () => [] },
  actions: { isOnline: () => true }, documentRoot: start.documentRoot,
})();
assert.deepEqual(asked, ['fiction', 'fantasy', 'romance']);
assert.match(start.main.innerHTML, /Some good places to start/);

console.log('subject discovery test passed');
