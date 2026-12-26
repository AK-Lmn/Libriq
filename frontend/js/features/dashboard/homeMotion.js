// The four moments on Home that move: a book comes off the shelf (pull), its pages turn when
// you save (turn), it drops into the shelf (shelve), and a new one lands (land).
// Home already shows the end state when a scene starts; a scene only plays the way there, and
// leaves nothing behind. Home also redraws while one runs (a sync, a late cover), so the scene
// is remembered with its start time and the new markup picks it up where it was.
import { Storage } from '../../storage.js';
import { Utils } from '../../utils.js';
import { motionAllowed } from '../../motion.js';

const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const IN_OUT = 'cubic-bezier(0.65, 0, 0.35, 1)';
const FALL = 'cubic-bezier(0.5, 0, 0.8, 0.7)';
const LENGTH = { pull: 860, turn: 1100, shelve: 900, land: 760 };
const PERSPECTIVE = 1100; // .book-3d
const LEAVES = 3;

let scene = null;   // { kind, id, start, ... }
let current = null; // { page, stop }

export const turned = degrees => ({ transform: `rotateX(var(--b3d-tilt)) rotateY(${degrees}deg)` });
const hinge = degrees => ({ transformOrigin: '0 50%', transform: `translateZ(calc(var(--b3d-d) / 2 + var(--z, 0px))) rotateY(${degrees}deg) translateZ(var(--lift, 0px))` });
const byId = (page, selector, id) => [...page.querySelectorAll(selector)].find(el => el.dataset.bookId === id);

function fade(page, win) {
  if (win.navigator?.webdriver || !win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of page.querySelectorAll('#homePanel, #homeStage')) el.animate?.([{ opacity: 0 }, { opacity: 1 }], { id: 'home', duration: 180 });
}

export function startScene(root, next) {
  const page = root?.querySelector?.('#dashboardPage');
  if (!page) return;
  const win = page.ownerDocument.defaultView;
  scene = null;
  current?.stop();
  if (!motionAllowed(win)) return fade(page, win);
  scene = { ...next, start: win.performance.now() };
  playScene(page);
}

export function clearScene() {
  scene = null;
  current?.stop();
}

// A page going away takes its animations with it. The scene itself stays, for the next markup.
export function stopScene(page) {
  if (current?.page === page) current.stop();
}

export function playScene(page) {
  if (!scene) return;
  const win = page.ownerDocument.defaultView;
  const elapsed = win.performance.now() - scene.start;
  const playing = scene;
  if (elapsed >= LENGTH[scene.kind]) { scene = null; return; }

  const animations = [];
  const extras = [];
  const run = (el, keyframes, delay, end, easing = 'linear') => {
    if (!el?.animate) return;
    const animation = el.animate(keyframes, { id: 'home', delay, duration: end - delay, easing, fill: 'both' });
    animation.currentTime = elapsed;
    animations.push(animation);
  };
  const stop = () => {
    animations.forEach(animation => animation.cancel());
    extras.forEach(el => el.remove());
    delete page.dataset.scene;
    if (current?.stop === stop) current = null;
  };
  current?.stop();
  current = { page, stop };
  page.dataset.scene = scene.kind;
  SCENES[scene.kind]({ page, scene, run, extras });
  Promise.all(animations.map(animation => animation.finished)).then(() => {
    if (scene === playing) scene = null;
    stop();
  }, () => {}); // cancelled: a redraw or another scene took over
}

// Where a standing book has to be, and how small, to look like its own spine on the shelf.
export function spinePose(book3d, spine) {
  const from = spine.getBoundingClientRect();
  const to = book3d.getBoundingClientRect();
  const nearer = PERSPECTIVE / (PERSPECTIVE - to.width / 2);
  const depth = to.width * (parseFloat(book3d.style.getPropertyValue('--b3d-r')) || 0.12);
  return {
    x: from.left + from.width / 2 - (to.left + to.width / 2),
    y: from.top + from.height / 2 - (to.top + to.height / 2),
    sx: from.width / (depth * nearer),
    sy: from.height / (to.height * nearer),
    nearer,
  };
}
export const posed = (pose, dy = 0) => ({ translate: `${pose.x}px ${pose.y + dy}px`, scale: `${pose.sx} ${pose.sy}` });
export const STANDING = { translate: '0px 0px', scale: '1 1' };

