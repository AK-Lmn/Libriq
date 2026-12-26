// The moments on Home that move: the app opens (open), a book comes off the shelf (pull), its
// pages turn when you save (turn), it goes into the shelf (shelve), and a new one lands (land).
// A book you finished takes a bow before it is shelved.
// Home already shows the end state when a scene starts; a scene only plays the way there, and
// leaves nothing behind. Home also redraws while one runs (a sync, a late cover), so the scene
// is remembered with its start time and the new markup picks it up where it was.
import { Storage } from '../../storage.js';
import { Utils } from '../../utils.js';
import { motionAllowed } from '../../motion.js';
import { dust, settle } from '../../shared/bookWeight.js';
import { hurryWall } from '../../shared/roomLamp.js';
import { finishedWords } from './homeView.js';

const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const IN_OUT = 'cubic-bezier(0.65, 0, 0.35, 1)';
const FALL = 'cubic-bezier(0.5, 0, 0.8, 0.7)';
const FLIGHT = 620; // from the stage to the shelf
export const BOW = 2100; // how long a finished book stands there first
const LENGTH = { pull: 860, turn: 1100, shelve: FLIGHT + 740, land: 1130, open: 1240 };
const lengthOf = ({ kind, bow }) => LENGTH[kind] + (bow ? BOW : 0);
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
  if (elapsed >= lengthOf(scene)) { scene = null; return; }

  const animations = [];
  const extras = [];
  const run = (el, keyframes, delay, end, easing = 'linear', more = {}) => {
    if (!el?.animate) return;
    const animation = el.animate(keyframes, { id: 'home', delay, duration: end - delay, easing, fill: 'both', ...more });
    animation.currentTime = elapsed;
    animations.push(animation);
  };
  const stop = () => {
    animations.forEach(animation => animation.cancel());
    extras.forEach(el => el.remove());
    delete page.dataset.scene;
    if (current?.stop === stop) current = null;
  };
  const seek = ms => animations.forEach(animation => { animation.currentTime = ms; });
  current?.stop();
  current = { page, stop, seek };
  page.dataset.scene = scene.kind;
  try {
    SCENES[scene.kind]({ page, scene, run, extras });
  } catch (error) {
    // Home matters more than how it moves: show it as it ends up.
    console.error(`[LibriQ] The ${scene.kind} scene failed:`, error);
    scene = null;
    stop();
    return;
  }
  Promise.all(animations.map(animation => animation.finished)).then(() => {
    if (scene === playing) scene = null;
    stop();
  }, () => {}); // cancelled: a redraw or another scene took over
}

// A tap while something long is playing: get on with it. True when the tap has done its job, so
// it doesn't also press a button that can't be seen yet.
export function skipScene(page) {
  if (!scene || current?.page !== page) return false;
  const elapsed = page.ownerDocument.defaultView.performance.now() - scene.start;
  if (scene.kind === 'open') {
    clearScene();
    return false;
  }
  if (!scene.bow || elapsed > BOW + 560) return false;
  if (elapsed < BOW) {
    scene.start -= BOW - elapsed;
    current.seek(BOW);
    hurryWall(260);
  }
  return true;
}

