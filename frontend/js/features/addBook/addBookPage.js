// The page a book goes through on its way to a shelf: one you found, or one you write in
// yourself. Changing your page happens in the same room. addBookView.js draws it.
import { motionAllowed } from '../../motion.js';
import { knownCoverColor, readCoverColor } from '../../shared/coverColor.js';
import { fitCoverShape } from '../../shared/coverShape.js';
import { clearFieldErrors, showFieldErrors } from '../../shared/fieldErrors.js';
import { coverStatusBar, paintWalls, uncoverStatusBar, wallColor } from '../../shared/roomPaint.js';
import { watchScroll } from '../../shared/scrolledBar.js';
import { playArrival } from '../bookDetails/bookDetailsMotion.js';
import { safeLink, shelfName } from '../bookDetails/bookDetailsView.js';
import { clampPage, saveLabel } from '../dashboard/homeView.js';
import { playShelfChange } from './addBookMotion.js';
import { addLabel, readAddForm, readEditForm, renderByHand, renderChosen, renderEdit, renderUpdatePage } from './addBookView.js';

const SETTLE = 600; // ms without typing before the cover and the wall take their colour

export function createAddBookPage({ utils, actions = {}, documentRoot } = {}) {
  const doc = documentRoot || globalThis.document;
  const win = doc?.defaultView || globalThis;
  const modal = () => doc.getElementById('addBookModal');
  const find = selector => modal().querySelector(selector);
  const moves = () => motionAllowed(win);

  let shown = null; // { kind, book, onAdded, onClosed, onSaved }
  let boundModal = null;
  let markScrolled = null;
  let settling = 0;

  function paint(book) {
    const el = modal();
    const mine = shown;
    const apply = rgb => {
      paintWalls(el.style, rgb);
      coverStatusBar(doc, wallColor(el, doc));
    };
    apply(knownCoverColor(book));
    readCoverColor(book, { doc }).then(rgb => { if (rgb && shown === mine && mine) apply(rgb); });
  }

  // However it closes: the way back, Escape, or saving.
  function leave() {
    win.clearTimeout(settling);
    const closed = shown?.onClosed;
    shown = null;
    uncoverStatusBar(doc);
    closed?.();
  }

  function close() {
    if (!shown) return;
    leave();
    utils.hide(modal());
  }

  function open(kind, book, html, { title, back, focus, from = null, onAdded = null, onClosed = null, onSaved = null }) {
    const el = modal();
    bind(el);
    shown = { kind, book, onAdded, onClosed, onSaved };
    doc.getElementById('addBookModalTitle').textContent = title;
    doc.getElementById('addBookBody').innerHTML = html;
    const place = back || actions.placeName?.() || 'Back';
    const button = doc.getElementById('closeAddBook');
    button.innerHTML = `<span class="home-icon home-icon--chevron" aria-hidden="true"></span><span>${utils.sanitize(place)}</span>`;
    button.setAttribute('aria-label', place === 'Back' ? 'Back' : `Back to ${place}`);
    fitCoverShape(find('.book-details-book'));
    paint(book);
    utils.show(el, { initialFocus: focus });
    el.scrollTop = 0;
    markScrolled();
    if (moves()) playArrival(el, from, doc);
  }

  const openChosen = (book, options = {}) => open('chosen', book, renderChosen(book, { utils }), { ...options, title: 'Add a book', focus: 'input[name="status"]:checked' });
  const openByHand = (known, options = {}) => {
    const book = { title: '', author: '', ...known }; // the wall and the blank cover share a colour
    open('hand', book, renderByHand(book, { utils }), { ...options, title: 'Add a book by hand', focus: '#manualTitleInput' });
  };
  const openEdit = (book, options = {}) => open('edit', book, renderEdit(book, { utils }), { ...options, title: `Edit ${book.title}`, focus: '#manualTitleInput' });
  const openUpdatePage = (book, options = {}) => open('page', book, renderUpdatePage(book, { utils }), { ...options, title: `Update page: ${book.title}`, focus: '#progressPageInput' });

  function pickShelf(status) {
    const change = () => {
      doc.getElementById('addShelfName').textContent = shelfName(status);
      doc.getElementById('pageProgressGroup').hidden = status !== 'reading';
      doc.getElementById('ratingGroup').hidden = status !== 'finished';
      if (shown.kind === 'edit') {
        doc.getElementById('startedGroup').hidden = status === 'wishlist';
        doc.getElementById('finishedGroup').hidden = status !== 'finished';
      } else doc.getElementById('addBookSubmit').textContent = addLabel(status);
      clearFieldErrors(['currentPageInput', 'startedInput', 'finishedInput'].map(id => doc.getElementById(id)).filter(Boolean));
    };
    if (moves()) playShelfChange(modal(), change);
    else change();
  }

  function rate(value) {
    const input = doc.getElementById('ratingInput');
    const rating = Number(input.value) === value ? 0 : value;
    input.value = rating || '';
    modal().querySelectorAll('#addBookStars [data-rating]').forEach(star => {
      const at = Number(star.dataset.rating);
      star.classList.toggle('filled', at <= rating);
      star.setAttribute('aria-pressed', String(at === rating));
    });
  }

  function unfold(button) {
    doc.getElementById(button.getAttribute('aria-controls')).hidden = false;
    button.hidden = true;
  }

  // The cover writes itself as you type. Its colour comes from the whole title, so that waits
  // for a pause; otherwise the room would change with every letter.
  function writeCover() {
    const title = doc.getElementById('manualTitleInput').value.trim();
    const author = doc.getElementById('manualAuthorInput').value.trim();
    const cover = find('.book-cover-placeholder');
    if (cover) {
      const line = name => cover.querySelector(`.${name}`) || cover.appendChild(Object.assign(doc.createElement('span'), { className: name }));
      line('cover-title').textContent = title;
      line('cover-author').textContent = author;
    }
    win.clearTimeout(settling);
    settling = win.setTimeout(() => {
      const book = { title, author, coverUrl: safeLink(doc.getElementById('manualCoverInput').value) };
      const box = find('.book-details-book');
      box.innerHTML = utils.buildCover(book, 'cover-xl', { threeD: true, spineText: true });
      fitCoverShape(box);
      paint(book);
    }, SETTLE);
  }

  function setPage(value, from) {
    const pages = shown.book.pageCount || 0;
    const page = clampPage(value, pages);
    const input = doc.getElementById('progressPageInput');
    const range = doc.getElementById('progressPageRange');
    if (from !== input || (page !== null && Number(value) > page)) input.value = page ?? '';
    if (range && from !== range) range.value = page ?? 0;
    if (page !== null) clearFieldErrors([input]);
    doc.getElementById('progressSave').textContent = saveLabel(page, pages);
  }

  function saveProgress() {
    const input = doc.getElementById('progressPageInput');
    const page = clampPage(input.value, shown.book.pageCount);
    if (page === null) {
      showFieldErrors([[input, { message: 'Type a page number to save it.' }]]);
      return;
    }
    const { id } = shown.book;
    close();
    actions.savePage?.(id, page);
  }

  function pointAt(problems) {
    if (problems.some(([id]) => doc.getElementById(id).closest('#addMoreFields[hidden]'))) unfold(find('[data-action="show-add-more"]'));
    showFieldErrors(problems.map(([id, message]) => [doc.getElementById(id), { message }]));
  }

  // Home lets the book fly on from here to its shelf.
  function tellWhereFrom() {
    const box = find('.book-3d')?.getBoundingClientRect();
    if (!moves() || !box?.width || box.bottom < 0 || box.top > win.innerHeight) return;
    const { left, top, width, height } = box;
    win.dispatchEvent(new win.CustomEvent('libriq:book:leaving-dialog', { detail: { left, top, width, height, wall: wallColor(modal(), doc) } }));
  }

  function saveBook(form) {
    const { kind, book, onAdded, onSaved } = shown;
    const byHand = kind === 'hand';
    const values = Object.fromEntries(new win.FormData(form));
    if (kind === 'edit') {
      const { patch, problems } = readEditForm(values, book);
      if (problems.length) { pointAt(problems); return; }
      const changed = Object.keys(patch).length > 0;
      if (changed && !actions.saveEdit?.(book.id, patch)) return; // storage has said why
      close();
      if (changed) onSaved?.();
      return;
    }
    const { fields, problems } = readAddForm(values, { byHand, pageCount: book.pageCount });
    if (problems.length) { pointAt(problems); return; }
    const saved = actions.addBook?.(byHand ? fields : { ...book, ...fields }, { byHand });
    if (!saved) return; // storage has said why
    tellWhereFrom();
    close();
    onAdded?.();
    actions.added?.(saved);
  }

  const handlers = {
    'set-add-rating': el => rate(Number(el.dataset.rating)),
    'show-add-tags': el => { unfold(el); doc.getElementById('tagsInput').focus(); },
    'show-add-more': el => { unfold(el); doc.getElementById('manualCoverInput').focus(); },
    'step-progress': el => setPage((clampPage(doc.getElementById('progressPageInput').value, shown.book.pageCount) ?? 0) + Number(el.dataset.step)),
    'finish-progress': () => {
      const { id } = shown.book;
      close();
      actions.finishBook?.(id);
    },
  };

  function bind(el) {
    if (boundModal === el) return;
    boundModal = el;
    markScrolled = watchScroll(el);
    doc.getElementById('closeAddBook').addEventListener('click', close);
    el.addEventListener('dialog:close', event => { if (event.target === el) leave(); });
    el.addEventListener('click', event => {
      const trigger = event.target.closest('[data-action]');
      if (shown && trigger) handlers[trigger.dataset.action]?.(trigger);
    });
    el.addEventListener('change', event => { if (event.target.name === 'status') pickShelf(event.target.value); });
    el.addEventListener('input', event => {
      const { id } = event.target;
      if (['manualTitleInput', 'manualAuthorInput', 'manualCoverInput'].includes(id)) writeCover();
      if (['progressPageInput', 'progressPageRange'].includes(id)) setPage(event.target.value, event.target);
    });
    el.addEventListener('submit', event => {
      event.preventDefault();
      if (!shown) return;
      if (event.target.id === 'progressForm') saveProgress();
      if (event.target.id === 'addBookForm') saveBook(event.target);
    });
  }

  return { openChosen, openByHand, openEdit, openUpdatePage, close };
}
