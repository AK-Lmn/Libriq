// Turning a 3D book by hand: drag it, or use the arrow keys on it as a slider.
// Positive angles bring the spine toward the viewer, negative ones the page edge.
import { readFraction } from './book3d.js';

export const TURN_REST = -22; // degrees; matches the fluid book's resting angle in book-3d.css
const TURN_MIN = -180;
const TURN_MAX = 180;
const STEP = 15;
const PAGE_STEP = 45;
const DEGREES_PER_PIXEL = 0.5;

export function clampTurn(angle) {
  const value = Number(angle);
  if (!Number.isFinite(value)) return TURN_REST;
  return Math.min(TURN_MAX, Math.max(TURN_MIN, value));
}

// The new angle for a key press, or null when the key is not one of ours.
export function turnByKey(angle, key) {
  const steps = { ArrowRight: STEP, ArrowUp: STEP, ArrowLeft: -STEP, ArrowDown: -STEP, PageUp: PAGE_STEP, PageDown: -PAGE_STEP };
  if (key === 'Home') return TURN_REST;
  if (!(key in steps)) return null;
  return clampTurn(angle + steps[key]);
}

export function turnFromDrag(startAngle, dx) {
  return clampTurn(startAngle + dx * DEGREES_PER_PIXEL);
}

export function faceShown(angle) {
  const a = clampTurn(angle);
  if (Math.abs(a) >= 135) return 'back cover';
  if (a >= 45) return 'spine';
  if (a <= -45) return 'page edge';
  return 'cover';
}

export function turnValueText(angle, book) {
  const face = faceShown(angle);
  if (face !== 'page edge') return `Showing the ${face}`;
  const read = Math.round(readFraction(book) * 100);
  return `Showing the page edge, ${read > 0 ? `${read}% read` : 'not started'}`;
}

// Wires a slider element that contains a .book-3d. Returns a function that removes the listeners.
export function bindBookTurn(control, book, { initial = TURN_REST } = {}) {
  const book3d = control?.querySelector?.('.book-3d');
  if (!book3d) return () => {};
  let angle = clampTurn(initial);
  let drag = null;

  const apply = next => {
    angle = clampTurn(next);
    book3d.style.setProperty('--b3d-angle', `${angle}deg`);
    control.setAttribute('aria-valuenow', String(Math.round(angle)));
    control.setAttribute('aria-valuetext', turnValueText(angle, book));
  };

  const onKeyDown = event => {
    const next = turnByKey(angle, event.key);
    if (next === null) return;
    event.preventDefault();
    apply(next);
  };
  const onPointerDown = event => {
    if (event.button !== undefined && event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, start: angle };
    control.setPointerCapture?.(event.pointerId);
    control.classList.add('is-turning');
  };
  const onPointerMove = event => {
    if (!drag || event.pointerId !== drag.id) return;
    apply(turnFromDrag(drag.start, event.clientX - drag.x));
  };
  const onPointerEnd = event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    control.classList.remove('is-turning');
  };

  apply(angle);
  control.addEventListener('keydown', onKeyDown);
  control.addEventListener('pointerdown', onPointerDown);
  control.addEventListener('pointermove', onPointerMove);
  control.addEventListener('pointerup', onPointerEnd);
  control.addEventListener('pointercancel', onPointerEnd);
  return () => {
    control.removeEventListener('keydown', onKeyDown);
    control.removeEventListener('pointerdown', onPointerDown);
    control.removeEventListener('pointermove', onPointerMove);
    control.removeEventListener('pointerup', onPointerEnd);
    control.removeEventListener('pointercancel', onPointerEnd);
  };
}
