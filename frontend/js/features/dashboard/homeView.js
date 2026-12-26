// Home as markup: the book you are reading on a shelf, where you are in it, and the rest of
// your books below. Pure functions; homeRoom.js brings it to life.
import { Utils } from '../../utils.js';
import { knownCoverColor } from '../../shared/coverColor.js';
import { spineColors } from '../../shared/roomColor.js';
import { renderWall } from './homeWall.js';
import { spineLabel } from '../library/libraryDesign.js';

const MAX_SPINES = 60;

const touched = book => new Date(book.dateUpdated || book.dateStarted || book.dateAdded || 0).getTime() || 0;
const byRecent = (a, b) => touched(b) - touched(a);
const esc = value => Utils.sanitize(value);
const pageCountOf = book => Math.max(0, Math.floor(Number(book?.pageCount) || 0));
const currentPageOf = book => Math.max(0, Math.floor(Number(book?.currentPage) || 0));

// `pulledId` is a book taken off the lower shelf to look at. It stands in front, alone, until
// it goes back or you start reading it.
export function homeModel(books, frontId = null, pulledId = null) {
  const all = (books || []).filter(Boolean).slice().sort(byRecent);
  const reading = all.filter(book => book.status === 'reading');
  const shelf = all.filter(book => book.status !== 'reading');
  const pulled = shelf.find(book => book.id === pulledId) || null;
  const front = pulled || reading.find(book => book.id === frontId) || reading[0] || null;
  return {
    state: pulled ? 'pulled' : front ? 'reading' : all.length ? 'idle' : 'empty',
    reading,
    front,
    pulled,
    shelf,
    total: all.length,
    hasWishlist: all.some(book => book.status === 'wishlist'),
  };
}

// Where a book stands relative to the front one, going round: 0 in front, 1 to its right,
// -1 to its left, further out is off stage.
export function ringOffset(index, frontIndex, count) {
  const left = Math.floor((count - 1) / 2);
  return ((((index - frontIndex + left) % count) + count) % count) - left;
}

export function stepFront(reading, frontId, direction) {
  const index = Math.max(0, reading.findIndex(book => book.id === frontId));
  return reading[(index + direction + reading.length) % reading.length];
}

// A whole page inside the book, or null when what was typed isn't a page.
export function clampPage(value, pageCount) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const page = Math.floor(Number(value));
  if (!Number.isFinite(page)) return null;
  return Math.max(0, Math.min(page, pageCountOf({ pageCount }) || 99999));
}

export function saveLabel(page, pageCount) {
  if (page === null) return 'Save page';
  return pageCount > 0 && page >= pageCount ? 'Finish the book' : `Save page ${page}`;
}

// `finish` is when you will finish it, in words, or nothing when that isn't known yet.
export function renderPanel(book, edit = null, finish = '') {
  const pages = pageCountOf(book);
  const current = pages ? Math.min(currentPageOf(book), pages) : currentPageOf(book);
  if (edit) {
    const page = edit.page === null ? null : clampPage(edit.page, pages);
    return `
      <form class="home-edit" id="homePageForm" data-book-id="${esc(book.id)}" novalidate>
        <h2 class="sr-only">Update ${esc(book.title)}</h2>
        <div class="home-edit-head">
          <label class="home-question" for="homePageInput">What page are you on?</label>
          <button class="home-link" type="button" data-action="cancel-page">Cancel</button>
        </div>
        <div class="home-stepper">
          <button class="home-step" type="button" data-action="step-page" data-step="-1" aria-label="One page back"><span class="home-icon home-icon--minus" aria-hidden="true"></span></button>
          <input class="home-page-input" id="homePageInput" name="page" type="number" aria-describedby="homePageError" inputmode="numeric" min="0"${pages ? ` max="${pages}"` : ''} step="1" value="${page ?? ''}" autocomplete="off" />
          <button class="home-step" type="button" data-action="step-page" data-step="1" aria-label="One page on"><span class="home-icon home-icon--plus" aria-hidden="true"></span></button>
        </div>
        <p class="home-error" id="homePageError" role="alert"></p>
        ${pages ? `<input class="home-range" id="homePageRange" type="range" aria-label="Page, by sliding" min="0" max="${pages}" value="${page ?? 0}" />
        <div class="home-pages"><span>0</span><span>${pages}</span></div>` : ''}
        <button class="home-btn" id="homePageSave" type="submit">${saveLabel(page, pages)}</button>
        <button class="home-btn home-btn--quiet" type="button" data-action="finish-book" data-book-id="${esc(book.id)}">Finished it</button>
      </form>`;
  }
  const pct = Utils.readingProgress(current, pages);
  const where = pages ? `Page ${current} of ${pages}` : `Page ${current}`;
  const left = pages - current;
  return `
    <h2 class="home-title">${esc(book.title)}</h2>
    <p class="home-author">${esc(book.author || 'Unknown author')}</p>
    ${pages ? `<div class="home-progress" role="progressbar" aria-label="Reading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${where}"><span style="width:${pct}%"></span></div>` : ''}
    <div class="home-pages"><span>${where}</span>${pages ? `<span>${left} ${left === 1 ? 'page' : 'pages'} left</span>` : ''}</div>
    ${finish ? `<p class="home-finish">${esc(finish)}</p>` : ''}
    <button class="home-btn" type="button" data-action="edit-page" data-book-id="${esc(book.id)}">Update page</button>
    <button class="home-link home-details" type="button" data-action="show-book-details" data-book-id="${esc(book.id)}">See details</button>`;
}

