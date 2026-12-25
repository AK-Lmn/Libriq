// Page-entry motion. Navigating to a page marks it `.is-entering` for a moment; the CSS in
// animations.css and insights.css hang the entry off that class, so a re-render (typing in a
// filter, toggling a favourite) never replays it.
// Nothing runs under prefers-reduced-motion or automation (navigator.webdriver), so tests and
// people who asked for less motion get the final state straight away.

const ENTER_MS = 900;

export function motionAllowed(win = globalThis) {
  if (!win || !win.document) return false;
  if (win.navigator?.webdriver) return false;
  return !win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function enterPage(root, win = globalThis) {
  if (!root || !motionAllowed(win)) return false;
  const page = root.querySelector(':scope > .page');
  if (!page) return false;
  page.classList.add('is-entering');
  win.setTimeout(() => page.classList.remove('is-entering'), ENTER_MS);
  return true;
}

export const Motion = { enterPage, motionAllowed };
