import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

// Every page is drawn as furniture in the same room, so each one opens with the same
// kind of heading and no label above the title.
test('app pages open with the room heading and no eyebrow label', async () => {
  for (const file of ['quotes/quotesPage.js', 'settings/settingsView.js', 'recommendations/recommendationsPage.js', 'help/helpPage.js']) {
    const source = await read(`frontend/js/features/${file}`);
    assert.match(source, /<header class="shelf-head/, `${file} opens with the room heading`);
    assert.doesNotMatch(source, /class="[^"]*eyebrow[^"]*"|class="page-header/, `${file} has no eyebrow or old header`);
  }
});

// One frame around every page: the same width, side gutter and top padding, set in one
// place. Pages used to pick their own (a 528px centred column on Goals, 64px gutters on
// Library, 40px on Profile), so the title jumped around when you moved between them.
test('one page frame sets the width, gutter and top padding of every page', async () => {
  const css = await read('frontend/css/components/page-header.css');
  assert.match(css, /--page-gutter:/);
  assert.match(css, /--page-top:/);
  assert.match(css, /--page-max:/);
  for (const id of ['dashboardPage', 'libraryPage', 'statsPage', 'quotesPage', 'settingsPage', 'helpPage', 'recommendationsPage']) {
    assert.match(css, new RegExp(`#${id}\\b`), `${id} is in the page frame`);
  }
  assert.match(css, /max-width:\s*var\(--page-max\)/);
  assert.match(css, /padding:\s*var\(--page-top\)\s+var\(--page-gutter\)/);
});

test('the shell no longer varies by route: one top bar height, and the page owns the top padding', async () => {
  const chrome = await read('frontend/css/navigation-chrome.css');
  assert.doesNotMatch(chrome, /--topbar-height:\s*(?:72|76)px/, 'the mobile top bar is the same height on every page');
  assert.doesNotMatch(chrome, /data-route="[a-z]+"\]\s*\.main-content\s*\{\s*padding-top/, 'no route zeroes the main padding');
  const base = await read('frontend/css/base.css');
  const rules = [...base.matchAll(/\.main-content\s*\{[^}]*\}/g)].map(m => m[0]);
  assert.ok(rules.length > 0);
  assert.ok(rules.every(rule => !/padding-top:\s*var\(--space-[24]\)/.test(rule)), 'main has no top padding of its own');
});
