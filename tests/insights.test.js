import test from 'node:test';
import assert from 'node:assert/strict';
import { insightsModel, renderInsights, goalSpots } from '../frontend/js/features/insights/insightsView.js';

const now = new Date(2026, 6, 15);
const book = (title, month, extra = {}) => ({ id: title, title, author: 'A. Writer', status: 'finished', pageCount: 300, dateFinished: new Date(2026, month, 10).toISOString(), genres: ['Fantasy'], ...extra });
const BOOKS = [
  book('Circe', 0, { rating: 5 }), book('Babel', 3, { rating: 4, pageCount: 545 }), book('Dune', 3, { rating: 5, pageCount: 0 }),
  { id: 'old', title: 'Old One', author: 'B', status: 'finished', pageCount: 100, dateFinished: '2024-05-05T12:00:00.000Z' },
  { id: 'r', title: 'Piranesi', author: 'C', status: 'reading' }, { id: 'd', title: 'Set Aside', author: 'D', status: 'dnf' },
];
const stats = { total: 6, reading: 1, finished: 4, wishlist: 0, favorites: 0, finishedThisYear: 3, totalPages: 945, avgRating: '4.7', ratedCount: 3, topGenres: [['Fantasy', 3]] };
const make = (extra = {}) => insightsModel({ books: BOOKS, stats, goals: { yearly: 12 }, streak: { current: 2, longest: 9 }, now, ...extra });

test('each month holds the books finished in it, with their pages', () => {
  const { months } = make();
  assert.equal(months.length, 12);
  assert.deepEqual(months[3].books.map(b => b.title), ['Babel', 'Dune']);
  assert.equal(months[3].pages, 545);
  assert.equal(months[1].books.length, 0);
});

test('the goal says how far along you are for the time of year', () => {
  assert.deepEqual([make().goal.finished, make().goal.left, make().goal.behind], [3, 9, 4]); // 7 of 12 by the end of July
  assert.equal(make({ goals: { yearly: 5 } }).goal.behind, 0);
  assert.equal(make({ goals: { yearly: 3 } }).goal.left, 0);
  assert.equal(make({ goals: { yearly: 0 } }).goal.yearly, 0);
});

test('nobody is behind before they start: no goal chosen, or no book finished yet', async () => {
  const { chosenGoal } = await import('../frontend/js/shared/chosenGoal.js');
  assert.equal(chosenGoal({ yearly: 12, year: 2026 }, { goalSet: false }).yearly, 0, 'the default is not a goal');
  assert.equal(chosenGoal({ yearly: 12 }, { goalSet: true }).yearly, 12);
  assert.equal(chosenGoal({ yearly: 30 }, { goalSet: false }).yearly, 30, 'a goal from before the flag counts');
  const unset = renderInsights(make({ books: [], goals: chosenGoal({ yearly: 12 }, {}) }));
  assert.doesNotMatch(unset, /behind|to go/);
  assert.match(unset, /Set a goal/);
  assert.doesNotMatch(renderInsights(make({ books: [] })), /behind/);
  assert.match(renderInsights(make()), /4 books behind your pace/);
});

test('an earlier year shows its books and has no goal to change', () => {
  const past = make({ year: 2024 });
  assert.equal(past.goal, null);
  assert.deepEqual(past.shelf.map(b => b.title), ['Old One']);
  const html = renderInsights(past);
  assert.match(html, /1 book in 2024/);
  assert.doesNotMatch(html, /data-action="edit-goal"/);
});

test('a big goal still fits: the shelf never draws more than its places', () => {
  assert.deepEqual(goalSpots(3, 12), { books: 3, places: 9 });
  assert.deepEqual(goalSpots(10, 365), { books: 10, places: 50 });
  assert.deepEqual(goalSpots(80, 100), { books: 60, places: 0 });
  assert.deepEqual(goalSpots(14, 12), { books: 14, places: 0 });
});

test('the best of the year lists a book once, with every reason it is there', () => {
  const both = make({ books: [book('Babel', 3, { rating: 5, pageCount: 545 }), book('Circe', 0, { rating: 5 })] });
  assert.deepEqual(both.best.map(b => [b.book.title, b.why]), [['Babel', ['Rated 5 out of 5', 'Your longest, 545 pages']], ['Circe', ['Rated 5 out of 5']]]);
});

test('every number the old pages had is still on the page', () => {
  const html = renderInsights(make());
  for (const text of ['Pages read', 'Average rating', 'Busiest month', 'You read most', 'Reading streak', 'Books in your library', 'Finished', 'Did not finish', 'Favorites', 'Want to read', 'Longest streak', 'Fantasy', '3 of 12 books', '4 books behind']) assert.ok(html.includes(text), text);
  assert.match(html, /role="progressbar"[^>]*aria-valuenow="25"/);
  assert.match(html, /<h1[^>]*>Insights<\/h1>/);
});

test('titles from outside are escaped', () => {
  const html = renderInsights(make({ books: [book('<img src=x>', 2, { rating: 5 })] }));
  assert.doesNotMatch(html, /<img src=x>/);
});
