// The Library as a bookcase, for phones: a shelf for each status (or year, author, own shelf),
// a shelf opened up, a book taken out, and search. Markup only; bookcase.js brings it to life.
import { Utils } from '../../utils.js';
import { readFraction } from '../../shared/book3d.js';
import { renderSpine, spineSize } from '../dashboard/homeView.js';
import { spineLabel } from './libraryDesign.js';
import { groupShelves, matchBooks, statusShelf, SHELF_SHOWS, SHELF_SORTS, SHELVES_BY } from './shelves.js';

export const SHELF_BATCH = 12; // shelves drawn at first, and with every "more"
export const COVER_BATCH = 60; // covers on an opened shelf, the same way
const ROW = { spines: 40, covers: 20 };
const ACROSS = 3;

const esc = value => Utils.sanitize(value);
const many = n => `${n} ${n === 1 ? 'book' : 'books'}`;
const icon = name => `<span class="home-icon home-icon--${name}" aria-hidden="true"></span>`;
const percent = book => (book.status === 'reading' ? Math.round(readFraction(book) * 100) : 0);

// `state`: status (a page for one status, always opened), open (a shelf's key), query (null when not searching), pulledId and from (a book off
// its shelf), limit (how much is drawn), found (what the web search has).
export function bookcaseModel(books, arrangement, state = {}, now = new Date()) {
  const all = (books || []).filter(Boolean);
  const shelves = groupShelves(all, { ...arrangement, now });
  const searching = typeof state.query === 'string';
  const query = searching ? state.query.trim() : '';
  const pulled = all.find(book => book.id === state.pulledId) || null;
  const opened = state.status ? statusShelf(all, state.status, arrangement) : shelves.find(shelf => shelf.key === state.open) || null;
  const from = pulled && ((state.status && opened.books.includes(pulled) && opened) || shelves.find(shelf => shelf.key === state.from && shelf.books.includes(pulled)) || shelves.find(shelf => shelf.books.includes(pulled)));
  return {
    view: pulled ? 'pulled' : query ? 'search' : opened ? 'open' : !all.length ? 'empty' : 'shelves',
    shelves, pulled, opened, from, searching, query, arrangement,
    typed: state.query || '',
    total: all.length,
    matches: query ? matchBooks([...new Set(shelves.flatMap(shelf => shelf.books))], query) : [],
    found: state.found || { status: 'idle', books: [] },
    limit: state.limit || 0,
    notice: state.notice || '',
  };
}

// A book standing cover out. `book-3d` inside it is what turns.
function renderCover(book, { mark = true, action = 'take-out', label = spineLabel(book) } = {}) {
  const read = percent(book);
  return `<button class="shelf-book" type="button" data-action="${action}" data-book-id="${esc(book.id)}" aria-label="${esc(label)}">${Utils.buildCover(book, 'cover-md', { threeD: true })}${mark && read ? `<span class="shelf-ribbon" aria-hidden="true">${read}%</span>` : ''}${mark && !read && book.isFavorite ? '<i class="shelf-star" aria-hidden="true"></i>' : ''}</button>`;
}

const HINTS = { reading: 'Books you start stand here.', wishlist: 'Books you want next go here.', earlier: 'Books you finish go here.', finished: 'Books you finish go here.', favorites: 'Books you mark as a favorite go here.', dnf: 'Books you stop reading go here.' };
const ADD = `<li><button class="shelf-slot" type="button" data-action="open-search" aria-label="Add a book">${icon('plus')}</button></li>`;

