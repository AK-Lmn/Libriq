// Sets the wall colours a cover gives, for both themes. A theme switch only picks the other set
// (see the top of css/features/dashboard.css).
import { roomColors } from './roomColor.js';

export function paintWalls(style, rgb) {
  if (!style?.setProperty) return;
  for (const theme of ['dark', 'light']) {
    for (const [name, value] of Object.entries(roomColors(rgb, theme))) style.setProperty(`--room-${theme}-${name.toLowerCase()}`, value);
  }
}

export const wallColor = (el, doc) => el?.style?.getPropertyValue?.(`--room-${doc.documentElement?.dataset?.theme === 'light' ? 'light' : 'dark'}-wall`);

// The phone's status bar follows whatever is on top. While Book details covers the page, the
// page's colour waits here and comes back when it closes.
let waiting = null;
const bar = doc => doc.querySelector?.('meta[name="theme-color"]');

export function setStatusBar(doc, color) {
  if (!color) return;
  if (waiting === null) bar(doc)?.setAttribute('content', color);
  else waiting = color;
}

export function coverStatusBar(doc, color) {
  if (!color) return;
  waiting ??= bar(doc)?.getAttribute('content') ?? null;
  bar(doc)?.setAttribute('content', color);
}

export function uncoverStatusBar(doc) {
  if (waiting !== null) bar(doc)?.setAttribute('content', waiting);
  waiting = null;
}
