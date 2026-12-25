// Source guards for Home's design. The render itself is covered by home-view.test.js and
// scripts/test-home-browser.mjs; these keep the stylesheet from drifting back to the
// dashboard of panels it replaced.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('dashboard text is never below 12px', async () => {
  const css = await read('frontend/css/features/dashboard.css');
  const sizes = [
    ...[...css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map(m => ({ rule: m[0], px: Number(m[1]) })),
    ...[...css.matchAll(/font:\s*(?:(?:italic|\d{3})\s+)*(\d+(?:\.\d+)?)px/g)].map(m => ({ rule: m[0], px: Number(m[1]) })),
  ];
  assert.ok(sizes.length > 10, 'found the type sizes');
  const small = sizes.filter(s => s.px < 12);
  assert.deepEqual(small.map(s => s.rule), []);
});

test('the dashboard styles have no tracked uppercase, heavy weights or transition: all', async () => {
  const css = await read('frontend/css/features/dashboard.css');
  assert.doesNotMatch(css, /text-transform:\s*uppercase/);
  assert.doesNotMatch(css, /font-weight:\s*[6-9]00/);
  assert.doesNotMatch(css, /font:\s*(?:italic\s+)?[6-9]00\b/);
  assert.doesNotMatch(css, /transition:\s*all\b/);
  assert.doesNotMatch(css, /font:\s*italic/, 'no italic for emphasis');
});

test('Home is a room, not a stack of panels', async () => {
  const css = await read('frontend/css/features/dashboard.css');
  assert.doesNotMatch(css, /\.dashboard-(?:panel|poll|recent|compact|hero)|\.onboarding-/);
  assert.doesNotMatch(css, /backdrop-filter:\s*blur/);
  const js = await read('frontend/js/features/dashboard/homeView.js');
  assert.doesNotMatch(js, /class="[^"]*(?:panel-card|dashboard-panel|stat-card)/);
});

test('the sidebar section labels are sentence case, not tracked uppercase', async () => {
  const css = await read('frontend/css/sidebar.css');
  const rules = [...css.matchAll(/\.nav-section-label\s*\{[^}]*\}/g)].map(m => m[0]).join('\n');
  assert.ok(rules.length > 0);
  assert.doesNotMatch(rules, /text-transform:\s*uppercase/);
  assert.doesNotMatch(rules, /letter-spacing:\s*(?:0?\.0[2-9]|[1-9])/);
});
