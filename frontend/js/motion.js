// Page-entry motion. Navigating to a page marks it `.is-entering` for a moment; the CSS in
// animations.css hangs the fade, the card stagger and the progress fills off that class, so a
// re-render (typing in a filter, toggling a favourite) never replays them. Whole-number stat
// values count up from zero here because CSS cannot.
// Nothing runs under prefers-reduced-motion or automation (navigator.webdriver), so tests and
// people who asked for less motion get the final state straight away.

const ENTER_MS = 900;
const COUNT_MS = 700;
const COUNT_MAX = 100000;
const COUNT_SELECTOR = '.stat-card-value, .recap-metric strong, .profile-stat-value';

export function parseCountable(text) {
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)$/.exec(String(text ?? '').trim());
  return match ? Number(match[1].replace(/,/g, '')) : null;
}

export function formatCount(value, template) {
  return /,/.test(String(template)) ? Math.round(value).toLocaleString('en-US') : String(Math.round(value));
}

export function easeOutExpo(t) {
  return t >= 1 ? 1 : 1 - 2 ** (-10 * t);
}

export function motionAllowed(win = globalThis) {
  if (!win || !win.document) return false;
  if (win.navigator?.webdriver) return false;
  return !win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function countUp(el, win = globalThis) {
  const target = parseCountable(el.textContent);
  if (target === null || target < 2 || target > COUNT_MAX || el.children.length) return false;
  const finalText = el.textContent;
  const start = win.performance.now();
  const step = now => {
    const t = Math.min(1, (now - start) / COUNT_MS);
    el.textContent = t >= 1 ? finalText : formatCount(target * easeOutExpo(t), finalText);
    if (t < 1) win.requestAnimationFrame(step);
  };
  el.textContent = formatCount(0, finalText);
  win.requestAnimationFrame(step);
  return true;
}

export function enterPage(root, win = globalThis) {
  if (!root || !motionAllowed(win)) return false;
  const page = root.querySelector(':scope > .page');
  if (!page) return false;
  page.classList.add('is-entering');
  win.setTimeout(() => page.classList.remove('is-entering'), ENTER_MS);
  page.querySelectorAll(COUNT_SELECTOR).forEach(el => countUp(el, win));
  return true;
}

export const Motion = { enterPage, countUp, motionAllowed, parseCountable, formatCount, easeOutExpo };
