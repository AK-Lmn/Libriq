import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('the signed-out screen and the static home page lead with the shelf', () => {
  assert.match(read('frontend/js/features/session/sessionPage.js'), /session-subtitle">\s*Stand your books on a 3D shelf/);
  const intro = read('frontend/index.html').match(/<section class="seo-intro"[\s\S]*?<\/section>/)[0];
  assert.match(intro, /<h2>Your books on a 3D shelf<\/h2>[\s\S]*<h2>Bring your reading history/);
});

test('README describes the shelf and every local image in it exists', () => {
  const readme = read('README.md');
  assert.doesNotMatch(readme, /cedar|38 (passing|tests)|38%20passing/i);
  assert.match(readme, /3D shelf/);
  for (const [, file] of readme.matchAll(/!\[[^\]]*\]\((?!http)([^)]+)\)/g)) {
    assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), `missing ${file}`);
  }
});

test('the Goodreads pages lead with the shelf', () => {
  for (const page of ['goodreads-import', 'goodreads-alternative']) {
    const html = read(`frontend/${page}.html`);
    assert.equal(html.match(/<h2>([^<]+)<\/h2>/)[1], 'Your books on a 3D shelf', page);
  }
});
