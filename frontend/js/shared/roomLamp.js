// A new wall colour spreads out from the book it comes from, like a lamp being switched on. The
// wall keeps its old colour while a soft disc of the new one grows over it, then takes over.
// Growing one disc is cheap; easing the wall itself would restyle the whole page every frame.
import { motionAllowed } from '../motion.js';

const DISC = 400;   // px across before it grows; it has no detail, so it can be stretched
const SOLID = 0.78; // how much of its radius is the plain new colour (see .room-lamp in room.css)
export const SPREAD = 780;

let lamp = null;

// Call before painting. The old colour then stays up until spread() has covered it; `after` runs
// once the wall is the new one.
export function holdWall(doc, after = () => {}) {
  const win = doc.defaultView;
  const { body } = doc;
  settleWall();
  if (!body || !motionAllowed(win) || !win.getComputedStyle) return;
  const now = win.getComputedStyle(body);
  const mine = { body, win, after, host: null, timer: 0 };
  for (const name of ['--room-wall', '--room-glow']) body.style.setProperty(name, now.getPropertyValue(name));
  lamp = mine;
}

// `point` is where the light comes from, on the screen.
export function spread(main, point, delay = 0) {
  if (!lamp) return;
  const mine = lamp;
  const { body, win } = mine;
  mine.go = () => {
    if (lamp !== mine) return;
    if (!main.isConnected) return settleWall();
    const box = main.getBoundingClientRect();
    const [x, y] = [point.x - box.left, point.y];
    const far = Math.hypot(Math.max(x, box.width - x), Math.max(y, win.innerHeight - y));
    const host = main.ownerDocument.createElement('div');
    host.className = 'room-lamp';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = `left:${box.left}px;width:${box.width}px`;
    const disc = main.ownerDocument.createElement('i');
    disc.style.cssText = `left:${x - DISC / 2}px;top:${y - DISC / 2}px;width:${DISC}px;height:${DISC}px`;
    host.append(disc);
    main.dataset.lamp = 'true';
    main.prepend(host);
    mine.main = main;
    mine.host = host;
    // The glow behind the book fades up in its new colour. Easing the colour itself on <body>
    // would restyle every element each frame, which a slow phone can't keep up with.
    body.style.transition = 'none';
    body.style.removeProperty('--room-glow');
    main.querySelector('#homeStage')?.animate([{ opacity: 0.3 }, { opacity: 1 }], { id: 'lamp', duration: 420, easing: 'ease-out', pseudoElement: '::before' });
    disc.animate([{ transform: 'scale(0)' }, { transform: `scale(${(far / SOLID) * 2 / DISC})` }], { id: 'lamp', duration: SPREAD, easing: 'cubic-bezier(0.3, 0.1, 0.3, 1)', fill: 'forwards' });
    mine.timer = win.setTimeout(settleWall, SPREAD);
  };
  mine.timer = win.setTimeout(mine.go, delay);
}

// Someone doesn't want to wait for it.
export function hurryWall(delay = 0) {
  if (!lamp?.go || lamp.host) return;
  lamp.win.clearTimeout(lamp.timer);
  lamp.timer = lamp.win.setTimeout(lamp.go, delay);
}

// The wall is the new colour now, whatever was still going on.
export function settleWall() {
  if (!lamp) return;
  const { body, win, host, main, timer, after } = lamp;
  lamp = null;
  win.clearTimeout(timer);
  body.style.transition = 'none';
  body.style.removeProperty('--room-wall');
  body.style.removeProperty('--room-glow');
  void win.getComputedStyle(body).backgroundColor; // now, or it would ease there from the old one
  body.style.removeProperty('transition');
  host?.remove();
  if (main) delete main.dataset.lamp;
  after();
}

export const wallIsHeld = () => Boolean(lamp);

// After Home was drawn again: a disc that went with the old markup can't finish.
export function keepWall() {
  if (lamp?.host && !lamp.host.isConnected) settleWall();
}
