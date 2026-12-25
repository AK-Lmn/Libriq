// Privacy is said once where it matters: the sidebar line, the Settings "Privacy / Data" panel,
// the import pages and the pre-sign-in screen. Signed-in pages do not repeat it in their own
// footers and subtitles. These guards stop the repeats from creeping back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const REPEATS = [
  ['frontend/js/dashboard.js', /dashboard-privacy|Only you can see your library/],
  ['frontend/js/features/activity/activityLog.js', /private to your account/i],
  ['frontend/js/features/bookDetails/bookDetailsPage.js', /Private to your account|private to your account|book-details-privacy/],
  ['frontend/js/features/profile/profileSection.js', /Always private|Only you can see your profile|profile-footer/],
  ['frontend/js/features/quotes/quotesPage.js', /Only you can see them/],
  ['frontend/js/features/settings/settingsPage.js', /PRIVATE BY DESIGN/],
  ['frontend/js/features/session/sessionPage.js', /in a private space designed around books|Your library is private\. Sign in/],
];

for (const [file, pattern] of REPEATS) {
  test(`${file} does not repeat the privacy line`, async () => {
    assert.doesNotMatch(await read(file), pattern);
  });
}

test('the places that should say it still do', async () => {
  assert.match(await read('frontend/index.html'), /Your books\. Your space\./);
  assert.match(await read('frontend/js/features/settings/settingsPage.js'), /Privacy \/ Data/);
  assert.match(await read('frontend/js/features/session/sessionPage.js'), /Your library stays private and under your control/);
  assert.match(await read('frontend/js/features/kindleImport/kindleImportPage.js'), /kindle-import-privacy/);
});
