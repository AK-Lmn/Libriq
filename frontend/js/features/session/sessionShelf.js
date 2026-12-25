// The signed-out page's shelf and its book search: picking a book brings it forward, the wall
// takes its colour, and it is kept until an account claims it (services/pendingIntents.js).
import { BookAPI } from '../../api/index.js';
import { Navigation } from '../../navigation.js';
import { Utils } from '../../utils.js';
import { motionAllowed } from '../../motion.js';
import { dropPendingBook, peekPendingBook, savePendingBook } from '../../services/pendingIntents.js';
import { fitCoverShape } from '../../shared/coverShape.js';
import { MIN_SEARCH_LENGTH } from '../../shared/searchQuery.js';
import { playResults } from '../addBook/addBookMotion.js';
import { paintRoom, tintStatusBar } from '../dashboard/homeRoom.js';
import { playArrival, playPick } from './sessionMotion.js';
import { SHOWCASE, bringForward, renderFound, renderStageBooks, shelfLabel } from './sessionView.js';

export function shelfNow() {
  const picked = peekPendingBook();
  return { ...(picked ? bringForward(SHOWCASE, 0, picked) : { ring: SHOWCASE, front: 0 }), picked: Boolean(picked) };
}

export function mountShelf(page, { arriving = false } = {}) {
  if (!page) return;
  let { ring, front } = shelfNow();
  const stage = document.getElementById('sessionStage');
  const moving = () => motionAllowed(window);
  const paint = () => paintRoom(document, () => { if (page.isConnected) tintStatusBar(document); }, ring[front]);

  const showStage = () => {
    const picked = Boolean(peekPendingBook());
    stage.querySelectorAll('.home-book').forEach((el, i) => {
      const drawn = document.createElement('template');
      drawn.innerHTML = renderStageBooks(ring, front, picked, Utils);
      const next = drawn.content.children[i];
      for (const name of ['data-place', 'style', 'aria-label', 'aria-pressed']) el.setAttribute(name, next.getAttribute(name));
      if (el.dataset.book !== String(ring[i].title)) {
        el.dataset.book = ring[i].title;
        el.innerHTML = next.innerHTML;
        fitCoverShape(el);
      }
    });
    document.getElementById('sessionShelfName').textContent = shelfLabel(picked);
    const form = document.getElementById('emailAuthForm');
    if (form) Navigation.setEmailAuthMode?.(form.dataset.authMode);
    paint();
  };

  const pick = book => {
    const before = ring;
    ({ ring, front } = bringForward(ring, front, book));
    savePendingBook(book);
    showStage();
    if (moving()) playPick(page, { isNew: ring !== before });
  };

  stage.addEventListener('click', event => {
    const index = Number(event.target.closest('.home-book')?.dataset.index ?? -1);
    if (index < 0) return;
    if (index === front && peekPendingBook()) {
      dropPendingBook(); // a second tap puts it back
      showStage();
    } else pick(ring[index]);
  });
  stage.querySelectorAll('.home-book').forEach((el, i) => { el.dataset.book = ring[i].title; fitCoverShape(el); });
  paint();
  if (arriving && moving()) playArrival(page);

  // Finding a book of your own.
  const findInput = document.getElementById('sessionDemoInput');
  const findClear = document.getElementById('sessionDemoClear');
  const findStatus = document.getElementById('sessionDemoStatus');
  const findResults = document.getElementById('sessionDemoResults');
  let findTimer = null;
  let findRun = 0;
  let found = [];

  const showFound = (books, status = '') => {
    found = books;
    findResults.innerHTML = renderFound(books, Utils);
    findResults.hidden = !books.length;
    findStatus.textContent = status;
    findResults.querySelectorAll('.add-result-book').forEach(fitCoverShape);
    if (books.length && moving()) playResults([...findResults.children]);
  };

  const find = async query => {
    const q = (query || '').trim();
    const run = ++findRun; // an older, slower search must not replace a newer one
    if (q.length < MIN_SEARCH_LENGTH) {
      showFound([]);
      return;
    }
    findStatus.textContent = 'Looking…';
    try {
      const books = await BookAPI.searchBooks(q);
      if (run !== findRun) return;
      const top = (books || []).filter(book => book?.title).slice(0, 3);
      showFound(top, top.length ? '' : `Nothing found for “${q}”. Try the author, or fewer words.`);
    } catch (err) {
      if (run !== findRun) return;
      showFound([], 'Search isn’t working right now. Try again in a moment.');
      console.warn('[Libriq] Demo search error:', err);
    }
  };

  findInput.addEventListener('input', () => {
    clearTimeout(findTimer);
    findClear.hidden = !findInput.value;
    findTimer = setTimeout(() => find(findInput.value), 350);
  });
  findClear.addEventListener('click', () => {
    clearTimeout(findTimer);
    findInput.value = '';
    findClear.hidden = true;
    find('');
    findInput.focus();
  });
  findResults.addEventListener('click', event => {
    const book = found[Number(event.target.closest('[data-index]')?.dataset.index)];
    if (!book) return;
    pick(book);
    // Show the book on the shelf, with the heading that names it read next.
    document.getElementById('sessionAuthTitle').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: moving() ? 'smooth' : 'auto' });
  });
  document.getElementById('sessionFindLink').addEventListener('click', () => {
    document.getElementById('sessionFinds').scrollIntoView({ behavior: moving() ? 'smooth' : 'auto', block: 'start' });
    findInput.focus({ preventScroll: true });
  });
}
