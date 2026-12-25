// Adding a book: your results stay open behind the book you pick, the shelf you choose decides
// what is asked, a book by hand writes its own cover, and the movement ends where it should.
import assert from 'node:assert/strict';
import { withPhone } from './library-phone-fixture.mjs';

const WEB = [['Circe', 'Madeline Miller'], ['The Song of Achilles', 'Madeline Miller'], ['Galatea', 'Madeline Miller']];
const books = page => page.evaluate(() => window.LibriqStorage.getBooks().map(({ title, status, currentPage, rating, tags }) => ({ title, status, currentPage, rating, tags })));
const active = page => page.evaluate(() => document.activeElement?.id || document.activeElement?.value || document.activeElement?.tagName);
const settled = page => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'));

async function search(page, query = 'miller') {
  await page.evaluate(() => window.Search.open());
  await page.locator('#searchInput').fill(query);
  await page.locator('#searchModal [data-add-book]').first().waitFor();
}
const row = (page, title) => page.locator('#searchModal .search-result-item', { has: page.locator('.search-result-title', { hasText: title }) });

await withPhone('test-add-book-browser', async open => {
  const flows = [
    // Pick, go back, pick again, add.
    async () => {
      const { page, errors, context } = await open({ web: WEB, route: 'dashboard' });
      await search(page);
      assert.equal(await row(page, 'Circe').count(), 1, 'a book you have is shown once, as yours');
      assert.equal(await row(page, 'Circe').locator('[data-add-book]').count(), 0);
      await row(page, 'Galatea').click();
      const add = page.locator('#addBookModal');
      await add.waitFor();
      assert.equal(await add.evaluate(el => el.inert || el.getAttribute('aria-hidden') === 'true'), false, 'the page on top can be used');
      assert.equal(await page.locator('#searchModal').evaluate(el => el.inert), true, 'the one behind cannot');
      assert.equal(await active(page), 'wishlist');
      await page.keyboard.press('Escape');
      await add.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#searchModal').isVisible(), true, 'going back finds the results');
      assert.equal(await page.locator('#searchInput').inputValue(), 'miller');
      assert.equal(await row(page, 'Galatea').count(), 1);

      await row(page, 'Galatea').locator('[data-add-book]').click();
      await page.locator('#closeAddBook', { hasText: 'Results' }).waitFor();
      const shelf = page.locator('#addShelfName');
      assert.equal(await shelf.textContent(), 'Want to read');
      assert.equal(await page.locator('#pageProgressGroup').isVisible(), false);
      await add.locator('.add-choice', { hasText: 'Finished' }).click();
      assert.equal(await page.locator('#ratingGroup').isVisible(), true);
      await add.locator('.add-choice', { hasText: 'Reading now' }).click();
      assert.equal(await shelf.textContent(), 'Reading now');
      assert.equal(await page.locator('#ratingGroup').isVisible(), false);
      await page.locator('#currentPageInput').fill('301');
      await page.locator('#addBookSubmit').click();
      assert.match(await page.locator('#currentPageInputError').textContent(), /cannot exceed page count \(300\)/);
      assert.equal(await active(page), 'currentPageInput');
      await page.locator('#currentPageInput').fill('42');
      await page.getByRole('button', { name: 'Add tags' }).click();
      await page.locator('#tagsInput').fill('Greek, short, Greek');
      await page.getByRole('button', { name: 'Add to Reading now' }).click();
      await add.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#searchModal').isVisible(), false, 'adding a book finishes the search too');
      assert.deepEqual((await books(page)).find(b => b.title === 'Galatea'), { title: 'Galatea', status: 'reading', currentPage: 42, rating: null, tags: ['Greek', 'short'] });
      assert.equal(await page.evaluate(() => document.querySelectorAll('#app[inert], #app [inert]').length), 0, 'the app is usable again');
      assert.deepEqual(errors, []);
      await context.close();
    },
    // One of yours opens, by touch and by keyboard.
    async () => {
      const { page, errors, context } = await open({ web: WEB, route: 'dashboard', width: 1440, height: 900 });
      await search(page);
      await page.keyboard.press('ArrowDown');
      assert.match(await page.locator('.search-result-item.focused').getAttribute('aria-label'), /^Circe by Madeline Miller, in your library, Want to read$/);
      await page.keyboard.press('Enter');
      await page.locator('#bookDetailsModal .book-details-title', { hasText: 'Circe' }).waitFor();
      assert.equal(await page.locator('#searchModal').isVisible(), false);
      assert.deepEqual(errors, []);
      await context.close();
    },
    // Nothing reachable: say so, offer a way on, and try again.
    async () => {
      const { page, errors, context, net } = await open({ web: WEB });
      net.fail = true;
      await page.evaluate(() => window.Search.open());
      await page.locator('#searchInput').fill('galatea');
      await page.getByRole('heading', { name: 'Couldn’t reach the book search' }).waitFor({ timeout: 20000 });
      net.fail = false;
      await page.getByRole('button', { name: 'Try again' }).click();
      await page.locator('#searchModal [data-add-book]').first().waitFor();
      await page.locator('#clearSearch').click();
      assert.equal(await page.locator('.search-result-item').count(), 0);
      assert.equal(await active(page), 'searchInput');
      assert.deepEqual(errors, []);
      await context.close();
    },
    // By hand: the cover writes itself, and the book goes where you said.
    async () => {
      const { page, errors, context } = await open({ web: WEB });
      await page.evaluate(() => window.Search.open());
      await page.locator('#searchManualEntry').click();
      await page.locator('#closeAddBook', { hasText: 'Search' }).waitFor();
      await page.locator('#manualTitleInput').fill('Letters from Lola');
      const cover = page.locator('#addBookModal .book-cover-placeholder');
      assert.equal(await cover.locator('.cover-title').textContent(), 'Letters from Lola');
      const wall = () => page.locator('#addBookModal').evaluate(el => getComputedStyle(el).getPropertyValue('--room-dark-wall'));
      const blank = await wall();
      await page.locator('#manualAuthorInput').fill('Rosa Santos');
      await page.waitForFunction(was => getComputedStyle(document.querySelector('#addBookModal')).getPropertyValue('--room-dark-wall') !== was, blank);
      assert.equal(await cover.locator('.cover-author').textContent(), 'Rosa Santos');
      assert.equal(await page.locator('#manualTitleInput').inputValue(), 'Letters from Lola', 'the form is left alone');
      await page.getByRole('button', { name: 'Cover, year and more' }).click();
      assert.equal(await active(page), 'manualCoverInput');
      await page.locator('#addBookModal .add-choice', { hasText: 'Finished' }).click();
      await page.getByRole('button', { name: 'Rate 4 out of 5' }).click();
      await page.locator('#addBookSubmit').click();
      await page.locator('#addBookModal').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#searchModal').isVisible(), false);
      assert.deepEqual((await books(page)).find(b => b.title === 'Letters from Lola'), { title: 'Letters from Lola', status: 'finished', currentPage: 0, rating: 4, tags: [] });
      assert.deepEqual(errors, []);
      await context.close();
    },
    // Your page: buttons, slider and field agree, and it can be finished.
    async () => {
      const { page, errors, context, ids } = await open({});
      const show = () => page.evaluate(id => window.Library.showProgressModal(id), ids.Piranesi);
      await show();
      const input = page.locator('#progressPageInput');
      const start = Number(await input.inputValue());
      await page.getByRole('button', { name: 'One page on' }).click();
      assert.equal(await input.inputValue(), String(start + 1));
      assert.equal(await page.locator('#progressPageRange').inputValue(), String(start + 1));
      assert.equal(await page.locator('#progressSave').textContent(), `Save page ${start + 1}`);
      await input.fill('');
      await page.locator('#progressSave').click();
      assert.equal(await page.locator('#progressPageInputError').textContent(), 'Type a page number to save it.');
      await input.fill('12');
      await page.keyboard.press('Enter');
      const mine = async () => (await books(page)).find(b => b.title === 'Piranesi');
      assert.equal((await mine()).currentPage, 12);
      await show();
      await page.getByRole('button', { name: 'Finished it' }).click();
      assert.equal((await mine()).status, 'finished');
      assert.deepEqual(errors, []);
      await context.close();
    },
    // Movement: the picked book sets off from its row, and everything comes to rest.
    ...[[390, 844], [1440, 900]].map(([width, height]) => async () => {
      const { page, errors, context } = await open({ web: WEB, motion: true, width, height, route: 'dashboard' });
      await search(page);
      await settled(page);
      const from = await row(page, 'Galatea').locator('.book-3d').boundingBox();
      const first = await page.evaluate(() => {
        [...document.querySelectorAll('#searchModal .search-result-item')].find(el => /Galatea/.test(el.textContent)).click();
        document.getAnimations().forEach(a => { a.pause(); a.currentTime = 0; });
        const { left, bottom, height: h } = document.querySelector('#addBookModal .book-3d').getBoundingClientRect();
        return { left, bottom, h };
      });
      assert.ok(Math.abs(first.bottom - (from.y + from.height)) < 4 && Math.abs(first.left - from.x) < 6, `the book sets off from its row, not ${JSON.stringify({ first, from })}`);
      await page.evaluate(() => document.getAnimations().forEach(a => a.play()));
      await settled(page);
      await page.locator('#addBookModal .add-choice', { hasText: 'Reading now' }).click();
      await settled(page);
      const box = selector => page.locator(selector).boundingBox();
      const [asks, button] = [await box('#pageProgressGroup'), await box('#addBookSubmit')];
      assert.ok(asks.y + asks.height <= button.y, 'the button makes room for the page');
      assert.deepEqual(errors, []);
      await context.close();
    }),
  ];
  await Promise.all(flows.map(flow => flow()));
});