// The words for a book off the shelf: what it is to you, and the one thing to do next.
export function renderPulled(book) {
  const id = esc(book.id);
  const pages = pageCountOf(book);
  const wanted = book.status === 'wishlist';
  return `
    <h2 class="home-title">${esc(book.title)}</h2>
    <p class="home-author">${esc(book.author || 'Unknown author')}</p>
    <div class="home-pages"><span>${Utils.statusLabel(book.status)}</span>${pages ? `<span>${pages} ${pages === 1 ? 'page' : 'pages'}</span>` : ''}</div>
    ${wanted ? `<button class="home-btn" type="button" data-action="start-reading" data-book-id="${id}">Start Reading</button>` : `<button class="home-btn" type="button" data-action="show-book-details" data-book-id="${id}">See details</button>`}
    <div class="home-pulled-links">${wanted ? `<button class="home-link" type="button" data-action="show-book-details" data-book-id="${id}">See details</button>` : ''}<button class="home-link" type="button" data-action="put-back">Put it back</button></div>`;
}

// What is said while a finished book takes its bow. `count` is how many you finished this year.
export function finishedWords(book, count = 0) {
  const pages = pageCountOf(book);
  const ending = [11, 12, 13].includes(count % 100) ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[count % 10] || 'th';
  return {
    title: `You finished ${book.title}`,
    line: [pages && `${pages} ${pages === 1 ? 'page' : 'pages'}.`, count > 0 && `Your ${count === 1 ? 'first' : `${count}${ending}`} book this year.`].filter(Boolean).join(' '),
  };
}

export function renderStage(model) {
  if (!model.front) {
    return `<button class="home-slot" type="button" data-action="open-search" aria-label="Add a book"><span class="home-icon home-icon--plus" aria-hidden="true"></span></button>`;
  }
  const standing = model.pulled ? [model.pulled] : model.reading;
  const frontIndex = standing.indexOf(model.front);
  // On a wide shelf there is a place left for the next book, unless three are being read.
  const next = !model.pulled && standing.length < 3 ? '<button class="home-slot home-slot--next" type="button" data-action="open-search" aria-label="Add a book"><span class="home-icon home-icon--plus" aria-hidden="true"></span></button>' : '';
  return standing.map((book, i) => {
    const offset = ringOffset(i, frontIndex, standing.length);
    return `<button class="home-book" type="button" ${bookPlace(book, offset)}>${Utils.buildCover(book, Math.abs(offset) <= 1 ? 'cover-xl' : 'cover-md', { threeD: true })}</button>`;
  }).join('') + next;
}

// The attributes that change when a book moves to or from the front.
export function placeOf(book, offset) {
  const front = offset === 0;
  return {
    action: front ? 'show-book-details' : 'front-book',
    label: front ? `Details for ${book.title}` : `Bring ${book.title} to the front`,
    place: front ? 'front' : Math.abs(offset) === 1 ? 'side' : 'away',
    offset,
  };
}

function bookPlace(book, offset) {
  const { action, label, place } = placeOf(book, offset);
  return `data-action="${action}" data-book-id="${esc(book.id)}" data-place="${place}" style="--o:${offset}" aria-label="${esc(label)}"`;
}

