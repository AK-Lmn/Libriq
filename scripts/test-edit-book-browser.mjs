// Editing a book you have: the form opens over Book details, saves only what changed, and
// closing it gives the page behind back. A book can be set aside and picked up again.
import assert from 'node:assert/strict';
import { BOOKS, withPhone } from './library-phone-fixture.mjs';

// With a description, so the app doesn't look one up and write to the book meanwhile.
const books = BOOKS.map(b => ({ ...b, description: 'A house with many halls.' }));
const book = (page, id) => page.evaluate(id => window.LibriqStorage.getBookById(id), id);
const active = page => page.evaluate(() => document.activeElement?.id);
// The dialog gives focus back a frame after it closes.
const focusBack = page => page.waitForFunction(() => document.activeElement?.id === 'editBookBtn');
const wall = (page, id) => page.evaluate(id => document.getElementById(id).style.getPropertyValue('--room-dark-wall'), id);
const bar = page => page.evaluate(() => document.querySelector('meta[name="theme-color"]').content);
const show = async (page, id) => {
  await page.evaluate(id => window.Library.showDetailsModal(id), id);
  await page.locator('#editBookBtn').waitFor();
};

await withPhone('test-edit-book-browser', async open => {
  const flows = [
    // Going back changes nothing, and a note being written survives.
    async () => {
      const { page, errors, context, ids } = await open({ books });
      await show(page, ids.Piranesi);
      const before = await book(page, ids.Piranesi);
      await page.locator('#bookNotesTextarea').fill('The statues!');
      const color = await bar(page);
      await page.locator('#editBookBtn').click();
      await page.locator('#closeAddBook', { hasText: 'Book' }).waitFor();
      assert.equal(await active(page), 'manualTitleInput');
      assert.equal(await page.locator('#bookDetailsModal').evaluate(el => el.inert), true, 'the page behind waits');
      assert.ok(await page.evaluate(() => document.elementFromPoint(195, 500).closest('#addBookModal')), 'the form is on top');
      await page.locator('#manualTitleInput').fill('Something else');
      await page.keyboard.press('Escape');
      await page.locator('#addBookModal').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#bookDetailsModal').isVisible(), true);
      await focusBack(page);
      assert.equal(await bar(page), color, 'the status bar is the book’s again');
      assert.equal(await page.locator('#bookNotesTextarea').inputValue(), 'The statues!');
      assert.equal((await book(page, ids.Piranesi)).title, before.title);
      await page.locator('#editBookBtn').click();
      await page.getByRole('button', { name: 'Save changes' }).click();
      await page.locator('#addBookModal').waitFor({ state: 'hidden' });
      assert.equal((await book(page, ids.Piranesi)).updatedAt, before.updatedAt, 'saving an untouched form writes nothing');
      assert.deepEqual(errors, []);
      await context.close();
    },
    // Mistakes are pointed at, then the page behind shows the new details, and so does the note.
    async () => {
      const { page, errors, context, ids } = await open({ books, width: 1440, height: 900 });
      await show(page, ids.Piranesi);
      const color = await wall(page, 'bookDetailsModal');
      await page.locator('#bookNotesTextarea').fill('The statues!');
      await page.locator('#editBookBtn').click();
      await page.locator('#manualPageCountInput').fill('50');
      await page.getByRole('button', { name: 'Save changes' }).click();
      assert.match(await page.locator('#currentPageInputError').textContent(), /cannot exceed page count \(50\)/);
      await page.locator('#manualPageCountInput').fill('245');
      await page.getByRole('button', { name: 'Cover, year and more' }).click();
      await page.locator('#manualCoverInput').fill('');
      await page.locator('#manualYearInput').fill('2020');
      await page.locator('#manualTitleInput').fill('Piranesi, again');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await page.locator('#addBookModal').waitFor({ state: 'hidden' });
      await page.locator('#bookDetailsModal .book-details-title', { hasText: 'Piranesi, again' }).waitFor();
      assert.match(await page.locator('.book-details-progress').textContent(), /Page 82 of 245/);
      await focusBack(page);
      assert.equal(await page.locator('#bookNotesTextarea').inputValue(), 'The statues!');
      assert.notEqual(await wall(page, 'bookDetailsModal'), color, 'the wall follows the new cover');
      const saved = await book(page, ids.Piranesi);
      assert.deepEqual([saved.title, saved.pageCount, saved.publishYear, saved.coverUrl, saved.currentPage, saved.notes], ['Piranesi, again', 245, 2020, null, 82, 'The statues!']);
      assert.equal(await page.locator('#libraryPage').getByText('Piranesi, again').count() > 0, true, 'the shelf behind has the new title');
      assert.deepEqual(errors, []);
      await context.close();
    },
    // The wrong shelf, put right; then set aside and picked up again.
    async () => {
      const { page, errors, context, ids } = await open({ books, motion: true });
      const id = ids['Project Hail Mary'];
      await show(page, id);
      await page.locator('#editBookBtn').click();
      await page.locator('#finishedInput').waitFor();
      await page.locator('#addBookModal .add-choice', { hasText: 'Reading now' }).click();
      await page.locator('#finishedGroup').waitFor({ state: 'hidden' });
      await page.locator('#currentPageInput').fill('90');
      await page.locator('#startedInput').fill('2025-03-04');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await page.locator('#bookDetailsSetAsideBtn').click();
      await page.getByRole('button', { name: 'Pick it up again' }).waitFor();
      assert.equal(await page.locator('#bookDetailsModal .book-details-shelf span').textContent(), 'Set aside');
      assert.equal((await book(page, id)).status, 'dnf');
      await page.getByRole('button', { name: 'Pick it up again' }).click();
      await page.locator('#bookDetailsSetAsideBtn').waitFor();
      const saved = await book(page, id);
      assert.deepEqual([saved.status, saved.currentPage, saved.dateFinished], ['reading', 90, null]);
      assert.equal(new Date(saved.dateStarted).getFullYear(), 2025, 'picking it up again keeps the day you started');
      assert.deepEqual(errors, []);
      await context.close();
    },
    // A description emptied on purpose is not looked up again, unless you ask.
    async () => {
      const { page, errors, context, ids } = await open({ books });
      const id = ids.Piranesi;
      await show(page, id);
      await page.locator('#editBookBtn').click();
      await page.getByRole('button', { name: 'Cover, year and more' }).click();
      await page.locator('#manualDescriptionInput').fill('');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await page.locator('#addBookModal').waitFor({ state: 'hidden' });
      const asked = [];
      page.on('request', request => { if (/wikipedia|openlibrary\.org\/(search|works)|api\/|googleapis/.test(request.url())) asked.push(request.url()); });
      await page.evaluate(() => window.Library.closeDetailsModal());
      await show(page, id);
      await page.waitForTimeout(1500);
      assert.deepEqual(asked, []);
      assert.equal((await book(page, id)).description, null);
      await page.getByRole('button', { name: 'Look up details again' }).click();
      await page.waitForTimeout(500);
      assert.ok(asked.length > 0, 'asking for it still looks it up');
      assert.deepEqual(errors, []);
      await context.close();
    },
  ];
  await Promise.all(flows.map(flow => flow()));
});
