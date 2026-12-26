import test from 'node:test';
import assert from 'node:assert/strict';
import { homeWall, renderWall } from '../frontend/js/features/dashboard/homeWall.js';

const at = minutes => new Date(Date.now() - minutes * 60000).toISOString();
const full = {
  total: 16,
  stats: { finishedThisYear: 18, readGenres: [['Fantasy', 6], ['Fiction', 4], ['Classics', 2], ['Memoir', 1]] },
  goals: { yearly: 24 },
  streak: { current: 12, longest: 20 },
  onboarding: { dismissed: false, goalSet: true, imported: false },
  activity: [
    { type: 'progress_updated', timestamp: at(5), bookId: 'd', bookTitle: 'Dune', payload: { currentPage: 275 } },
    { type: 'progress_updated', timestamp: at(50), bookId: 'd', bookTitle: 'Dune', payload: { currentPage: 250 } },
    { type: 'backup_exported', timestamp: at(60) },
    { type: 'book_finished', timestamp: at(3000), bookId: 'c', bookTitle: 'Circe' },
    { type: 'quote_saved', timestamp: at(5000), bookId: 'b', bookTitle: 'Babel' },
    { type: 'book_added', timestamp: at(9000), bookId: 'p', bookTitle: 'Piranesi' },
  ],
};
const words = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the wall says where the goal, the streak and the genres stand, and leads to each page', () => {
  const html = renderWall(homeWall(full));
  const said = words(html);
  assert.match(said, /Reading goal .*18 of 24 .*6 to go this year/);
  assert.match(html, /role="progressbar"[^>]*aria-valuenow="75"/);
  assert.match(said, /12 days .*Longest: 20 days/);
  assert.match(said, /Fantasy .*Then Fiction and Classics/);
  for (const route of ['goals', 'stats', 'activity']) assert.match(html, new RegExp(`data-action="navigate" data-route="${route}"`));
  assert.doesNotMatch(html, /NaN|undefined|onclick|null/);
});

test('lately lists the last three things about books, one line per book in a row', () => {
  const { lately } = homeWall(full);
  assert.deepEqual(lately.map(item => item.text), ['Page 275 of Dune', 'Finished Circe', 'Saved a quote from Babel']);
});

test('a reached goal, a first streak day and a missing goal read naturally', () => {
  assert.match(words(renderWall(homeWall({ ...full, stats: { finishedThisYear: 25, readGenres: [] } }))), /25 of 24 .*You reached it/);
  assert.match(words(renderWall(homeWall({ ...full, streak: { current: 1, longest: 1 } }))), /1 day(?!s)/);
  assert.match(words(renderWall(homeWall({ ...full, streak: { current: 0, longest: 0 } }))), /Update your page today to start one/);
  assert.doesNotMatch(renderWall(homeWall({ ...full, goals: {}, streak: null, activity: null, stats: {} })), /NaN|undefined|null|Infinity/);
});

test('what is unknown is left out instead of shown empty', () => {
  const html = renderWall(homeWall({ ...full, activity: [], stats: { finishedThisYear: 0, readGenres: [] } }));
  assert.doesNotMatch(html, /Lately|You read most/);
});

test('a new account sees three first steps, ticked off as they are done', () => {
  const fresh = { ...full, total: 0, onboarding: { dismissed: false, goalSet: false, imported: false } };
  const html = renderWall(homeWall(fresh));
  assert.equal((html.match(/class="home-step-item"/g) || []).length, 3);
  assert.equal((html.match(/data-done="true"/g) || []).length, 0);
  assert.match(html, /data-action="dismiss-onboarding"[^>]*aria-label="Hide getting started"/);
  assert.match(html, /data-action="open-search"/);
  const later = renderWall(homeWall({ ...fresh, total: 1, stats: { reading: 1 }, onboarding: { goalSet: true } }));
  assert.equal((later.match(/data-done="true"/g) || []).length, 2);
});

test('a book saved for later is not one you are reading yet', () => {
  const wall = homeWall({ ...full, total: 1, stats: { reading: 0, finished: 0, wishlist: 1 }, onboarding: {} });
  assert.deepEqual(wall.steps[0], { text: 'Start a book you’ve saved', route: 'wishlist', done: false });
});

test('the steps leave once hidden, all done, or the shelf has three books', () => {
  const base = { ...full, stats: { ...full.stats, finished: 1 }, onboarding: { dismissed: false, goalSet: true, imported: true } };
  assert.equal(homeWall({ ...full, total: 3, onboarding: {} }).kind, 'facts');
  assert.equal(homeWall({ ...base, total: 1 }).kind, 'facts');
  assert.equal(homeWall({ ...full, total: 1, onboarding: { dismissed: true } }).kind, 'facts');
  assert.equal(homeWall({ ...full, total: 0, onboarding: { dismissed: true } }), null, 'nothing to say yet');
  assert.equal(renderWall(null), '');
});

test('titles and genres are escaped', () => {
  const html = renderWall(homeWall({ ...full, stats: { finishedThisYear: 1, readGenres: [['<img src=x>', 1]] }, activity: [{ type: 'book_finished', timestamp: at(1), bookTitle: '<script>x</script>' }] }));
  assert.doesNotMatch(html, /<img|<script/);
});
