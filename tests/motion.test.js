// Motion helpers and the source rules behind them. The behaviour in a real page (entry class
// on navigation, books settling, reduced motion) is checked by scripts/test-motion-browser.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { motionAllowed, enterPage } from '../frontend/js/motion.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('motion is off for reduced-motion users and for automation', () => {
  const win = (reduced, webdriver) => ({ document: {}, navigator: { webdriver }, matchMedia: () => ({ matches: reduced }) });
  assert.equal(motionAllowed(win(false, false)), true);
  assert.equal(motionAllowed(win(true, false)), false);
  assert.equal(motionAllowed(win(false, true)), false);
  assert.equal(enterPage({ querySelector: () => { throw new Error('should not touch the page'); } }, win(true, false)), false);
});

test('the entry animations hang off .is-entering, never off every page render', async () => {
  const css = await read('frontend/css/animations.css');
  assert.match(css, /\.page\.is-entering\s*\{[^}]*pageFadeIn/);
  assert.match(css, /\.page\.is-entering \.progress-fill\s*\{[^}]*fillGrow/s);
  assert.match(css, /@keyframes fillGrow\s*\{\s*from \{ transform: scaleX\(0\)/);
  const base = await read('frontend/css/base.css');
  assert.doesNotMatch(base.match(/\.page\s*\{[^}]*\}/)?.[0] || '', /animation/, '.page must not animate on every re-render');
});

test('the stagger is capped so a full shelf never makes people wait', async () => {
  const css = await read('frontend/css/features/insights.css');
  const [, length, cap, step] = /\.insights\.is-entering \.ins-spine \{ animation: ins-stand (\d+)ms[^}]*min\(var\(--i\), (\d+)\) \* (\d+)ms/.exec(css).map(Number);
  assert.ok(cap * step + length <= 800, 'the last book should stand within 800ms of navigation');
});

test('navigation starts the entry only when the route changes', async () => {
  const nav = await read('frontend/js/navigation.js');
  assert.match(nav, /if \(_hasNavigated && previousRoute !== name\) Motion\.enterPage\(root\)/);
});
