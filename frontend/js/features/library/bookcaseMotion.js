// The way from one view of the bookcase to the next. The new view is already drawn when a scene
// starts; books travel from where they stood before, and the old view leaves as a ghost.
// A redraw in the middle simply shows the end.
import { motionAllowed } from '../../motion.js';
import { dust, settle } from '../../shared/bookWeight.js';
import { dressSpine, posed, spinePose, STANDING, turned } from '../dashboard/homeMotion.js';

const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const IN_OUT = 'cubic-bezier(0.65, 0, 0.35, 1)';
const TURN = 'cubic-bezier(0.45, 0, 0.1, 1)';
const REST = { transform: 'rotateX(var(--b3d-tilt)) rotateY(var(--b3d-angle))' };
const MOVES = 40; // books that travel at once; the rest are just there

let current = null; // { page, stop }

const shape = el => {
  const box = el.getBoundingClientRect();
  // The middle and the real size, so a leaning book measures like a standing one.
  return { x: box.left + box.width / 2, y: box.top + box.height / 2, w: el.offsetWidth, h: el.offsetHeight };
};
const boxOf = ({ x, y, w, h }) => ({ getBoundingClientRect: () => ({ left: x - w / 2, top: y - h / 2, width: w, height: h }) });
const onScreen = ({ x, y, w, h }, win) => y + h / 2 > -40 && y - h / 2 < win.innerHeight + 40 && x + w / 2 > -20 && x - w / 2 < win.innerWidth + 20;
const standing = page => [...page.querySelectorAll('.home-spine[data-book-id], .shelf-book[data-book-id] > .book-3d, .home-book:not([data-place="away"]) > .book-3d')].map(el => ({
  el, id: el.dataset.bookId || el.parentElement.dataset.bookId, shelf: el.closest('[data-shelf]')?.dataset.shelf || '', cover: el.matches('.book-3d'),
}));

// Where every book in sight stands. A favourite stands on two shelves, so both are kept.
export function captureBooks(page) {
  const win = page.ownerDocument.defaultView;
  const places = new Map();
  if (!motionAllowed(win)) return places;
  for (const item of standing(page)) {
    if (!item.el.offsetWidth) continue; // doesn't fit on its shelf
    const place = { ...item, ...shape(item.el) };
    if (!onScreen(place, win)) continue;
    places.set(`${item.shelf}/${item.id}`, place);
    if (!places.has(item.id)) places.set(item.id, place);
  }
  return places;
}

// The book in front on Home, so it can walk over to its shelf. On wide screens all of them do.
export function captureHome(main, wide = false) {
  const places = new Map();
  const home = main.querySelector('#dashboardPage');
  if (wide) return home ? captureBooks(home) : places;
  const book = main.querySelector('#dashboardPage .home-book[data-place="front"]');
  const el = book?.querySelector('.book-3d');
  const win = main.ownerDocument.defaultView;
  if (!el || !motionAllowed(win)) return places;
  const place = { el, id: book.dataset.bookId, cover: true, ...shape(el) };
  if (onScreen(place, win)) places.set(place.id, place);
  return places;
}

export function stopScene(page) {
  if (current?.page === page) current.stop();
}

export function playScene(page, { kind, before = new Map(), ghost = null, ...detail }) {
  if (!page) return;
  const win = page.ownerDocument.defaultView;
  current?.stop();
  if (!motionAllowed(win)) {
    if (!win.navigator?.webdriver && kind !== 'search') page.querySelector('#shelfBody')?.animate?.([{ opacity: 0 }, { opacity: 1 }], { id: 'shelf', duration: 180 });
    return;
  }
  const animations = [];
  const extras = [];
  const run = (el, keyframes, delay, end, easing = 'linear') => {
    if (el?.animate) animations.push(el.animate(keyframes, { id: 'shelf', delay, duration: end - delay, easing, fill: 'both' }));
  };
  const stop = () => {
    animations.forEach(animation => animation.cancel());
    extras.forEach(el => el.remove());
    delete page.dataset.scene;
    if (current?.stop === stop) current = null;
  };
  current = { page, stop };
  page.dataset.scene = kind;
  if (!['arrange', 'out', 'in'].includes(kind)) page.querySelectorAll('#shelfBody .shelf-beside, #shelfBody .shelf-add').forEach(el => run(el, [{ opacity: 0 }, { opacity: 1 }], 260, 560));
  SCENES[kind]({ page, win, before, ghost, run, extras, ...detail });
  Promise.all(animations.map(animation => animation.finished)).then(stop, () => {}); // cancelled: stopped already
}