// The q stands on the shelf while the app opens. Home takes over from wherever it is.
let mark = null;
export function rememberMark(doc) {
  const box = doc.querySelector('.boot-mark')?.getBoundingClientRect();
  mark = box?.width ? { left: box.left, top: box.top, size: box.width } : null;
}
export function takeMark() {
  const box = mark;
  mark = null;
  return box;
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

// How the books beside a gap lean into it, in degrees. The CSS holds them there while it is open.
const LEANS = { '-1': 9, '-2': 5, 1: -4 };

const make = (page, className, html = '') => {
  const el = page.ownerDocument.createElement('div');
  el.className = className;
  el.innerHTML = html;
  return el;
};

function shelve(shot) {
  const { page, scene: { id, shape, opens, bow, from }, run, extras } = shot;
  const spine = byId(page, '.home-spine', id);
  const stage = page.querySelector('#homeStage');
  const book = Storage.getBookById(id);
  if (!spine || !book) return;
  const row = spine.closest('.home-spines');
  const item = spine.closest('li');
  const go = bow ? BOW : 0;
  const hit = go + FLIGHT;
  if (item.offsetLeft < row.scrollLeft || item.offsetLeft + item.offsetWidth > row.scrollLeft + row.clientWidth) {
    const was = row.scrollLeft;
    row.scrollLeft = item.offsetLeft - row.clientWidth / 2;
    if (bow) shot.scene.slid = row.scrollLeft - was;
  }

  const flight = make(page, 'home-flight', Utils.buildCover(book, 'cover-xl', { threeD: true }));
  flight.setAttribute('aria-hidden', 'true');
  const image = flight.querySelector('img');
  if (image) { image.loading = 'eager'; image.decoding = 'sync'; }
  const book3d = flight.querySelector('.book-3d');
  if (shape) book3d.style.setProperty('--b3d-cover', shape);
  if (from) {
    // It comes from the page it was added on, which lay over everything.
    flight.style.cssText = `position:fixed;z-index:190;inset:${from.top}px auto auto ${from.left}px;transform:none;--home-book-h:${from.height}px`;
    book3d.style.setProperty('--b3d-cover', from.width / from.height);
    page.ownerDocument.body.append(flight);
  } else stage.append(flight);
  extras.push(flight);

  const pose = spinePose(book3d, spine);
  dressSpine(book3d, spine, book.title, pose, extras);
  const object = book3d.querySelector('.book-3d-object');
  // One curve for the way down and the way across, so it falls in a clean arc.
  const fall = [{ ...STANDING, easing: OUT }, { translate: '0px -16px', scale: '1 1', offset: 0.24, easing: FALL }, posed(pose)];
  if (opens === 'above') {
    run(book3d, [{ ...posed(pose, -260), opacity: 0 }, { opacity: 1, offset: 0.3 }, { ...posed(pose), opacity: 1 }], 0, hit, FALL);
    run(object, [turned(90), turned(90)], 0, hit);
  } else {
    if (bow) takeABow({ ...shot, book, book3d, object, pose, hit });
    else {
      run(book3d, fall, 0, hit);
      run(object, [turned(-24), turned(90)], 40, 480, IN_OUT);
      run(book3d.querySelector('.b3d-shadow'), [{ opacity: 1 }, { opacity: 0 }], 0, 160);
    }
    if (from) {
      const veil = make(page, 'home-veil');
      veil.style.background = from.wall;
      page.ownerDocument.body.append(veil);
      extras.push(veil);
      run(veil, [{ opacity: 1 }, { opacity: 0 }], 0, 280, 'ease-out');
    } else {
      const gap = 'var(--home-gap, 205px)';
      run(page.querySelector('.home-book[data-place="front"]'), [{ transform: `translateX(calc(var(--at, 0px) - 50% + ${gap})) scale(0.746)`, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: 'translateX(calc(var(--at, 0px) - 50%)) scale(1)', opacity: 1 }], go + 260, go + 860, OUT);
      page.querySelectorAll('.home-book[data-place="side"], .home-slot').forEach(el => run(el, [{ opacity: 0 }, { opacity: 1 }], go + 420, go + 820));
      run(page.querySelector('#homePanel'), [{ opacity: 0 }, { opacity: 1 }], go + 300, go + 640);
    }
  }
  // The landing: the flying book hands over to the real spine, which settles.
  run(flight, [{ opacity: 1 }, { opacity: 0 }], hit, hit + 1);
  run(spine, [{ opacity: 0 }, { opacity: 1 }], hit - 1, hit);
  run(spine, [{ transform: 'translateY(0)' }, { transform: 'translateY(-5px)', easing: 'ease-in' }, { transform: 'translateY(0)' }], hit, hit + 180, 'ease-out');
  settle({ item, at: hit, run, leans: opens ? {} : LEANS });
  dust({ box: spine.getBoundingClientRect(), at: hit, run, extras, host: page });
  if (opens) {
    const width = item.offsetWidth + 3;
    for (let next = item.nextElementSibling, i = 0; next && i < 24; next = next.nextElementSibling, i++) run(next, [{ transform: `translateX(${-width}px)` }, { transform: 'none' }], go + 120, go + 520, IN_OUT);
  }
  // On a phone the shelf slides along to meet a finished book, so you see where it goes.
  const { slid } = shot.scene;
  if (slid) [...row.children].forEach(li => run(li, [{ translate: `${slid}px 0px` }, { translate: '0px 0px' }], BOW - 350, BOW + 400, IN_OUT));
}

// The first date a browser writes takes a slow phone 60ms, because it loads its language data. Home
// asks for one while you type your page, so the tap that finishes a book doesn't wait for it.
export const today = () => new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric' });

// Finished: it turns to face you, a band closes around it, the wall lights up, and the goal
// counts it once it is on the shelf.
function takeABow({ page, scene: { count }, run, extras, book, book3d, object, pose, hit }) {
  const phone = page.ownerDocument.defaultView.innerWidth <= 768; // its top bar is close
  const part = ms => ms / hit;
  const up = phone ? { translate: '0px -5px', scale: '1 1' } : { translate: '0px -14px', scale: '1.05 1.05' };
  const off = phone ? { translate: '0px -10px', scale: '0.98 0.98' } : { translate: '0px -34px', scale: '1.03 1.03' };
  run(book3d, [{ ...STANDING, easing: OUT }, { ...up, offset: part(490) }, { ...up, offset: part(BOW), easing: OUT }, { ...off, offset: part(BOW + 170), easing: FALL }, posed(pose)], 0, hit);
  run(object, [{ ...turned(-24), easing: OUT }, { ...turned(-9), offset: part(540) }, { ...turned(-14), offset: part(BOW + 60), easing: IN_OUT }, { ...turned(90), offset: part(hit - 130) }, turned(90)], 0, hit);
  run(book3d.querySelector('.b3d-shadow'), [{ opacity: 1 }, { opacity: 0.6, offset: part(540) }, { opacity: 0.6, offset: part(BOW + 40) }, { opacity: 0, offset: part(BOW + 180) }, { opacity: 0 }], 0, hit);

  const wrap = (face, start, end, html) => {
    const band = make(page, 'finish-band', html);
    book3d.querySelector(face).append(band);
    run(band, [{ clipPath: 'inset(-4px 100% -4px 0)' }, { clipPath: 'inset(-4px 0% -4px 0)' }], start, end, IN_OUT);
    return band;
  };
  wrap('.b3d-spine', 330, 430);
  wrap('.b3d-front', 420, 860, `<b>Finished</b><span>${Utils.sanitize(today())}</span>`);
  wrap('.b3d-pages', 860, 950);
  const shine = make(page, 'finish-shine');
  book3d.querySelector('.b3d-front').append(shine);
  run(shine, [{ transform: 'translateX(-75%)' }, { transform: 'translateX(75%)' }], 860, 1500, IN_OUT);
  // On the shelf the band stays a moment longer.
  const mark = make(page, 'finish-mark');
  byId(page, '.home-spine', book.id).append(mark);
  extras.push(mark);
  run(mark, [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], hit, hit + 700);

  const stage = page.querySelector('#homeStage');
  const light = make(page, 'finish-light');
  stage.prepend(light);
  extras.push(light);
  run(light, [{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1)', offset: 0.26 }, { opacity: 1, transform: 'scale(1)', offset: 0.78 }, { opacity: 0, transform: 'scale(1)' }], 100, BOW + 420, 'ease-in-out');

  const panel = page.querySelector('#homePanel');
  const words = finishedWords(book, count);
  const said = make(page, 'finish-words', `<p class="home-title">${Utils.sanitize(words.title)}</p><p class="home-author">${words.line}</p>`);
  said.setAttribute('aria-hidden', 'true'); // #homeSaid says it
  said.style.cssText = `left:${panel.offsetLeft}px;top:${panel.offsetTop}px;width:${panel.offsetWidth}px`;
  panel.parentElement.append(said);
  extras.push(said);
  run(said, [{ opacity: 0, translate: '0px 8px' }, { opacity: 1, translate: '0px 0px' }], 260, 620, OUT);
  run(said.firstElementChild, [{ opacity: 1 }, { opacity: 0 }], BOW + 80, BOW + 280);
  run(said.lastElementChild, [{ opacity: 1 }, { opacity: 0 }], BOW + 80, BOW + 280);
  countUp({ page, run, extras, at: hit + 200 });
}

// The goal already counts the book. Until it has landed, show what it said before.
function countUp({ page, run, extras, at }) {
  const fact = page.querySelector('.home-fact--goal');
  const value = fact?.querySelector('.home-fact-value');
  const [, now, goal] = /^(\d+) of (\d+)$/.exec(value?.textContent || '')?.map(Number) || [];
  if (!now) return;
  const before = (el, text) => {
    const copy = el.cloneNode(false);
    copy.textContent = text;
    copy.setAttribute('aria-hidden', 'true');
    copy.style.cssText = `position:absolute;left:${el.offsetLeft}px;top:${el.offsetTop}px`;
    fact.append(copy);
    extras.push(copy);
    run(copy, [{ opacity: 1, translate: '0px 0px' }, { opacity: 0, translate: '0px -9px' }], at, at + 120, 'ease-in');
    run(el, [{ opacity: 0, translate: '0px 9px' }, { opacity: 1, translate: '0px 0px' }], at + 100, at + 320, OUT);
  };
  before(value, `${now - 1} of ${goal}`);
  if (goal - now >= 0) before(fact.querySelector('.home-fact-note'), `${goal - now + 1} to go this year`);
  const bar = fact.querySelector('.home-progress span');
  run(bar, [{ transformOrigin: '0 50%', transform: `scaleX(${now > goal ? 1 : (now - 1) / now})` }, { transformOrigin: '0 50%', transform: 'none' }], at, at + 480, OUT);
}

function land({ page, scene: { id }, run, extras }) {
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
  dust({ box: book3d.getBoundingClientRect(), at: 396, run, extras, host: page, size: 1.4 });
  run(page.querySelector('#homePanel'), [{ opacity: 0 }, { opacity: 1 }], 340, 700);
}

// The q that stood on the shelf while the app opened goes to its place in the bar, and your books
// slide in.
function open({ page, scene: { mark: box }, run, extras }) {
  const doc = page.ownerDocument;
  const win = doc.defaultView;
  const logo = [...doc.querySelectorAll('.logo-mark')].find(el => el.getClientRects().length);
  const name = logo?.nextElementSibling;
  if (logo) {
    const to = logo.getBoundingClientRect();
    const carry = make(page, 'home-mark', '<i></i>');
    carry.setAttribute('aria-hidden', 'true');
    carry.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.size}px;height:${box.size}px`;
    doc.body.append(carry);
    extras.push(carry);
    // Up first, then across, so it doesn't cross the buttons under the logo.
    run(carry, [{ translate: '0px 0px' }, { translate: `${to.left + to.width / 2 - box.left - box.size / 2}px 0px` }], 0, 520, 'cubic-bezier(0.7, 0, 0.3, 1)');
    run(carry.firstElementChild, [{ translate: '0px 0px', scale: '1' }, { translate: `0px ${to.bottom - box.top - box.size}px`, scale: `${to.width / box.size}` }], 0, 390, 'cubic-bezier(0.4, 0, 0.1, 1)');
    run(carry, [{ opacity: 1 }, { opacity: 0 }], 520, 521);
    run(logo, [{ opacity: 0 }, { opacity: 1 }], 519, 520);
    run(name, [{ opacity: 0, translate: '-6px 0px' }, { opacity: 1, translate: '0px 0px' }], 500, 760, OUT);
  }
  const away = el => `${Math.max(0, win.innerWidth - el.getBoundingClientRect().left) + 40}px 0px`;
  const slide = (el, start, end) => run(el, [{ translate: away(el) }, { translate: '0px 0px' }], start, end, OUT);
  page.querySelectorAll('.home-book[data-place="front"]').forEach(el => slide(el, 40, 760)); // none when you aren't reading
  page.querySelectorAll('.home-book[data-place="side"], .home-slot').forEach(el => slide(el, 140, 820));
  [...page.querySelectorAll('.home-spines > li')].filter(li => li.offsetWidth && li.getBoundingClientRect().left < win.innerWidth).forEach((li, i) => {
    const start = Math.min(i, 14) * 34;
    slide(li, start, start + 640);
    const lean = degrees => ({ rotate: `${degrees}deg`, transformOrigin: '50% 100%' });
    if (!li.dataset.lean) run(li, [lean(0), { ...lean(-5), offset: 0.25 }, { ...lean(-2.5), offset: 0.6 }, { ...lean(1.4), offset: 0.8 }, lean(0)], start, start + 640);
  });
  page.querySelectorAll('#homePanel, .home-wall').forEach(el => run(el, [{ opacity: 0 }, { opacity: 1 }], 300, 660));
}

const SCENES = { pull, turn, shelve, land, open };
