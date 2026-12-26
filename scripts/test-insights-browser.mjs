// Insights in a real page: the goal, books or pages, other years, the activity list, and what a
// new reader sees. Contrast and tap sizes for every state of the menu are in test-integration-design.
import assert from 'node:assert/strict';
import { BOOKS, withPhone } from './library-phone-fixture.mjs';

const year = new Date().getFullYear();
const books = [...BOOKS, { title: 'Old One', author: 'Someone', status: 'finished', pageCount: 100, dateFinished: `${year - 1}-05-05` }];
const shot = (page, name) => page.screenshot({ path: `artifacts/ux/insights-${name}.png`, fullPage: true });
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function goal(open, look) {
  const { page, context, errors } = await open({ ...look, route: 'goals', books });
  const name = `${look.width}-${look.theme}`;
  const input = page.locator('#yearlyGoalInput');
  assert.ok(await input.isVisible(), `${name}: the old goals address opens the goal`);
  assert.ok(await fits(page), `${name}: the form fits`);
  await page.locator('[data-goal-preset="52"]').click();
  assert.equal(await input.inputValue(), '52');
  assert.equal(await page.locator('[data-goal-preset="52"]').getAttribute('aria-pressed'), 'true');
  await page.getByLabel('One book more').click();
  assert.equal(await input.inputValue(), '53');
  await page.evaluate(() => window.LibriqNavigation.renderCurrentPage());
  assert.equal(await input.inputValue(), '53', `${name}: a redraw keeps what was typed`);
  await shot(page, `goal-${name}`);
  await input.fill('366');
  await page.getByRole('button', { name: 'Save goal' }).click();
  assert.ok(await input.isVisible(), 'a goal over 365 is not saved');
  await input.fill('12');
  await page.getByRole('button', { name: 'Save goal' }).click();
  await page.waitForSelector('#goalsForm', { state: 'detached' });
  assert.match(await page.locator('.ins-big').innerText(), /8 of 12 books/);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'edit-goal', 'focus goes back to where it was');
  assert.deepEqual(errors, []);
  await context.close();
}

async function page(open, look) {
  const { page, context, errors } = await open({ ...look, route: 'stats', books });
  const name = `${look.width}-${look.theme}`;
  const height = () => page.locator('.ins-lying').first().evaluate(el => el.offsetHeight);
  const before = await height();
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.waitForTimeout(500);
  assert.notEqual(await height(), before, `${name}: books change thickness with their pages`);
  await shot(page, `pages-${name}`);
  const head = await page.evaluate(() => [...document.querySelectorAll('.ins-head > *')].map(el => el.getBoundingClientRect()).map(r => (r.top + r.bottom) / 2));
  assert.ok(Math.max(...head) - Math.min(...head) < 24, `${name}: the title, share and year share a line (${head})`);
  await page.locator('#recapYearSelect').selectOption(String(year - 1));
  assert.match(await page.locator('.ins-big').innerText(), new RegExp(`1 book in ${year - 1}`));
  assert.equal(await page.locator('[data-action="edit-goal"]').count(), 0, 'a past year has no goal to change');
  await shot(page, `past-${name}`);

  await page.evaluate(async () => {
    const { Storage } = await import('./js/storage.js');
    Storage.setActivityLog(Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, type: 'progress_updated', bookId: 'b', bookTitle: 'Piranesi', timestamp: new Date(Date.now() - i * 7e6).toISOString(), payload: { currentPage: 200 - i, pageCount: 272 } })));
    window.LibriqNavigation.goTo('activity');
  });
  assert.ok(await page.locator('#activityLog').evaluate(el => el.contains(document.activeElement)), `${name}: the old activity address lands on the list`);
  const rows = page.locator('.ins-events li');
  assert.equal(await rows.count(), 8);
  await shot(page, `activity-${name}`);
  await page.locator('[data-action="show-all-activity"]').click();
  assert.ok(await rows.count() > 8);
  await page.locator('[data-log="filter"]').selectOption('backups');
  assert.equal(await rows.count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.log), 'filter', 'the filter keeps the focus');
  assert.ok(await fits(page));
  assert.deepEqual(errors, []);
  await context.close();
}

// What the page works out about the reader, from enough books and from too few.
async function habits(open, look) {
  const day = (month, date) => `${year - 1}-0${month}-${String(date).padStart(2, '0')}T12:00:00.000Z`;
  const read = (title, author, genre, rating, pageCount, month, days) => ({ title, author, genres: [genre], rating, pageCount, status: 'finished', dateStarted: day(month, 1), dateFinished: day(month, 1 + days) });
  const shelf = [
    read('Kindred', 'Octavia E. Butler', 'Science Fiction', 5, 264, 1, 7), read('Parable of the Sower', 'Octavia E. Butler', 'Science Fiction', 5, 345, 2, 8), read('Dawn', 'Octavia E. Butler', 'Science Fiction', 4, 248, 3, 7),
    read('Middlemarch', 'George Eliot', 'Classics', 3, 880, 4, 27), read('Bleak House', 'Charles Dickens', 'Classics', 3, 960, 5, 29), read('The Overstory', 'Richard Powers', 'Literary Fiction', 3, 502, 6, 23),
    ...[64, 80, 71].map((currentPage, i) => ({ title: `Left ${i}`, author: `Writer ${i}`, status: 'dnf', pageCount: 400, currentPage })),
  ];
  const { page, context, errors } = await open({ ...look, route: 'stats', books: shelf });
  const name = `${look.width}-${look.theme}`;
  assert.deepEqual(await page.locator('.ins-habits h3').allInnerTexts(), ['Science Fiction gets your best ratings.', 'You like shorter books more.', 'A book takes you about 16 days.', 'You keep coming back to Octavia E. Butler.', 'You set books aside around page 71.'], name);
  const [best, rest] = await page.locator('[data-habit="genre"] dl i').evaluateAll(bars => bars.map(bar => bar.getBoundingClientRect().width));
  assert.ok(best > rest && rest > 0, `${name}: the longer bar is the higher rating (${best}, ${rest})`);
  assert.ok(await fits(page), `${name}: the slips fit`);
  await page.locator('.ins-habits').screenshot({ path: `artifacts/ux/insights-habits-${name}.png` });
  assert.deepEqual(errors, []);
  await context.close();
}

async function nothingYet(open) {
  const { page, context, errors } = await open({ width: 320, height: 640, route: 'stats', books: [] });
  assert.doesNotMatch(await page.locator('#statsPage').innerText(), /NaN|Infinity|undefined|null/);
  assert.equal(await page.locator('[data-action="share-recap-shelf"]').count(), 0);
  assert.equal(await page.locator('.ins-habits').count(), 0, 'nothing to say about how you read yet');
  assert.ok(await fits(page));
  await shot(page, 'empty-320');
  await page.getByRole('button', { name: 'Find a book' }).click();
  assert.ok(await page.locator('#searchModal').isVisible());
  assert.deepEqual(errors, []);
  await context.close();
}

await withPhone('insights-browser', async open => {
  const looks = [{ width: 1440, height: 900, theme: 'dark' }, { width: 390, height: 844, theme: 'light' }, { width: 320, height: 640, theme: 'dark' }];
  await Promise.all(looks.map(look => goal(open, look)));
  await Promise.all(looks.map(look => page(open, look)));
  await Promise.all(looks.map(look => habits(open, look)));
  await nothingYet(open);
});
