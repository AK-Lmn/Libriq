import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pageHeader } from '../frontend/js/shared/pageHeader.js';

const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('pageHeader renders one h1, an optional subtitle and an optional aside', () => {
  const html = pageHeader({ title: 'Quotes', subtitle: 'Saved passages', aside: '<button>Add</button>' });
  assert.match(html, /^<header class="page-header">/);
  assert.equal(html.match(/<h1 class="page-title">Quotes<\/h1>/g).length, 1);
  assert.match(html, /<p class="page-subtitle">Saved passages<\/p>/);
  assert.match(html, /<\/div><button>Add<\/button><\/header>$/);
  assert.doesNotMatch(pageHeader({ title: 'Goals' }), /page-subtitle/);
});

test('pageHeader keeps page-specific hooks for layout and scripts', () => {
  const html = pageHeader({ title: 'Reading', className: 'status-header', headingClass: 'status-heading', afterTitle: '<span class="note">DNF</span>' });
  assert.match(html, /<header class="page-header status-header"><div class="page-heading status-heading"><h1 class="page-title">Reading<\/h1><span class="note">DNF<\/span>/);
});

// Every signed-in page opens with the shared header and no label above the
// title, so headers look and read the same from page to page.
test('app pages use the shared header and no eyebrow label', async () => {
  const pages = [
    'frontend/js/dashboard.js',
    'frontend/js/features/recommendations/recommendationsPage.js',
    'frontend/js/features/library/libraryPage.js',
    'frontend/js/features/library/libraryShelvesPage.js',
    'frontend/js/features/statistics/statisticsPage.js',
    'frontend/js/features/activity/activityPage.js',
    'frontend/js/features/goals/goalsPage.js',
    'frontend/js/features/quotes/quotesPage.js',
    'frontend/js/features/settings/settingsPage.js',
    'frontend/js/features/profile/profilePage.js',
  ];
  for (const file of pages) {
    const source = await read(file);
    assert.match(source, /pageHeader\(\{/, `${file} uses pageHeader`);
    assert.doesNotMatch(source, /class="[^"]*eyebrow[^"]*"/, `${file} has no eyebrow`);
  }
  assert.doesNotMatch(await read('frontend/js/features/help/helpPage.js'), /help-eyebrow/);
});

// One frame around every page: the same width, side gutter and top padding, set in one
// place. Pages used to pick their own (a 528px centred column on Goals, 64px gutters on
// Library, 40px on Profile), so the title jumped around when you moved between them.
test('one page frame sets the width, gutter and top padding of every page', async () => {
  const css = await read('frontend/css/components/page-header.css');
  assert.match(css, /--page-gutter:/);
  assert.match(css, /--page-top:/);
  assert.match(css, /--page-max:/);
  for (const id of ['dashboardPage', 'libraryPage', 'statusPage', 'statsPage', 'activityPage', 'goalsPage', 'quotesPage', 'settingsPage', 'profilePage', 'helpPage', 'recommendationsPage']) {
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

test('Dashboard and Recommendations no longer draw their own title block', async () => {
  const dashboard = await read('frontend/js/dashboard.js');
  assert.doesNotMatch(dashboard, /dashboard-topbar|dashboard-hero-shell|greeting-title/);
  const css = await read('frontend/css/features/dashboard.css');
  assert.doesNotMatch(css, /dashboard-topbar|dashboard-hero-shell|greeting-title|\.dashboard-page \{/);
  const recs = await read('frontend/js/features/recommendations/recommendationsPage.js');
  assert.doesNotMatch(recs, /discover-title|discover-state-row|discover-introduction/);
});

test('Goals is left aligned like the other pages, with a 480px form', async () => {
  const css = await read('frontend/css/features/goals.css');
  assert.doesNotMatch(css, /max-width:\s*528px/, 'the page itself is not a 528px column');
  assert.doesNotMatch(css, /\.page-header\s*\{[^}]*text-align:\s*center/);
  assert.match(css, /\.goal-widget\s*\{[^}]*max-width:\s*480px/s);
});