// The height comes from the book itself, so a shelf looks the same every time.
export function spineSize(book) {
  let hash = 0;
  for (const letter of String(book.id || book.title || 'book')) hash = (hash << 5) - hash + letter.charCodeAt(0);
  const width = Math.round(Math.min(44, Math.max(24, 16 + pageCountOf(book) * 0.034)));
  return `--w:${width}px;--h:${96 + (Math.abs(hash) % 24)}px`;
}

// The Library draws the same spines, with its own action and a few more marks on them.
// `tip` names the book on a label of our own instead of the browser's.
export function renderSpine(book, { out = false, action = 'pull-book', star = false, lean = false, tip = false } = {}) {
  const { spine, title } = spineColors(knownCoverColor(book));
  const label = esc(spineLabel(book));
  return `<li${lean ? ' data-lean="true"' : ''}><button class="home-spine" type="button" data-action="${action}" data-book-id="${esc(book.id)}"${out ? ' data-out="true"' : ''} aria-label="${label}" ${tip ? 'data-tip' : 'title'}="${label}" style="--spine:${spine};--spine-ink:${title};${spineSize(book)}"><span aria-hidden="true">${esc(book.title)}</span>${star ? '<i class="shelf-star" aria-hidden="true"></i>' : ''}</button></li>`;
}

function renderInvite(model) {
  if (model.state === 'idle') {
    return `
      <h2 class="home-title">What’s next?</h2>
      <p class="home-author">Mark a book as reading and it takes its place here.</p>
      ${model.hasWishlist ? `<button class="home-btn" type="button" data-action="navigate" data-route="recommendations">Help me choose</button>
      <button class="home-btn home-btn--quiet" type="button" data-action="navigate" data-route="wishlist">Choose from Want to Read</button>` : `<button class="home-btn" type="button" data-action="navigate" data-route="library">Choose from your library</button>
      <button class="home-btn home-btn--quiet" type="button" data-action="open-search">Add a new book</button>`}`;
  }
  return `
    <h2 class="home-title">What are you reading?</h2>
    <p class="home-author">Add it and it takes its place on your shelf.</p>
    <button class="home-field" type="button" data-action="open-search"><span class="home-icon home-icon--search" aria-hidden="true"></span>Title, author or ISBN</button>
    <button class="home-link home-link--center" type="button" data-action="import-goodreads">Bring your books from Goodreads</button>`;
}

const NOTICES = {
  offline: 'You’re offline. Changes save on this device and sync when you’re back.',
  'sync-error': 'Your last changes haven’t synced. <button class="home-link" type="button" data-action="navigate" data-route="settings">See sync settings</button>',
};

export function renderHome(model, { edit = null, notice = '', wall = null, finish = '' } = {}) {
  const editing = edit && model.front && edit.bookId === model.front.id ? edit : null;
  const spines = model.shelf.slice(0, MAX_SPINES).map(book => renderSpine(book, { out: book === model.pulled })).join('');
  return `
    <div class="page dashboard-page" id="dashboardPage" data-state="${model.state}">
      <h1 class="sr-only">Home</h1>
      <section class="home-now" aria-label="Reading now">
        <div class="home-stage" id="homeStage">${renderStage(model)}</div>
        <div class="home-ledge" aria-hidden="true"></div>
        <div class="home-panel">
          ${NOTICES[notice] ? `<p class="home-notice" role="status">${NOTICES[notice]}</p>` : ''}
          <div id="homePanel">${model.pulled ? renderPulled(model.pulled) : model.front ? renderPanel(model.front, editing, finish) : renderInvite(model)}</div>
        </div>
        <p class="sr-only" id="homeSaid" role="status"></p>
      </section>
      ${renderWall(wall)}
      <section class="home-shelf" aria-labelledby="homeShelfTitle">
        <div class="home-shelf-head">
          <h2 class="home-shelf-title" id="homeShelfTitle">Your shelf</h2>
          ${model.total ? `<button class="home-link home-link--plain" type="button" data-action="navigate" data-route="library">${model.total} ${model.total === 1 ? 'book' : 'books'}</button>` : ''}
        </div>
        ${spines ? '' : `<p class="home-shelf-empty">Every book you add stands here.</p>`}
        <ul class="home-spines">${spines}${model.total ? '<li><button class="home-spine home-spine--add" type="button" data-action="open-search" aria-label="Add a book" title="Add a book"><span class="home-icon home-icon--plus" aria-hidden="true"></span></button></li>' : ''}</ul>
        <div class="home-ledge" aria-hidden="true"></div>
      </section>
    </div>`;
}
