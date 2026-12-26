// Brings Home to life: the wall takes the cover's colour, you swipe between the books you are
// reading, and the page number is changed in place. homeView.js draws; this only listens.
import { Storage } from '../../storage.js';
import { knownCoverColor, readCoverColor } from '../../shared/coverColor.js';
import { motionAllowed } from '../../motion.js';
import { fitCoverShape } from '../../shared/coverShape.js';
import { finishLine } from '../../shared/finishEstimate.js';
import { spineColors } from '../../shared/roomColor.js';
import { paintWalls, setStatusBar, wallColor } from '../../shared/roomPaint.js';
import { holdWall, keepWall, settleWall, spread, wallIsHeld } from '../../shared/roomLamp.js';
import { mountTilt } from './bookTilt.js';
import { BOW, clearScene, playScene, skipScene, startScene, stopScene, takeMark, today } from './homeMotion.js';
import { clampPage, homeModel, finishedWords, placeOf, renderPanel, renderPulled, renderStage, ringOffset, saveLabel, stepFront } from './homeView.js';

const SWIPE = 40; // px before a drag counts as a swipe
const NEW_ROOM = [74, 86, 143]; // the wall when there is no book to take a colour from

// Kept outside the markup, so a redraw (a sync finishing, say) keeps the book you swiped to
// and the page you were typing.
// `pulledId` is a book you took off the shelf, `arrivingId` one that was just added.
export const homeState = { frontId: null, edit: null, pulledId: null, arrivingId: null, arrivingFrom: null };

// Coming to Home fresh, not a redraw of it.
export function resetHome() {
  Object.assign(homeState, { edit: null, pulledId: null, arrivingId: null, arrivingFrom: null });
  clearScene();
}

const model = () => homeModel(Storage.getBooks(), homeState.frontId, homeState.pulledId);

// The front book colours the walls and the ribbon on every page's menu bar. A page with a book
// of its own to show, like one taken out in the Library, passes that instead.
let painted = null;
export function paintRoom(doc = document, after = () => {}, book = model().front) {
  painted = book?.id ?? null;
  paintWalls(doc.body?.style, book ? knownCoverColor(book) : NEW_ROOM);
  after();
  if (book) readCoverColor(book, { doc }).then(rgb => { if (rgb && painted === book.id) { paintWalls(doc.body?.style, rgb); after(); } });
}

// The phone's own status bar is part of the wall too, for as long as the page is a room.
export function tintStatusBar(doc) {
  if (wallIsHeld()) return; // it changes with the wall
  setStatusBar(doc, wallColor(doc.body, doc));
}

export function clearStatusBar(doc) {
  setStatusBar(doc, doc.defaultView?.getComputedStyle?.(doc.documentElement).getPropertyValue('--bg').trim());
}

export function watchTheme(doc) {
  const Watch = doc.defaultView?.MutationObserver;
  const watch = Watch && new Watch(() => tintStatusBar(doc));
  watch?.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => watch?.disconnect();
}

// Spines take their cover's colour as they come into view, so a big library doesn't fetch
// every cover at once.
export function watchSpines(page, doc) {
  const Watch = doc.defaultView?.IntersectionObserver;
  if (!Watch) return () => {};
  let live = true;
  const watch = new Watch(entries => entries.filter(entry => entry.isIntersecting).forEach(({ target }) => {
    watch.unobserve(target);
    readCoverColor(Storage.getBookById(target.dataset.bookId), { doc }).then(rgb => {
      if (!rgb || !live) return;
      const { spine, title } = spineColors(rgb);
      target.style.setProperty('--spine', spine);
      target.style.setProperty('--spine-ink', title);
    });
  }));
  page.querySelectorAll('.home-spine[data-book-id]').forEach(el => watch.observe(el));
  return () => { live = false; watch.disconnect(); };
}

// A wide shelf shows the books that fit and keeps the place to add one; all of them are in the
// Library. A phone's shelf scrolls instead.
export function fitShelf(page) {
  const row = page.querySelector('.home-spines');
  const win = page.ownerDocument.defaultView;
  if (!row || !win?.matchMedia) return;
  const items = [...row.children];
  items.forEach(li => { li.hidden = false; });
  if (!win.matchMedia('(min-width: 769px)').matches) return;
  const add = items.pop();
  if (!add) return;
  const room = row.clientWidth - parseFloat(win.getComputedStyle(row).paddingRight) - add.offsetWidth;
  const ends = items.map(li => li.offsetLeft + li.offsetWidth);
  items.forEach((li, i) => { li.hidden = ends[i] > room; });
}

