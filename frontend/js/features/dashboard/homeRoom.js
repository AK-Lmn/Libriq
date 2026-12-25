// Brings Home to life: the wall takes the cover's colour, you swipe between the books you are
// reading, and the page number is changed in place. homeView.js draws; this only listens.
import { Storage } from '../../storage.js';
import { knownCoverColor, readCoverColor } from '../../shared/coverColor.js';
import { fitCoverShape } from '../../shared/coverShape.js';
import { roomColors, spineColors } from '../../shared/roomColor.js';
import { clampPage, homeModel, placeOf, renderPanel, ringOffset, saveLabel, stepFront } from './homeView.js';

const SWIPE = 40; // px before a drag counts as a swipe
const NEW_ROOM = [74, 86, 143]; // the wall when there is no book to take a colour from

// Kept outside the markup, so a redraw (a sync finishing, say) keeps the book you swiped to
// and the page you were typing.
export const homeState = { frontId: null, edit: null };

const model = () => homeModel(Storage.getBooks(), homeState.frontId);

function setRoom(rgb, doc) {
  const style = doc.body?.style;
  if (!style?.setProperty) return;
  for (const theme of ['dark', 'light']) {
    for (const [name, value] of Object.entries(roomColors(rgb, theme))) style.setProperty(`--room-${theme}-${name.toLowerCase()}`, value);
  }
  tintStatusBar(doc);
}

function tintStatusBar(doc) {
  const light = doc.documentElement?.dataset?.theme === 'light';
  const wall = doc.body?.style?.getPropertyValue?.(`--room-${light ? 'light' : 'dark'}-wall`);
  if (wall) doc.querySelector?.('meta[name="theme-color"]')?.setAttribute('content', wall);
}

export function mountHome(root, actions = {}) {
  const page = root?.querySelector?.('#dashboardPage');
  if (!page) return () => {};
  const doc = root.ownerDocument || document;
  const win = doc.defaultView || globalThis;
  const stage = page.querySelector('#homeStage');
  const panel = page.querySelector('#homePanel');
  let live = true;

  const paintRoom = () => {
    const { front } = model();
    setRoom(front ? knownCoverColor(front) : NEW_ROOM, doc);
    if (front) readCoverColor(front, { doc }).then(rgb => { if (rgb && live && model().front?.id === front.id) setRoom(rgb, doc); });
  };

  const showPanel = () => {
    const { front } = model();
    if (front) panel.innerHTML = renderPanel(front, homeState.edit);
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
    paintRoom();
    page.querySelector('#homeSaid').textContent = `${front.title}, page ${Number(front.currentPage) || 0}`;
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

  const handlers = {
    'front-book': el => bringToFront(el.dataset.bookId),
    'edit-page': () => {
      const { front } = model();
      if (!front) return;
      homeState.edit = { bookId: front.id, page: Number(front.currentPage) || 0 };
      showPanel();
      const input = panel.querySelector('#homePageInput');
      input.focus({ preventScroll: true });
      input.select?.();
    },
    'cancel-page': closeEditor,
    'step-page': el => setPage((homeState.edit?.page ?? 0) + Number(el.dataset.step)),
    'finish-book': el => {
      homeState.edit = null;
      actions.finishBook?.(el.dataset.bookId);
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
    const changed = next !== (Number(front.currentPage) || 0);
    closeEditor();
    if (changed) actions.savePage?.(front.id, next);
    focusMain(); // saving the last page finishes the book, and the next one takes its place
  };

  const onKeyDown = event => {
    if (event.key === 'Escape' && homeState.edit) {
      event.stopPropagation();
      closeEditor();
    }
  };

  // Swipe with a finger or the mouse. The books follow until you let go; pan-y in the CSS
  // leaves up and down to the page.
  let drag = null;
  const onPointerDown = event => {
    swiped = false;
    if (event.button || model().reading.length < 2) return;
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
  paintRoom();

  const themeWatch = win.MutationObserver && new win.MutationObserver(() => tintStatusBar(doc));
  themeWatch?.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // Spines take their cover's colour as they come into view, so a big library doesn't fetch
  // every cover at once.
  const spineWatch = win.IntersectionObserver && new win.IntersectionObserver(entries => entries.filter(entry => entry.isIntersecting).forEach(({ target }) => {
    spineWatch.unobserve(target);
    readCoverColor(Storage.getBookById(target.dataset.bookId), { doc }).then(rgb => {
      if (!rgb || !live) return;
      const { spine, title } = spineColors(rgb);
      target.style.setProperty('--spine', spine);
      target.style.setProperty('--spine-ink', title);
    });
  }));
  if (spineWatch) page.querySelectorAll('.home-spine[data-book-id]').forEach(el => spineWatch.observe(el));

  return () => {
    live = false;
    root.removeEventListener('click', onClick, true);
    themeWatch?.disconnect();
    spineWatch?.disconnect();
    const base = win.getComputedStyle?.(doc.documentElement).getPropertyValue('--bg').trim();
    if (base) doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', base);
  };
}
