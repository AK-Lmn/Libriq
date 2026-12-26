import test from 'node:test';
import assert from 'node:assert/strict';
import { countGenres } from '../frontend/js/shared/bookWords.js';
import { buildYearlyRecap } from '../frontend/js/features/statistics/statisticsCalculations.js';
import { insightsModel, renderInsights } from '../frontend/js/features/insights/insightsView.js';

const book = (genres, extra = {}) => ({ genres, ...extra });
const names = books => countGenres(books).map(([name, count]) => `${name} ${count}`);
const summer = book(['Interpersonal relations', 'Juvenile fiction', 'Beaches', 'Summer', 'Friendship']);

test('library labels on one book are not genres', () => {
  assert.deepEqual(names([summer, book(['Comics & Graphic Novels'])]), ['Comics & Graphic Novels 1']);
  assert.deepEqual(names([summer, summer]).filter(name => /Juvenile|Interpersonal/.test(name)), [], 'some never are, however many books carry them');
});

test('real genres count from the first book, and Fiction stays', () => {
  assert.deepEqual(names([book(['Fantasy']), book(['Historical fiction', 'Fiction']), book(['fantasy', 'Memoirs', 'Detective and mystery stories'])]),
    ['Fantasy 2', 'Historical fiction 1', 'Fiction 1', 'Memoirs 1', 'Detective and mystery stories 1']);
});

test('a genre you made up counts once two books share it', () => {
  assert.deepEqual(names([book(['Cozy'])]), []);
  assert.deepEqual(names([book(['Cozy']), book(['cozy'])]), ['Cozy 2']);
});

test('odd data does not break it', () => {
  assert.deepEqual(countGenres([null, {}, book('Fantasy'), book([null, ''])]), []);
  assert.deepEqual(countGenres(undefined), []);
});

const done = (title, month, extra = {}) => book(['Fantasy'], { id: title, title, author: 'A', status: 'finished', pageCount: 200, dateFinished: new Date(2026, month, 5).toISOString(), ...extra });
const page = (books, goals) => renderInsights(insightsModel({ books, goals, stats: { topGenres: [] }, now: new Date(2026, 6, 15) }));

test('the year’s most read genre is a real one', () => {
  const recap = buildYearlyRecap([done('a', 1, { genres: ['Beaches', 'Romance'] })], 2026, { monthLabels: Array(12).fill('') });
  assert.equal(recap.topBucket.name, 'Romance');
});

test('without a goal the shelf does not call itself one', () => {
  assert.match(page([done('a', 1)], { yearly: 0 }), /Finished in 2026/);
  assert.doesNotMatch(page([done('a', 1)], { yearly: 0 }), /Your goal for/);
  assert.match(page([done('a', 1)], { yearly: 5 }), /Your goal for 2026/);
});

test('nothing is the most or the longest of one book', () => {
  const one = page([done('a', 1)]);
  for (const text of ['Busiest month', 'You read most', 'Your longest', 'a book</small>', 'The best of']) assert.ok(!one.includes(text), text);
  assert.match(one, /Pages read[\s\S]*200/);
  assert.match(page([done('a', 1, { rating: 5 })]), /Rated 5 out of 5/);
  const three = page([done('a', 1), done('b', 1), done('c', 2)]);
  for (const text of ['Busiest month', 'You read most', 'Your longest', '200 a book']) assert.ok(three.includes(text), text);
});
