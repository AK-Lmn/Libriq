// Back returns to the last page where the reader was on it, and closes a dialog before it leaves a page.
import assert from 'node:assert/strict';
import { withPhone } from './library-phone-fixture.mjs';

await withPhone('back-button', async open => {
  const { page, ids, errors } = await open({ route: 'dashboard' });
  const at = () => page.evaluate(() => window.LibriqNavigation.currentPage);
  const y = () => page.evaluate(() => Math.round(window.scrollY));
  const tab = async name => { await page.locator(`.mobile-bottom-item[data-tab="${name}"], .mobile-bottom-item[data-page="${name}"]`).first().click(); await page.waitForFunction(n => window.LibriqNavigation.currentPage === n, name); };
  const back = async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(250); };
  const dialogs = () => page.locator('[role="dialog"]:visible, dialog[open]').count();

  await tab('stats');
  await page.evaluate(() => window.scrollTo(0, 500));
  await tab('settings');
  assert.equal(await y(), 0, 'a page opens at its top');
  await back();
  assert.equal(await at(), 'stats');
  assert.ok(Math.abs(await y() - 500) < 3, 'and Back is where you left off');

  await tab('library');
  await page.evaluate(id => window.Library.showDetailsModal(id), ids.Pachinko);
  await page.locator('#bookDetailsModal').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: /Remove book/ }).click();
  await page.locator('#actionConfirmationModal').waitFor({ state: 'visible' });
  await back();
  assert.equal(await page.locator('#actionConfirmationModal').isVisible(), false, 'Back closes the question');
  assert.equal(await page.locator('#bookDetailsModal').isVisible(), true, 'but not the book under it');
  await back();
  assert.equal(await dialogs(), 0, 'then the book');
  assert.equal(await at(), 'library');

  await page.getByRole('button', { name: 'Arrange' }).click();
  await back();
  assert.equal(await dialogs(), 0, 'the arrange sheet too');
  assert.equal(await at(), 'library');

  await page.evaluate(() => window.Search.open());
  await page.keyboard.press('Escape');
  await back();
  assert.equal(await at(), 'stats', 'a dialog closed by hand costs no extra press');
  await page.evaluate(() => history.forward());
  await page.waitForTimeout(250);
  assert.equal(await at(), 'library', 'Forward works');
  assert.deepEqual(errors, []);
});