export function mountHome(root, actions = {}) {
  const page = root?.querySelector?.('#dashboardPage');
  if (!page) return () => {};
  const doc = root.ownerDocument || document;
  const win = doc.defaultView || globalThis;
  const stage = page.querySelector('#homeStage');
  const panel = page.querySelector('#homePanel');
  let live = true;

  const paint = () => paintRoom(doc, () => { if (live) tintStatusBar(doc); });

  const barFollows = () => { if (doc.querySelector?.('#dashboardPage')) tintStatusBar(doc); };
  // The new colour comes from the front book.
  const lightFrom = delay => {
    const box = root.querySelector('#homeStage')?.getBoundingClientRect(); // Home may have been drawn again
    if (!box) return settleWall();
    const wide = win.matchMedia?.('(min-width: 1100px)').matches;
    spread(root, { x: box.left + box.width * (wide ? 0.18 : 0.5), y: box.bottom - box.height * 0.45 }, delay);
  };
  const relight = delay => {
    holdWall(doc, barFollows);
    paint();
    lightFrom(delay);
  };

  const showPanel = () => {
    const { front, pulled } = model();
    if (front) panel.innerHTML = pulled ? renderPulled(pulled) : renderPanel(front, homeState.edit, finishLine(front, Storage.getActivityLog?.()));
  };

  const bringToFront = id => {
    homeState.edit = null;
    homeState.frontId = id;
    const { reading, front } = model();
    if (!front) return;
    const frontIndex = reading.indexOf(front);
    stage.querySelectorAll('.home-book').forEach(el => {
      const index = reading.findIndex(book => book.id === el.dataset.bookId);
      if (index < 0) return;
      const { action, label, place, offset } = placeOf(reading[index], ringOffset(index, frontIndex, reading.length));
      el.dataset.action = action;
      el.dataset.place = place;
      el.setAttribute('aria-label', label);
      el.style.setProperty('--o', offset);
    });
    showPanel();
    relight(60);
    page.querySelector('#homeSaid').textContent = `${front.title}, page ${Number(front.currentPage) || 0}`;
  };

  // Taking a book off the shelf and putting it back swap who stands on the stage. Only the
  // stage and the words change, so the shelf stays scrolled where it was.
  const restage = delay => {
    const leaving = [...stage.querySelectorAll('.home-book')];
    const now = model();
    page.dataset.state = now.state;
    stage.innerHTML = renderStage(now);
    page.querySelectorAll('.home-spine[data-book-id]').forEach(el => { el.toggleAttribute('data-out', el.dataset.bookId === now.pulled?.id); });
    stage.querySelectorAll('.home-book').forEach(fitCoverShape);
    showPanel();
    relight(delay);
    return leaving;
  };

  const pullBook = id => {
    homeState.edit = null;
    homeState.pulledId = id;
    const leaving = restage(320);
    const { pulled } = model();
    if (!pulled) return;
    page.querySelector('#homeSaid').textContent = `${pulled.title}, off the shelf`;
    if (motionAllowed(win)) {
      leaving.forEach(el => {
        el.classList.add('home-leaving');
        el.inert = true;
        delete el.dataset.action;
        delete el.dataset.bookId;
        el.dataset.place += '-leaving';
        stage.append(el);
      });
    }
    startScene(root, { kind: 'pull', id });
    panel.querySelector('.home-btn')?.focus({ preventScroll: true });
    const barHeight = parseFloat(win.getComputedStyle?.(stage).scrollMarginTop) || 0;
    if (stage.getBoundingClientRect().top < barHeight - 1) stage.scrollIntoView({ block: 'start', behavior: motionAllowed(win) ? 'smooth' : 'auto' });
  };

  const coverShape = () => stage.querySelector('.home-book[data-place="front"] .book-3d')?.style.getPropertyValue('--b3d-cover');

  const putBack = () => {
    const { pulled } = model();
    if (!pulled) return;
    const shape = coverShape();
    homeState.pulledId = null;
    restage(240);
    startScene(root, { kind: 'shelve', id: pulled.id, shape });
    [...page.querySelectorAll('.home-spine')].find(el => el.dataset.bookId === pulled.id)?.focus({ preventScroll: true });
  };

  // The number box, the slider and the button always say the same page.
  const setPage = (value, from) => {
    const form = panel.querySelector('#homePageForm');
    if (!form || !homeState.edit) return;
    const pageCount = model().front?.pageCount || 0;
    const next = clampPage(value, pageCount);
    homeState.edit.page = next;
    const input = form.querySelector('#homePageInput');
    const range = form.querySelector('#homePageRange');
    if (from !== input || (next !== null && Number(value) > next)) input.value = next ?? '';
    if (range && from !== range) range.value = next ?? 0;
    if (next !== null) {
      input.removeAttribute('aria-invalid');
      form.querySelector('#homePageError').textContent = '';
    }
    form.querySelector('#homePageSave').textContent = saveLabel(next, pageCount);
  };

  const closeEditor = () => {
    homeState.edit = null;
    showPanel();
    panel.querySelector('[data-action="edit-page"]')?.focus({ preventScroll: true });
  };

  // Saving redraws Home, so look the button up again.
  const focusMain = () => root.querySelector('#homePanel .home-btn')?.focus({ preventScroll: true });

  // `finish` marks it finished, which redraws Home around the next book. What is said and lit
  // belongs to this one until it is on the shelf.
  const celebrate = (id, finish) => {
    const shape = coverShape();
    holdWall(doc, barFollows);
    finish();
    const book = Storage.getBookById(id);
    if (book?.status !== 'finished') { settleWall(); return false; }
    const count = Storage.getStats().finishedThisYear;
    startScene(root, { kind: 'shelve', id, shape, opens: 'slot', bow: true, count });
    lightFrom(BOW + 260);
    const words = finishedWords(book, count);
    const said = root.querySelector('#homeSaid');
    if (said) said.textContent = `${words.title}. ${words.line}`;
    return true;
  };

  const handlers = {
    'pull-book': el => pullBook(el.dataset.bookId),
    'put-back': putBack,
    'start-reading': el => {
      homeState.frontId = el.dataset.bookId;
      homeState.pulledId = null;
      actions.startReading?.(el.dataset.bookId);
      focusMain();
    },
    'front-book': el => bringToFront(el.dataset.bookId),
    'edit-page': () => {
      const { front } = model();
      if (!front) return;
      homeState.edit = { bookId: front.id, page: Number(front.currentPage) || 0 };
      win.setTimeout?.(today, 60);
      showPanel();
      const input = panel.querySelector('#homePageInput');
      input.focus({ preventScroll: true });
      input.select?.();
    },
    'cancel-page': closeEditor,
    'step-page': el => setPage((homeState.edit?.page ?? 0) + Number(el.dataset.step)),
    'finish-book': el => {
      const id = el.dataset.bookId;
      homeState.edit = null;
      celebrate(id, () => actions.finishBook?.(id));
      focusMain();
    },
  };

  let swiped = false;
  const onClick = event => {
    if (swiped) {
      swiped = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (skipScene(page)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const trigger = event.target.closest?.('[data-action]');
    const handler = trigger && page.contains(trigger) && handlers[trigger.dataset.action];
    if (!handler) return;
    event.preventDefault();
    event.stopPropagation();
    handler(trigger);
  };

  const onInput = event => {
    if (event.target.matches?.('#homePageInput, #homePageRange')) setPage(event.target.value, event.target);
  };

  const onSubmit = event => {
    if (event.target.id !== 'homePageForm') return;
    event.preventDefault();
    const { front } = model();
    const next = homeState.edit?.page ?? null;
    if (!front) return;
    if (next === null) {
      const input = panel.querySelector('#homePageInput');
      input.setAttribute('aria-invalid', 'true');
      panel.querySelector('#homePageError').textContent = 'Type a page number to save it.';
      input.focus();
      return;
    }
    const before = Number(front.currentPage) || 0;
    closeEditor();
    if (next !== before) {
      const save = () => actions.savePage?.(front.id, next);
      const last = Number(front.pageCount) > 0 && next >= Number(front.pageCount);
      if (!last) save();
      if (!last || !celebrate(front.id, save)) startScene(root, { kind: 'turn', id: front.id, from: before, to: next, pages: Number(front.pageCount) || 0 });
    }
    focusMain(); // saving the last page finishes the book, and the next one takes its place
  };

  const onKeyDown = event => {
    if (event.key === 'Escape' && skipScene(page)) { event.stopPropagation(); return; }
    if (event.key !== 'Escape' || !(homeState.edit || model().pulled)) return;
    event.stopPropagation();
    if (homeState.edit) closeEditor();
    else putBack();
  };

  // Swipe with a finger or the mouse. The books follow until you let go; pan-y in the CSS
  // leaves up and down to the page.
  let drag = null;
  const onPointerDown = event => {
    swiped = false;
    if (page.dataset.scene === 'shelve') return; // a tap skips it; a swipe would change the book behind it
    if (event.button || model().pulled || model().reading.length < 2) return;
    drag = { id: event.pointerId, x: event.clientX, dx: 0, held: false };
  };
  const onPointerMove = event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.dx = event.clientX - drag.x;
    if (!drag.held && Math.abs(drag.dx) > 8) {
      drag.held = true;
      stage.dataset.dragging = 'true';
      stage.setPointerCapture?.(event.pointerId);
    }
    if (drag.held) stage.style.setProperty('--drag', `${drag.dx}px`);
  };
  const onPointerEnd = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const { dx, held } = drag;
    drag = null;
    delete stage.dataset.dragging;
    stage.style.removeProperty('--drag');
    if (!held) return;
    swiped = event.type === 'pointerup';
    win.setTimeout(() => { swiped = false; }, 0); // the click this drag makes comes before this
    if (swiped && Math.abs(dx) >= SWIPE) {
      const { reading, front } = model();
      bringToFront(stepFront(reading, front.id, dx < 0 ? 1 : -1).id);
    }
  };
  const noNativeDrag = event => event.preventDefault();

  root.addEventListener('click', onClick, true);
  page.addEventListener('input', onInput);
  page.addEventListener('submit', onSubmit);
  page.addEventListener('keydown', onKeyDown);
  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointermove', onPointerMove);
  stage.addEventListener('pointerup', onPointerEnd);
  stage.addEventListener('pointercancel', onPointerEnd);
  stage.addEventListener('dragstart', noNativeDrag);

  page.querySelectorAll('.home-book').forEach(fitCoverShape);
  fitShelf(page);
  // The shelf itself, not the window: the sidebar appearing takes room too.
  const row = page.querySelector('.home-spines');
  const roomWatch = row && win.ResizeObserver ? new win.ResizeObserver(() => fitShelf(page)) : null;
  if (row) roomWatch?.observe(row);
  keepWall();
  paint();

  // A book added from here arrives once its dialog has closed, which is a redraw or two later.
  const onAdded = event => { homeState.arrivingId = event.detail?.id || null; };
  win.addEventListener?.('libriq:book:added', onAdded);
  const onLeaving = event => { homeState.arrivingFrom = event.detail; };
  win.addEventListener?.('libriq:book:leaving-dialog', onLeaving);
  const mark = takeMark();
  const arriving = homeState.arrivingId;
  if (arriving && !doc.querySelector('#addBookModal:not([hidden])')) {
    homeState.arrivingId = null;
    const isFront = model().front?.id === arriving;
    const from = homeState.arrivingFrom;
    homeState.arrivingFrom = null;
    startScene(root, isFront ? { kind: 'land', id: arriving } : { kind: 'shelve', id: arriving, opens: from ? 'slot' : 'above', from });
  } else if (mark && !arriving) {
    startScene(root, { kind: 'open', mark });
  } else {
    playScene(page);
  }

  const stopTilt = mountTilt(page, stage, win);
  const stopTheme = watchTheme(doc);
  const stopSpines = watchSpines(page, doc);

  return () => {
    live = false;
    stopScene(page);
    // Gone to another page: the wall there is that page's.
    win.setTimeout?.(() => { if (!doc.querySelector?.('#dashboardPage')) settleWall(); }, 0);
    win.removeEventListener?.('libriq:book:added', onAdded);
    win.removeEventListener?.('libriq:book:leaving-dialog', onLeaving);
    stopTilt();
    roomWatch?.disconnect();
    root.removeEventListener('click', onClick, true);
    stopTheme();
    stopSpines();
    clearStatusBar(doc);
  };
}