// The flying book wears the spine it had on the shelf: same colour, same title.
export function dressSpine(book3d, spine, title, pose, extras) {
  const face = book3d.querySelector('.b3d-spine');
  const label = face.ownerDocument.createElement('span');
  label.className = 'home-flight-title';
  label.textContent = title;
  const wrap = spine.ownerDocument.defaultView.getComputedStyle(spine.firstElementChild).whiteSpace;
  // Laid out at the size it is seen and on a layer of its own: a thin book's spine is only a few
  // pixels wide before it is stretched, and a title drawn that small would smear.
  label.style.cssText = `position:absolute;left:50%;top:50%;height:${spine.offsetHeight - 6}px;font-size:12px;white-space:${wrap};will-change:transform;transform:translate(-50%,-50%) scale(${1 / (pose.sx * pose.nearer)},${1 / (pose.sy * pose.nearer)})`;
  face.style.background = 'var(--spine)';
  for (const name of ['--spine', '--spine-ink']) face.style.setProperty(name, spine.style.getPropertyValue(name));
  face.append(label);
  extras.push(label);
}

function pull({ page, scene: { id }, run, extras }) {
  const leaving = [...page.querySelectorAll('.home-leaving')];
  extras.push(...leaving);
  const book3d = byId(page, '.home-book[data-place="front"]', id)?.querySelector('.book-3d');
  const spine = byId(page, '.home-spine', id);
  if (!book3d || !spine) return;
  const pose = spinePose(book3d, spine);
  dressSpine(book3d, spine, Storage.getBookById(id)?.title || '', pose, extras);
  run(book3d, [{ ...posed(pose), easing: OUT }, { ...posed(pose, -26), offset: 0.2, easing: 'cubic-bezier(0.45, 0, 0.1, 1)' }, STANDING], 0, 780);
  run(book3d.querySelector('.book-3d-object'), [turned(90), turned(-24)], 220, 860, 'cubic-bezier(0.45, 0, 0.1, 1)');
  run(book3d.querySelector('.b3d-shadow'), [{ opacity: 0 }, { opacity: 1 }], 640, 860);
  // On a wide shelf the words stand to the left of them, so they only step aside.
  const away = page.ownerDocument.defaultView.matchMedia('(min-width: 1100px)').matches ? '-40px' : '-70vw';
  leaving.forEach(el => run(el, [{ translate: '0px 0px', opacity: 1 }, { translate: `${away} 0px`, opacity: 0 }], 60, 460, IN_OUT));
  run(page.querySelector('#homePanel'), [{ opacity: 0 }, { opacity: 1 }], 320, 640);
}

function turn({ page, scene: { id, from, to, pages }, run, extras }) {
  const book3d = byId(page, '.home-book[data-place="front"]', id)?.querySelector('.book-3d');
  if (!book3d) return;
  const object = book3d.querySelector('.book-3d-object');
  const add = (className, style) => {
    const el = page.ownerDocument.createElement('div');
    el.className = `home-leaf ${className}`;
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = style;
    object.append(el);
    extras.push(el);
    return el;
  };
  const shift = book3d.getBoundingClientRect().width * 0.44;
  const pose = (x, s) => ({ translate: `${x}px 0px`, scale: `${s}` });
  run(book3d, [{ ...pose(0, 1), easing: OUT }, { ...pose(shift, 0.9), offset: 0.3 }, { ...pose(shift, 0.9), offset: 0.7, easing: IN_OUT }, pose(0, 1)], 0, 1100);
  run(object, [{ ...turned(-24), easing: OUT }, { ...turned(-5), offset: 0.3 }, { ...turned(-5), offset: 0.7, easing: IN_OUT }, turned(-24)], 0, 1100);
  const opens = [{ ...hinge(0), easing: IN_OUT }, { ...hinge(-172), offset: 0.3 }, { ...hinge(-172), offset: 0.7, easing: IN_OUT }, hinge(0)];
  run(book3d.querySelector('.b3d-front'), opens, 0, 1100);
  run(add('home-leaf--board', '--lift:-0.5px'), opens, 0, 1100);
  add('home-leaf--still', '--z:-3px');
  // Reading on turns pages to the left; correcting the page back turns them to the right.
  const back = to < from;
  for (let i = 0; i < LEAVES; i++) {
    const start = 0.2 + i * 0.09;
    const end = start + 0.27;
    const left = -170 + i * 2;
    const frames = back
      ? [{ ...hinge(0), easing: IN_OUT }, { ...hinge(left), offset: 0.3 }, { ...hinge(left), offset: Math.max(0.3, start), easing: IN_OUT }, { ...hinge(0), offset: end }, hinge(0)]
      : [hinge(0), { ...hinge(0), offset: start, easing: IN_OUT }, { ...hinge(left), offset: end }, { ...hinge(left), offset: 0.7, easing: IN_OUT }, hinge(0)];
    run(add('', `--z:${-1 - (back ? LEAVES - i : i) * 0.5}px`), frames, 0, 1100);
  }
  page.querySelectorAll('.home-book[data-place="side"]').forEach(el => run(el, [{ opacity: 1 }, { opacity: 0, offset: 0.2 }, { opacity: 0, offset: 0.8 }, { opacity: 1 }], 0, 1100));
  if (pages) {
    const width = page_ => ({ width: `${Math.min(100, (page_ / pages) * 100)}%` });
    run(page.querySelector('.home-progress span'), [width(from), width(to)], 220, 780, IN_OUT);
  }
}

