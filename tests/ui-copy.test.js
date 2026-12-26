// Small copy rules from the UI audit, kept as source guards so they stay fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('counts are plain numbers: the sidebar says 2, so a shelf must not say 02', async () => {
  for (const file of ['frontend/js/features/library/bookcaseView.js', 'frontend/js/features/recommendations/recommendationsPage.js']) {
    assert.doesNotMatch(await read(file), /padStart\(2/, `${file} pads a count with a zero`);
  }
});

test('the profile does not label the account private: every account is, and nothing is shared', async () => {
  const source = await read('frontend/js/features/profile/profileSection.js');
  assert.doesNotMatch(source, /Private account|profile-private/);
});

test('messages say what happened in plain words', async () => {
  const jargon = /seamless|payload could|local data|cloud-only|safely\b|Saved locally|populated|Parsing|valid book records|read-only preview|sync conflicts|for this build|data rows|Local JSON|local JSON/i;
  for (const file of ['services/releaseNotes', 'features/settings/accountData', 'cloudBackup', 'sync', 'features/goodreadsImport/goodreadsImportPage', 'features/kindleImport/kindleImportPage', 'services/goodreadsCsvParser', 'features/session/sessionPage']) {
    const source = (await read(`frontend/js/${file}.js`)).replace(/^\s*(\/\/|\*).*$/gm, '').replace(/console\.\w+\(.*$/gm, '');
    const said = [...source.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|>([^<>{}\n]+)</g)].map(match => match[1] ?? match[2] ?? match[3]).filter(text => /^[A-Z\s].*[a-z] [a-z]/.test(text));
    assert.deepEqual(said.filter(text => jargon.test(text)), [], file);
  }
});

test('the tagline is the same wherever a link to LibriQ is shown', async () => {
  const tagline = 'A shelf for every book you read';
  const home = await read('frontend/index.html');
  for (const tag of ['og:description', 'og:image:alt', 'twitter:description']) assert.match(home, new RegExp(`"${tag}" content="[^"]*${tagline}`), tag);
  assert.match((await read('scripts/make-share-image.mjs')).replaceAll('<br>', ' '), new RegExp(tagline));
  assert.match(await read('frontend/js/features/session/sessionView.js'), new RegExp(tagline));
});