// Something from the old view, only to be seen leaving.
function linger(ghost) {
  ghost.removeAttribute('id');
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
  // Out of reach of anything that looks up the real books.
  ghost.querySelectorAll('[data-action]').forEach(el => el.removeAttribute('data-action'));
  return ghost;
}

// The old view, laid over the new one where it was.
function haunt({ page, ghost, extras, top }) {
  if (!ghost) return null;
  linger(ghost).classList.add('shelf-ghost');
  page.append(ghost);
  ghost.style.top = '0px';
  if (top) ghost.style.top = `${top.was - top.of(ghost)}px`;
  extras.push(ghost);
  return ghost;
}
// Any book that was in sight tells how far the old view has to be shifted to line up again.
function lineUp(before) {
  const place = [...before.values()].find(item => item.el.isConnected || item.el.closest('.shelf-body'));
  return place && { was: place.y, of: () => shape(place.el).y };
}

// A spine that left with the old markup still has to be measured: keep a copy out of sight.
function onPage(spine, near, extras) {
  if (spine.isConnected) return spine;
  const holder = spine.ownerDocument.createElement('div');
  holder.className = 'shelf-flight';
  holder.style.visibility = 'hidden';
  holder.inert = true;
  const copy = spine.cloneNode(true);
  copy.removeAttribute('data-action');
  holder.append(copy);
  near.closest('.bookcase').append(holder);
  extras.push(holder);
  return copy;
}

// One book from where it was to where it is. A spine that becomes a cover turns on the way.
function travel({ el, cover }, place, { run, extras, delay = 0, length = 620, lift = 0 }) {
  const end = delay + length;
  if (cover && !place.cover) {
    const pose = spinePose(el, boxOf(place));
    dressSpine(el, onPage(place.el, el, extras), place.el.textContent.trim(), pose, extras);
    // Waiting is part of the move: the browser draws a book sharply only once it is moving.
    const part = time => (delay + length * time) / end;
    run(el, [posed(pose), { ...posed(pose), offset: part(0), easing: OUT }, { ...posed(pose, -16), offset: part(0.2), easing: TURN }, STANDING], 0, end);
    run(el.querySelector('.book-3d-object'), [turned(90), { ...turned(90), offset: part(0.25), easing: TURN }, REST], 0, end);
    run(el.querySelector('.b3d-shadow'), [{ opacity: 0 }, { opacity: 1 }], delay + length * 0.7, end);
    run(el.parentElement.querySelector('.shelf-ribbon'), [{ opacity: 0 }, { opacity: 1 }], end - 120, end + 80);
    return;
  }
  const now = shape(el);
  const [dx, dy] = [place.x - now.x, place.y - now.y];
  const scale = cover && place.cover ? place.w / now.w : 1;
  if (Math.hypot(dx, dy) < 1 && Math.abs(scale - 1) < 0.01) return;
  const from = { translate: `${dx}px ${dy}px`, scale: `${scale}` };
  if (cover && place.cover) {
    // The bookmark goes along, so the button moves, around the middle of its book.
    const button = el.parentElement;
    const around = { transformOrigin: `${el.offsetLeft + now.w / 2}px ${el.offsetTop + now.h / 2}px` };
    const steps = lift
      ? [from, { translate: `${dx}px ${dy - lift}px`, scale: `${scale}`, offset: 0.18, easing: IN_OUT }, { translate: `0px ${-lift}px`, scale: '1', offset: 0.78, easing: 'ease-in' }, STANDING]
      : [from, STANDING];
    run(button, steps.map(step => ({ ...step, ...around })), delay, end, lift ? 'linear' : IN_OUT);
    if (scale > 1.2) run(button.querySelector('.shelf-ribbon'), [{ opacity: 0 }, { opacity: 1 }], end - 200, end);
    return;
  }
  if (!cover && place.cover) return run(el, [{ ...from, opacity: 0 }, { ...STANDING, opacity: 1 }], delay, end, OUT);
  run(el, lift
    ? [{ ...from, easing: OUT }, { translate: `${dx}px ${dy - lift}px`, scale: `${scale}`, offset: 0.18, easing: IN_OUT }, { translate: `0px ${-lift}px`, scale: '1', offset: 0.78, easing: 'ease-in' }, { translate: '0px 0px', scale: '1' }]
    : [from, { translate: '0px 0px', scale: '1' }], delay, end, lift ? 'linear' : IN_OUT);
}