function renderShelf(shelf, { show, pulled = null, opens = true, index = 0 }) {
  const reading = shelf.key === 'reading';
  const covers = reading || show === 'covers';
  const books = shelf.books.slice(0, covers ? ROW.covers : ROW.spines);
  const standing = books.map((book, i) => {
    if (book === pulled) return `<li><span class="shelf-gap" style="${spineSize(book)}"></span></li>`;
    if (covers) return `<li>${renderCover(book)}</li>`;
    return renderSpine(book, { action: 'take-out', star: book.isFavorite, lean: !pulled && i === books.length - 1 && books.length > 2 && books.length < 7 });
  }).join('');
  const rest = shelf.books.length > books.length && opens ? `<li><button class="shelf-all" type="button" data-action="open-shelf" data-shelf="${esc(shelf.key)}">All ${shelf.books.length}</button></li>` : '';
  const id = `shelf-${index}`;
  const edge = `<span class="shelf-name">${esc(shelf.name)}</span><span class="shelf-count">${shelf.books.length}</span>`;
  return `
    <section class="shelf${covers ? ' shelf--covers' : ''}" data-shelf="${esc(shelf.key)}" aria-labelledby="${id}">
      <h2 class="shelf-edge" id="${id}">${opens && shelf.books.length ? `<button type="button" data-action="open-shelf" data-shelf="${esc(shelf.key)}" aria-label="${esc(shelf.name)}, ${many(shelf.books.length)}">${edge}${icon('chevron')}</button>` : `<span>${edge}</span>`}</h2>
      ${!standing && !reading && HINTS[shelf.key] ? `<p class="shelf-hint">${HINTS[shelf.key]}</p>` : ''}
      <ul class="home-spines shelf-row" data-row="${esc(shelf.key)}">${standing}${rest}${reading && opens ? ADD : ''}</ul>
      <div class="shelf-top" aria-hidden="true"></div>
    </section>`;
}

const inRows = books => Array.from({ length: Math.ceil(books.length / ACROSS) }, (_, i) => books.slice(i * ACROSS, (i + 1) * ACROSS));

function mark(book) {
  if (percent(book)) return `${percent(book)}%`;
  return Number(book.rating) > 0 ? `<i class="shelf-star" aria-hidden="true"></i>${Number(book.rating)}` : '';
}

const more = (left, word) => (left > 0 ? `<div class="shelf-more" id="shelfMore"><button class="home-link" type="button" data-action="show-more">Show more ${word} (${left} left)</button></div>` : '');

function renderNone({ key }) {
  const find = key === 'reading' || key === 'wishlist' ? '<br><button class="home-btn" type="button" data-action="open-search">Find a book</button>' : '';
  return `
    <div class="shelf shelf--none">
      <p class="shelf-hint">${HINTS[key]}${find}</p>
      <div class="shelf-top" aria-hidden="true"></div>
      <div class="shelf-edge" aria-hidden="true"></div>
    </div>`;
}

function renderOpened({ opened, limit }) {
  if (!opened.books.length) return renderNone(opened);
  const shown = opened.books.slice(0, Math.max(limit, COVER_BATCH));
  return `${inRows(shown).map(row => `
    <div class="shelf shelf--open">
      <ul class="shelf-grid">${row.map(book => `<li>${renderCover(book, { mark: false })}</li>`).join('')}</ul>
      <div class="shelf-top" aria-hidden="true"></div>
      <div class="shelf-edge shelf-marks" aria-hidden="true">${row.map(book => `<span class="shelf-mark">${mark(book)}</span>`).join('')}</div>
    </div>`).join('')}${more(opened.books.length - shown.length, 'books')}`;
}

const STATUS = { reading: 'Reading', wishlist: 'Want to read', finished: 'Finished', dnf: 'Set aside' };

function renderPulled({ pulled: book, from, arrangement }) {
  const id = esc(book.id);
  const pages = Math.max(0, Math.floor(Number(book.pageCount) || 0));
  const where = book.status === 'reading' && pages ? `page ${Math.min(pages, Number(book.currentPage) || 0)} of ${pages}` : pages ? `${pages} ${pages === 1 ? 'page' : 'pages'}` : '';
  const button = (action, label, className = 'home-btn') => `<button class="${className}" type="button" data-action="${action}" data-book-id="${id}">${label}</button>`;
  const next = { wishlist: button('start-reading', 'Start reading'), reading: button('update-progress', 'Update page') }[book.status];
  return `
    <section class="shelf shelf--stage" aria-label="Off the shelf">
      <div class="shelf-stage">${renderCover(book, { mark: false, action: 'show-book-details', label: `Details for ${book.title}` })}</div>
      <div class="shelf-top" aria-hidden="true"></div>
      <div class="shelf-edge" aria-hidden="true"></div>
    </section>
    <div class="shelf-words" id="shelfWords">
      <h2 class="home-title">${esc(book.title)}</h2>
      <div class="shelf-facts"><span>${esc(book.author || 'Unknown author')}</span><span>${[STATUS[book.status] || '', where].filter(Boolean).join(', ')}</span></div>
      ${next || button('show-book-details', 'See details')}
      <div class="home-pulled-links">${next ? button('show-book-details', 'See details', 'home-link') : ''}<button class="home-link" type="button" data-action="put-back">Put it back</button></div>
    </div>
    ${from ? renderShelf(from, { show: arrangement.show === 'covers' ? 'covers' : 'spines', pulled: book, opens: false }) : ''}`;
}

