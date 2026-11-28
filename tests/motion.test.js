// Motion helpers and the source rules behind them. The behaviour in a real page (entry class
// on navigation, stagger, count-up, reduced motion) is checked by scripts/test-motion-browser.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCountable, formatCount, easeOutExpo, motionAllowed, enterPage } from '../frontend/js/motion.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('only whole numbers count up', () => {
  assert.equal(parseCountable('42'), 42);
  assert.equal(parseCountable(' 1,204 '), 1204);
  for (const text of ['3/12', '4.5', '12 pages', '—', '', null, '1,20']) assert.equal(parseCountable(text), null, String(text));
});

test('count formatting keeps the thousands separator of the final text', () => {
  assert.equal(formatCount(0, '1,204'), '0');
  assert.equal(formatCount(1203.6, '1,204'), '1,204');
  assert.equal(formatCount(7.4, '12'), '7');
});

test('easing starts at 0, ends at 1 and never overshoots', () => {
  assert.equal(easeOutExpo(0), 0);
  assert.equal(easeOutExpo(1), 1);
  for (let t = 0; t <= 1; t += 0.05) assert.ok(easeOutExpo(t) >= 0 && easeOutExpo(t) <= 1);
});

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
  assert.match(css, /\.page\.is-entering \.books-grid > \.book-card:nth-child\(-n \+ 12\)/);
  assert.match(css, /\.page\.is-entering \.progress-fill\s*\{[^}]*fillGrow/s);
  assert.match(css, /@keyframes fillGrow\s*\{\s*from \{ transform: scaleX\(0\)/);
  const base = await read('frontend/css/base.css');
  assert.doesNotMatch(base.match(/\.page\s*\{[^}]*\}/)?.[0] || '', /animation/, '.page must not animate on every re-render');
});

test('the stagger is capped so a long list never makes people wait', async () => {
  const css = await read('frontend/css/animations.css');
  const delays = [...css.matchAll(/\.books-grid > \.book-card:nth-child\((\d+)\) \{ animation-delay: (\d+)ms/g)].map(m => Number(m[2]));
  assert.equal(delays.length, 12);
  assert.ok(Math.max(...delays) + 350 <= 800, 'last card should finish within 800ms of navigation');
});

test('navigation starts the entry only when the route changes', async () => {
  const nav = await read('frontend/js/navigation.js');
  assert.match(nav, /if \(_hasNavigated && previousRoute !== name\) Motion\.enterPage\(root\)/);
});