const inSight = (page, win) => standing(page).filter(item => item.el.offsetWidth && !item.el.closest('.shelf-ghost, .shelf-panel, .shelf-flight')).map(item => ({ ...item, now: shape(item.el) })).filter(item => onScreen(item.now, win)).slice(0, MOVES);
const shelvesOf = root => [...root.querySelectorAll('.shelf')];

// Home to Library: the book you are reading shrinks onto its shelf, the others slide in after it.
function enter({ page, win, before, run, extras }) {
  run(page.querySelector('.shelf-head'), [{ opacity: 0 }, { opacity: 1 }], 0, 260);
  shelvesOf(page).slice(0, 5).forEach((shelf, row) => {
    run(shelf.querySelector('.shelf-top'), [{ transform: 'translateX(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], row * 90, 360 + row * 90, OUT);
    run(shelf.querySelector('.shelf-edge'), [{ transform: 'translateX(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], row * 90, 360 + row * 90, OUT);
    [...shelf.querySelectorAll('.shelf-row > li:not([hidden], .shelf-add), .shelf-grid > li, .shelf-hint, .shelf-first')].slice(0, 24).forEach((li, i) => {
      if (before.has(li.querySelector('[data-book-id]')?.dataset.bookId)) return;
      const delay = 160 + row * 120 + Math.min(i, 9) * 35;
      run(li, [{ translate: '150px 0px', opacity: 0 }, { translate: '0px 0px', opacity: 1 }], delay, delay + 480, OUT);
    });
  });
  // A favourite stands on two shelves: only the first one is the book that was on Home.
  const arrived = new Set();
  inSight(page, win).forEach((item, i) => {
    if (!before.has(item.id) || arrived.has(item.id)) return;
    arrived.add(item.id);
    travel(item, before.get(item.id), { run, extras, delay: item.cover ? 0 : Math.min(i * 14, 220), length: 700 });
  });
}

// A book comes off the shelf, turns to face you, and its shelf comes down to join it.
function pull({ page, before, ghost, run, extras, id }) {
  const old = haunt({ page, ghost, extras, top: lineUp(before) });
  const book = page.querySelector('.shelf-stage .book-3d');
  const row = page.querySelector('.shelf-row');
  const key = row?.dataset.row;
  const place = [...before.values()].find(item => item.id === id && (item.shelf === key || !key)) || before.get(id);
  if (book && place) {
    travel({ el: book, cover: true }, place, { run, extras, length: 780 });
    place.el.style.visibility = 'hidden';
  }
  if (old) run(old, [{ opacity: 1 }, { opacity: 0 }], 0, 320, 'ease-out');
  run(page.querySelector('#shelfWords'), [{ opacity: 0, translate: '0px 10px' }, { opacity: 1, translate: '0px 0px' }], 380, 700, OUT);
  page.querySelectorAll('.shelf--stage > :is(.shelf-top, .shelf-edge)').forEach(el => run(el, [{ opacity: 0 }, { opacity: 1 }], 120, 420));
  if (row) run(row.closest('.shelf'), [{ translate: '0px 60px', opacity: 0 }, { translate: '0px 0px', opacity: 1 }], 180, 620, OUT);
}

// The same way home. The flying copy hands over to the real book when it lands.
function back({ page, before, ghost, run, extras, id }) {
  const old = haunt({ page, ghost, extras, top: lineUp(before) });
  if (old) run(old, [{ opacity: 1 }, { opacity: 0 }], 0, 240, 'ease-out');
  run(page.querySelector('#shelfBody'), [{ opacity: 0 }, { opacity: 1 }], 60, 380);
  flyHome({ page, before, run, extras, id });
}

// A book in the air back to its shelf, from where it stood in `before`.
function flyHome({ page, before, run, extras, id, from }) {
  const place = before.get(`/${id}`) || [...before.values()].find(item => item.id === id && item.cover);
  const homes = standing(page).filter(item => item.id === id && item.el.offsetWidth && !item.el.closest('.shelf-ghost, .shelf-panel'));
  const target = homes.find(item => item.shelf === from) || homes[0];
  if (!place || !target) return;
  const flight = page.ownerDocument.createElement('div');
  flight.className = 'shelf-flight';
  flight.setAttribute('aria-hidden', 'true');
  flight.style.cssText = `left:${place.x - place.w / 2}px;top:${place.y - place.h / 2}px;width:${place.w}px;height:${place.h}px`;
  const copy = place.el.cloneNode(true);
  copy.getAnimations?.().forEach(animation => animation.cancel());
  flight.append(copy);
  page.append(flight);
  extras.push(flight);
  place.el.style.visibility = 'hidden';
  if (target.cover) {
    const to = shape(target.el);
    run(copy, [{ ...STANDING }, { translate: `${to.x - place.x}px ${to.y - place.y}px`, scale: `${to.w / place.w}` }], 0, 620, IN_OUT);
  } else {
    const pose = spinePose(copy, boxOf(shape(target.el)));
    dressSpine(copy, target.el, target.el.textContent.trim(), pose, extras);
    run(copy, [{ ...STANDING, easing: OUT }, { translate: '0px -14px', scale: '1 1', offset: 0.2, easing: IN_OUT }, posed(pose)], 0, 620);
    run(copy.querySelector('.book-3d-object'), [REST, turned(90)], 60, 480, IN_OUT);
    run(target.el, [{ transform: 'translateY(0)' }, { transform: 'translateY(-5px)', easing: 'ease-in' }, { transform: 'translateY(0)' }], 620, 800, 'ease-out');
    settle({ item: target.el.closest('li'), at: 620, run });
    dust({ box: target.el.getBoundingClientRect(), at: 620, run, extras, host: page });
  }
  run(copy.querySelector('.b3d-shadow'), [{ opacity: 1 }, { opacity: 0 }], 0, 160);
  run(flight, [{ opacity: 1 }, { opacity: 0 }], 620, 621);
  run(target.el, [{ opacity: 0 }, { opacity: 1 }], 619, 620);
}

// Wide screens: the panel slides in beside the shelves and the book flies over to it. With a book
// out already, that one goes home at the same time.
const panelSides = panel => [panel.querySelector('.panel-wall'), ...panel.querySelectorAll('.shelf-top, .shelf-edge')];
const panelWords = panel => panel.querySelectorAll('.shelf-words, .panel-close, .panel-keys');
function reflow({ page, win, before, run, extras, except = [] }) {
  inSight(page, win).forEach(item => {
    const place = before.get(`${item.shelf}/${item.id}`);
    if (place && !except.includes(item.id) && place.cover === item.cover) travel(item, place, { run, extras, length: 480 });
  });
}
function out({ page, win, before, ghost, run, extras, id, from, old, oldFrom }) {
  const panel = page.querySelector('.shelf-panel');
  if (!panel) return;
  if (!ghost) panelSides(panel).forEach(el => run(el, [{ transform: `translateX(${panel.offsetWidth}px)` }, { transform: 'none' }], 0, 460, OUT));
  panelWords(panel).forEach(el => run(el, [{ opacity: 0, translate: '0px 10px' }, { opacity: 1, translate: '0px 0px' }], ghost ? 260 : 380, ghost ? 560 : 700, OUT));
  const place = before.get(`${from || ''}/${id}`) || before.get(id);
  if (place) travel({ el: panel.querySelector('.book-3d'), cover: true }, place, { run, extras, length: 780 });
  if (old) flyHome({ page, before, run, extras, id: old, from: oldFrom });
  reflow({ page, win, before, run, extras, except: [id, old] });
}
function putIn({ page, win, before, ghost, run, extras, id, from }) {
  if (ghost) {
    linger(ghost).querySelectorAll('.shelf-stage').forEach(el => { el.style.visibility = 'hidden'; });
    page.append(ghost);
    extras.push(ghost);
    panelSides(ghost).forEach(el => run(el, [{ transform: 'none' }, { transform: `translateX(${ghost.offsetWidth}px)` }], 60, 480, IN_OUT));
    panelWords(ghost).forEach(el => run(el, [{ opacity: 1 }, { opacity: 0 }], 0, 160));
  }
  flyHome({ page, before, run, extras, id, from });
  reflow({ page, win, before, run, extras, except: [id] });
}

// The other shelves make room, and the books on this one turn their covers to you.
function open({ page, win, before, ghost, run, extras, key }) {
  const old = haunt({ page, ghost, extras, top: lineUp(before) });
  run(page.querySelector('.shelf-heading'), [{ opacity: 0, translate: '14px 0px' }, { opacity: 1, translate: '0px 0px' }], 80, 380, OUT);
  if (old) {
    const shelves = shelvesOf(old);
    const mine = shelves.findIndex(shelf => shelf.dataset.shelf === key);
    shelves.forEach((shelf, i) => (i === mine
      ? run(shelf, [{ opacity: 1 }, { opacity: 0 }], 0, 1)
      : run(shelf, [{ translate: '0px 0px', opacity: 1 }, { translate: `0px ${i < mine ? -160 : 220}px`, opacity: 0 }], 0, 380, IN_OUT)));
  }
  shelvesOf(page).filter(shelf => !old?.contains(shelf)).slice(0, 6).forEach((shelf, row) => {
    shelf.querySelectorAll('.shelf-top, .shelf-edge').forEach(el => run(el, [{ opacity: 0 }, { opacity: 1 }], 140 + row * 60, 440 + row * 60));
  });
  const turning = inSight(page, win);
  const step = Math.min(45, 480 / turning.length);
  turning.forEach((item, i) => {
    const place = before.get(`${key}/${item.id}`);
    if (place) travel(item, place, { run, extras, delay: 40 + i * step, length: 620 });
    else run(item.el, [{ opacity: 0, translate: '0px 14px' }, { opacity: 1, translate: '0px 0px' }], 260 + i * step * 0.7, 560 + i * step * 0.7, OUT);
  });
}

function close({ page, before, ghost, run, extras, key }) {
  const old = haunt({ page, ghost, extras, top: lineUp(before) });
  if (old) run(old, [{ opacity: 1 }, { opacity: 0 }], 0, 220, 'ease-out');
  const shelves = shelvesOf(page).filter(shelf => !old?.contains(shelf));
  const mine = shelves.findIndex(shelf => shelf.dataset.shelf === key);
  shelves.forEach((shelf, i) => run(shelf, [{ translate: `0px ${mine < 0 || i === mine ? 0 : i < mine ? -60 : 60}px`, opacity: 0 }, { translate: '0px 0px', opacity: 1 }], 60, 420, OUT));
}

// Books lift, trade places and settle, left to right.
function arrange({ page, win, before, run, extras }) {
  inSight(page, win).forEach(item => {
    const place = before.get(`${item.shelf}/${item.id}`) || before.get(item.id);
    const delay = Math.round((item.now.x / win.innerWidth) * 200);
    if (place) travel(item, place, { run, extras, delay, length: 640, lift: 14 });
    else run(item.el, [{ opacity: 0, translate: '0px -16px' }, { opacity: 1, translate: '0px 0px' }], delay + 120, delay + 440, OUT);
  });
  page.querySelectorAll('.shelf-name').forEach(el => run(el, [{ opacity: 0 }, { opacity: 1 }], 0, 280));
}

// What doesn't match fades; what does turns to face you.
function search({ page, win, before, ghost, run, extras }) {
  const old = haunt({ page, ghost, extras, top: lineUp(before) });
  if (old) run(old, [{ opacity: 1 }, { opacity: 0 }], 0, 300, 'ease-out');
  inSight(page, win).forEach((item, i) => {
    const place = before.get(item.id);
    if (place) {
      travel(item, place, { run, extras, delay: ghost ? i * 40 : 0, length: ghost ? 560 : 260 });
      if (old) place.el.style.visibility = 'hidden';
    } else run(item.el, [{ opacity: 0 }, { opacity: 1 }], 60, 260);
  });
  if (old) run(page.querySelector('#shelfWeb'), [{ opacity: 0 }, { opacity: 1 }], 200, 460);
}

const SCENES = { enter, pull, back, out, in: putIn, open, close, arrange, search };