// Books by an author you searched for and already have come first, under their name.
export function foundGroups(matches, found, query) {
  const author = matches.find(book => book.author && matchBooks([{ author: book.author }], query).length)?.author;
  const theirs = author ? found.filter(book => String(book.author || '').toLowerCase().includes(author.toLowerCase())) : [];
  const others = found.filter(book => !theirs.includes(book));
  return [
    ...(theirs.length ? [{ title: `More by ${author}`, note: 'Not on your shelves yet', books: theirs }] : []),
    ...(others.length ? [{ title: theirs.length ? 'Also found' : 'Not on your shelves yet', note: '', books: others }] : []),
  ];
}

const byHand = '<button class="home-link" type="button" data-action="open-manual-entry">Add it by hand</button>';

export function renderFound({ matches, found, query }) {
  const { status, books } = found;
  if (status === 'idle' || status === 'busy') return '<p class="shelf-note" role="status">Looking for more books…</p>';
  if (status === 'offline') return `<p class="shelf-note" role="status">You’re offline, so this only looks on your shelves.</p>`;
  if (status === 'failed') return '<p class="shelf-note" role="status">The search for new books didn’t work.</p><button class="home-link" type="button" data-action="retry-search">Try again</button>';
  if (!books.length) return `<p class="shelf-note" role="status">${matches.length ? 'No other books found.' : `Nothing found for “${esc(query)}”.`}</p>${byHand}`;
  return `${foundGroups(matches, books, query).map(group => `
    <section class="shelf-found">
      <h2 class="home-shelf-title">${esc(group.title)}</h2>
      ${group.note ? `<p class="shelf-note">${group.note}</p>` : ''}
      ${inRows(group.books).map(row => `
        <div class="shelf shelf--open">
          <ul class="shelf-grid">${row.map(book => `<li><div class="shelf-book">${Utils.buildCover(book, 'cover-md', { threeD: true })}</div></li>`).join('')}</ul>
          <div class="shelf-top" aria-hidden="true"></div>
          <div class="shelf-edge shelf-marks">${row.map(book => `<button class="shelf-mark" type="button" data-action="add-found" data-found="${books.indexOf(book)}" aria-label="Add ${esc(book.title)} by ${esc(book.author || 'Unknown author')}">${icon('plus')}Add</button>`).join('')}</div>
        </div>`).join('')}
    </section>`).join('')}<div class="shelf-end">${byHand}</div>`;
}

function renderSearch(model) {
  const { matches } = model;
  return `
    ${matches.length ? renderShelf({ key: 'matches', name: 'On your shelves', books: matches }, { show: 'covers', opens: false }) : ''}
    <div class="shelf-web" id="shelfWeb">${renderFound(model)}</div>`;
}

const EMPTY = ['Reading now', 'Want to read', 'Finished'];
function renderEmpty() {
  const inside = [
    `<div class="shelf-first"><button class="shelf-slot" type="button" data-action="open-search" aria-label="Add a book">${icon('plus')}</button>
      <div><p class="shelf-ask">What are you reading?</p><p class="shelf-note">Add it and it stands here.</p><button class="home-btn" type="button" data-action="open-search">Find a book</button></div></div>`,
    `<p class="shelf-hint">${HINTS.wishlist}</p>`,
    '<p class="shelf-hint">Already have a list?<br><button class="home-link" type="button" data-action="import-goodreads">Bring your books from Goodreads</button></p>',
  ];
  return EMPTY.map((name, i) => `
    <section class="shelf" aria-labelledby="shelf-${i}">
      <h2 class="shelf-edge" id="shelf-${i}"><span><span class="shelf-name">${name}</span><span class="shelf-count">0</span></span></h2>
      ${inside[i]}
      <div class="shelf-top" aria-hidden="true"></div>
    </section>`).join('');
}

