// Small copy rules from the UI audit, kept as source guards so they stay fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('counts are plain numbers: the sidebar says 2, so a shelf must not say 02', async () => {
  for (const file of ['frontend/js/features/library/libraryShelvesPage.js', 'frontend/js/features/recommendations/recommendationsPage.js']) {
    assert.doesNotMatch(await read(file), /padStart\(2/, `${file} pads a count with a zero`);
  }
});

test('the profile does not label the account private: every account is, and nothing is shared', async () => {
  const source = await read('frontend/js/features/profile/profilePage.js');
  assert.doesNotMatch(source, /Private account|profile-private/);
});
