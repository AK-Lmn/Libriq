// The front book on Home turns a little towards the mouse, or with the finger that drags it.
// It follows on a spring, so it feels like something with weight, and nothing runs once it rests.
import { motionAllowed } from '../../motion.js';

const NEAR = 260; // px from the middle of the book: inside this it follows fully
const FAR = 520;  // outside this it doesn't
const REACH = 170;
const FINGER = 105;
const PULL = 130;
const DRAG = 20;
const STEP = 8;

export const REST_POSE = { x: -3, y: -24 }; // the angles in dashboard.css

const limit = value => Math.max(-1, Math.min(1, value));

export function reachFor(pointer, middle) {
  const [dx, dy] = [pointer.x - middle.x, pointer.y - middle.y];
  const near = Math.max(0, Math.min(1, (FAR - Math.hypot(dx, dy)) / (FAR - NEAR)));
  return near ? { x: near * limit(dx / REACH), y: near * limit(dy / REACH) } : { x: 0, y: 0 };
}

// It faces you more as soon as it notices you, then leans to your side.
export function poseFor({ x, y }) {
  const noticed = Math.min(1, Math.hypot(x, y) * 2);
  return { x: REST_POSE.x - y * 7, y: REST_POSE.y + noticed * 10 + x * 22 };
}

export function follow(now, to, ms) {
  let { x, y, vx, vy } = now;
  for (let left = Math.min(ms, 64); left > 0; left -= STEP) {
    const h = Math.min(left, STEP) / 1000;
    vx += ((to.x - x) * PULL - vx * DRAG) * h;
    vy += ((to.y - y) * PULL - vy * DRAG) * h;
    x += vx * h;
    y += vy * h;
  }
  const still = Math.hypot(to.x - x, to.y - y) < 0.002 && Math.hypot(vx, vy) < 0.02;
  return still ? { x: to.x, y: to.y, vx: 0, vy: 0, still } : { x, y, vx, vy, still };
}

export function mountTilt(page, stage, win) {
  if (!page || !stage || !motionAllowed(win)) return () => {};
  let book = null;  // the element that is turned now
  let now = { x: 0, y: 0, vx: 0, vy: 0 };
  let pointer = null;
  let finger = null; // { id, x, dx }
  let frame = 0;
  let last = 0;

  const letGo = () => {
    for (const name of ['transition', 'transform', '--shine', '--shine-x', '--shine-y']) book?.style.removeProperty(name);
    book = null;
    now = { x: 0, y: 0, vx: 0, vy: 0 };
  };
  const target = place => {
    if (finger) return { x: limit(finger.dx / FINGER), y: 0 };
    if (!pointer) return { x: 0, y: 0 };
    const box = place.getBoundingClientRect();
    return reachFor(pointer, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };
  const draw = time => {
    frame = 0;
    const place = stage.querySelector('.home-book[data-place="front"]');
    const front = place?.querySelector('.book-3d-object') || null;
    if (front !== book) { letGo(); book = front; }
    // A book that is being moved by something else is left to it.
    if (!book || page.dataset.scene) { letGo(); last = 0; return; }
    const to = target(place);
    now = follow(now, to, last ? time - last : 16);
    last = time;
    if (now.still && !to.x && !to.y) { letGo(); last = 0; return; }
    const pose = poseFor(now);
    book.style.transition = 'none';
    book.style.transform = `rotateX(${pose.x.toFixed(2)}deg) rotateY(${pose.y.toFixed(2)}deg)`;
    book.style.setProperty('--shine', Math.min(1, Math.hypot(now.x, now.y) * 1.6).toFixed(3));
    book.style.setProperty('--shine-x', `${(now.x * 40).toFixed(1)}%`);
    book.style.setProperty('--shine-y', `${(now.y * 30).toFixed(1)}%`);
    if (now.still) last = 0;
    else wake();
  };
  function wake() { frame ||= win.requestAnimationFrame(draw); }

  const onMove = event => {
    if (finger) {
      if (event.pointerId !== finger.id) return;
      finger.dx = event.clientX - finger.x;
    } else if (event.pointerType === 'mouse') pointer = { x: event.clientX, y: event.clientY };
    else return;
    wake();
  };
  const onDown = event => {
    if (event.pointerType === 'mouse' || finger) return;
    finger = { id: event.pointerId, x: event.clientX, dx: 0 };
  };
  const onUp = event => {
    if (event.pointerId !== finger?.id) return;
    finger = null;
    wake();
  };
  const onLeave = event => {
    if (event.pointerType !== 'mouse') return;
    pointer = null;
    wake();
  };
  const listeners = [[page, 'pointermove', onMove], [page, 'pointerleave', onLeave], [stage, 'pointerdown', onDown], [win, 'pointerup', onUp], [win, 'pointercancel', onUp]];
  listeners.forEach(([el, type, listener]) => el.addEventListener(type, listener, { passive: true }));
  return () => {
    listeners.forEach(([el, type, listener]) => el.removeEventListener(type, listener));
    if (frame) win.cancelAnimationFrame(frame);
    letGo();
  };
}