function renderShelves({ shelves, limit, arrangement }) {
  const shown = shelves.slice(0, Math.max(limit, SHELF_BATCH));
  return shown.map((shelf, index) => renderShelf(shelf, { show: arrangement.show, index })).join('') + more(shelves.length - shown.length, 'shelves');
}

function renderHead(model) {
  if (model.view === 'pulled') return '<h1 class="sr-only">Library</h1>';
  if (model.searching) {
    return `
      <h1 class="sr-only">Search your library</h1>
      <form class="shelf-search" id="shelfSearch" role="search">
        ${icon('search')}
        <input type="search" id="librarySearchInput" aria-label="Search your books and new ones" placeholder="Title, author or ISBN" value="${esc(model.typed)}" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="search" />
        <button type="button" data-action="close-search" aria-label="Close search">${icon('close')}</button>
      </form>`;
  }
  const open = model.view === 'open';
  return `
    <header class="shelf-head">
      ${open ? `<button class="shelf-back" type="button" data-action="close-shelf" aria-label="Back to all shelves">${icon('chevron')}</button>` : ''}
      <div class="shelf-heading"><h1 class="shelf-title">${open ? esc(model.opened.name) : 'Library'}</h1><span class="shelf-total">${open ? (model.opened.books.length ? many(model.opened.books.length) : 'No books yet') : model.total ? many(model.total) : 'No books yet'}</span></div>
      ${(open ? model.opened.books.length : model.total) ? `<button class="shelf-arrange" type="button" data-action="arrange" aria-haspopup="dialog">${icon('spines')}Arrange</button>` : ''}
    </header>`;
}

const BODY = { shelves: renderShelves, open: renderOpened, pulled: renderPulled, search: renderSearch, empty: renderEmpty };
export const renderBody = model => BODY[model.view](model);

export function renderBookcase(model) {
  return `
    <div class="page bookcase" id="libraryPage" data-view="${model.view}"${model.searching && model.view !== 'pulled' ? ' data-searching="true"' : ''}>
      ${renderHead(model)}
      ${model.notice ? `<p class="shelf-ready" id="libraryReadyNote" role="status" tabindex="-1">${esc(model.notice)}</p>` : ''}
      <div class="shelf-body" id="shelfBody">${renderBody(model)}</div>
      <p class="sr-only" id="shelfSaid" role="status"></p>
    </div>`;
}

const SWATCHES = ['#a63a24', '#d6a53a', '#4f7d3c', '#2f6f86', '#5a4a86'];

export function renderArrange(arrangement, { orderOnly = false } = {}) {
  const group = (name, label, choices, extra = () => '') => `
    <div class="arrange-group arrange-group--${name}" role="group" aria-labelledby="arrange-${name}">
      <h3 id="arrange-${name}">${label}</h3>
      <div>${choices.map(([value, text]) => `<button type="button" data-action="set-arrangement" data-name="${name}" data-value="${value}" aria-pressed="${arrangement[name] === value}">${extra(value)}${text}</button>`).join('')}</div>
    </div>`;
  const color = value => (value === 'color' ? `<span class="arrange-swatches" aria-hidden="true">${SWATCHES.map(hex => `<i style="background:${hex}"></i>`).join('')}</span>` : '');
  return `
    <div class="arrange-head"><h2 id="arrangeTitle">${orderOnly ? 'Arrange this shelf' : 'Arrange your shelves'}</h2><button type="button" data-action="close-arrange" aria-label="Close">${icon('close')}</button></div>
    ${orderOnly ? '' : group('by', 'One shelf for each', SHELVES_BY)}
    ${group('sort', 'Books in order of', SHELF_SORTS, color)}
    ${orderOnly ? '' : group('show', 'Show', SHELF_SHOWS, value => icon(value))}
    <p>Your choice is remembered.</p>`;
}