function shelve({ page, scene: { id, shape, opens, fromAbove }, run, extras }) {
  const spine = byId(page, '.home-spine', id);
  const stage = page.querySelector('#homeStage');
  const book = Storage.getBookById(id);
  if (!spine || !book) return;
  const row = spine.closest('.home-spines');
  const item = spine.closest('li');
  if (item.offsetLeft < row.scrollLeft || item.offsetLeft + item.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = item.offsetLeft - row.clientWidth / 2;

  const flight = page.ownerDocument.createElement('div');
  flight.className = 'home-flight';
  flight.setAttribute('aria-hidden', 'true');
  flight.innerHTML = Utils.buildCover(book, 'cover-xl', { threeD: true });
  const image = flight.querySelector('img');
  if (image) { image.loading = 'eager'; image.decoding = 'sync'; }
  const book3d = flight.querySelector('.book-3d');
  if (shape) book3d.style.setProperty('--b3d-cover', shape);
  stage.append(flight);
  extras.push(flight);

  const pose = spinePose(book3d, spine);
  dressSpine(book3d, spine, book.title, pose, extras);
  const object = book3d.querySelector('.book-3d-object');
  if (fromAbove) {
    run(book3d, [{ ...posed(pose, -260), opacity: 0 }, { opacity: 1, offset: 0.3 }, { ...posed(pose), opacity: 1 }], 0, 620, FALL);
    run(object, [turned(90), turned(90)], 0, 620);
  } else {
    // One curve for the way down and the way across, so it falls in a clean arc.
    run(book3d, [{ ...STANDING, easing: OUT }, { translate: '0px -16px', scale: '1 1', offset: 0.24, easing: FALL }, posed(pose)], 0, 620);
    run(object, [turned(-24), turned(90)], 40, 480, IN_OUT);
    run(book3d.querySelector('.b3d-shadow'), [{ opacity: 1 }, { opacity: 0 }], 0, 160);
    const gap = 'var(--home-gap, 205px)';
    run(page.querySelector('.home-book[data-place="front"]'), [{ transform: `translateX(calc(var(--at, 0px) - 50% + ${gap})) scale(0.746)`, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: 'translateX(calc(var(--at, 0px) - 50%)) scale(1)', opacity: 1 }], 260, 860, OUT);
    page.querySelectorAll('.home-book[data-place="side"], .home-slot').forEach(el => run(el, [{ opacity: 0 }, { opacity: 1 }], 420, 820));
    run(page.querySelector('#homePanel'), [{ opacity: 0 }, { opacity: 1 }], 300, 640);
  }
  // The landing: the flying book hands over to the real spine, which settles.
  run(flight, [{ opacity: 1 }, { opacity: 0 }], 620, 621);
  run(spine, [{ opacity: 0 }, { opacity: 1 }], 619, 620);
  run(spine, [{ transform: 'translateY(0)' }, { transform: 'translateY(-5px)', easing: 'ease-in' }, { transform: 'translateY(0)' }], 620, 800, 'ease-out');
  if (opens) {
    const width = item.offsetWidth + 3;
    for (let next = item.nextElementSibling, i = 0; next && i < 24; next = next.nextElementSibling, i++) run(next, [{ transform: `translateX(${-width}px)` }, { transform: 'none' }], 120, 520, IN_OUT);
  }
}

function land({ page, scene: { id }, run }) {
  const book3d = byId(page, '.home-book[data-place="front"]', id)?.querySelector('.book-3d');
  if (!book3d) return;
  const drop = book3d.getBoundingClientRect().height + 120;
  run(book3d, [
    { translate: `0px ${-drop}px`, rotate: '5deg', easing: 'cubic-bezier(0.5, 0, 0.85, 0.65)' },
    { translate: '0px 0px', rotate: '0deg', offset: 0.55, easing: 'ease-out' },
    { translate: '0px -12px', rotate: '-0.6deg', offset: 0.75, easing: 'ease-in' },
    { translate: '0px 0px', rotate: '0deg' },
  ], 0, 720);
  run(book3d.querySelector('.b3d-shadow'), [{ opacity: 0 }, { opacity: 1 }], 200, 400);
  run(page.querySelector('.home-now > .home-ledge'), [{ transform: 'none' }, { transform: 'translateY(3px)', offset: 0.3 }, { transform: 'none' }], 390, 760, 'ease-out');
  page.querySelectorAll('.home-book[data-place="side"]').forEach(el => run(el, [{ opacity: 0 }, { opacity: 1 }], 0, 400));
  run(page.querySelector('#homePanel'), [{ opacity: 0 }, { opacity: 1 }], 340, 700);
}

const SCENES = { pull, turn, shelve, land };
