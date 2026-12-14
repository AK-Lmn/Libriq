import { bookDepthRatio, readFraction, renderBook3D } from '../../shared/book3d.js';
export const librarySortOptions = [
  ['recently-added', 'Recently added'], ['title-az', 'Title A-Z'],
  ['author-az', 'Author A-Z'], ['highest-rated', 'Highest rated'],
  ['reading-progress', 'Reading progress'], ['recently-updated', 'Recently updated'],
];

export function libraryIcon(name) {
  return `<span class="library-icon library-icon--${name}" aria-hidden="true"></span>`;
}

export function libraryTools(utils, state, shelves, prefix = 'library') {
  const shelf = prefix === 'shelf';
  const isShelfView = state.viewMode === 'shelf';
  return `<div class="library-tools">
    <div class="library-search-wrap">
      ${libraryIcon(shelf ? 'shelf-search' : 'search')}
      <input type="search" id="${prefix}SearchInput" class="library-search-input" aria-label="${shelf ? 'Search this shelf' : 'Search your library'}" placeholder="${shelf ? 'Search this shelf...' : 'Search your library...'}" value="${utils.sanitize(state.query)}" autocomplete="off" spellcheck="false" />
      <button type="button" class="library-search-clear" id="${prefix}SearchClear" data-action="clear-${prefix}-search" aria-label="Clear search" ${state.query ? '' : 'hidden'}>${libraryIcon('x')}</button>
    </div>
    <div class="library-sort-wrap">
      <label class="library-sort-label" for="${prefix}SortSelect">Sort by</label>
      <select id="${prefix}SortSelect" class="library-sort-select">
        ${librarySortOptions.map(([value, label]) => `<option value="${value}" ${state.sort === value ? 'selected' : ''}>${label}</option>`).join('')}
      </select>${libraryIcon('chevron')}
    </div>
    <div class="library-sort-wrap"${shelves.length ? '' : ' hidden'}>
      <label class="library-sort-label" for="${prefix}ShelfSelect">Shelf</label>
      <select id="${prefix}ShelfSelect" class="library-sort-select">
        <option value="all" ${state.shelf === 'all' ? 'selected' : ''}>All shelves</option>
        ${shelves.map(name => `<option value="${utils.sanitize(name)}" ${state.shelf === name ? 'selected' : ''}>${utils.sanitize(name)}</option>`).join('')}
      </select>${libraryIcon('chevron')}
    </div>
    <div class="library-view-switcher" role="group" aria-label="View layout">
      <button type="button" class="view-switch-btn ${!isShelfView ? 'active' : ''}" data-action="set-${prefix}-view" data-view="grid" aria-label="Grid layout" title="Grid layout">
        <i class="ph ph-squares-four" aria-hidden="true"></i>
        <span>Grid</span>
      </button>
      <button type="button" class="view-switch-btn ${isShelfView ? 'active' : ''}" data-action="set-${prefix}-view" data-view="shelf" aria-label="Bookshelf spine layout" title="Bookshelf spine layout">
        <i class="ph ph-books" aria-hidden="true"></i>
        <span>Bookshelf</span>
      </button>
    </div>
  </div>`;
}

export function customShelves(books) {
  return [...new Set(books.flatMap(book => Array.isArray(book.tags) ? book.tags : [])
    .map(tag => String(tag || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function sortLibraryBooks(books, sort, utils) {
  const list = books.slice();
  const date = book => new Date(book.dateAdded || 0).getTime();
  switch (sort) {
    case 'title-az': return list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    case 'author-az': return list.sort((a, b) => (a.author || '').localeCompare(b.author || ''));
    case 'highest-rated': return list.sort((a, b) => (b.rating || 0) - (a.rating || 0) || date(b) - date(a));
    case 'reading-progress': return list.sort((a, b) => utils.readingProgress(b.currentPage, b.pageCount) - utils.readingProgress(a.currentPage, a.pageCount));
    case 'recently-updated': {
      const updated = book => new Date(book.notesUpdatedAt || book.dateFinished || book.dateStarted || book.dateAdded || 0).getTime();
      return list.sort((a, b) => updated(b) - updated(a));
    }
    default: return list.sort((a, b) => date(b) - date(a));
  }
}

export const SPINE_PALETTES = [
  { bg: 'linear-gradient(135deg, #1E1B4B 0%, #17153B 100%)', text: '#F8FAFC', accent: '#E2C275', border: '#312E81' },
  { bg: 'linear-gradient(135deg, #881337 0%, #700F2B 100%)', text: '#FFF1F2', accent: '#FDE68A', border: '#9F1239' },
  { bg: 'linear-gradient(135deg, #064E3B 0%, #04382A 100%)', text: '#ECFDF5', accent: '#A7F3D0', border: '#065F46' },
  { bg: 'linear-gradient(135deg, #78350F 0%, #5E2A0C 100%)', text: '#FEF3C7', accent: '#FDE68A', border: '#92400E' },
  { bg: 'linear-gradient(135deg, #1F2937 0%, #111827 100%)', text: '#F9FAFB', accent: '#E5E7EB', border: '#374151' },
  { bg: 'linear-gradient(135deg, #1E3A8A 0%, #172554 100%)', text: '#EFF6FF', accent: '#BFDBFE', border: '#1D4ED8' },
  { bg: 'linear-gradient(135deg, #581C87 0%, #3B0764 100%)', text: '#FAF5FF', accent: '#F3E8FF', border: '#6B21A8' },
  { bg: 'linear-gradient(135deg, #134E4A 0%, #042F2E 100%)', text: '#F0FDFA', accent: '#99F6E4', border: '#0F766E' },
];

export function getSpinePalette(book) {
  const str = String(book?.id || book?.title || 'book');
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (hash << 5) - hash + str.charCodeAt(i);
  return {
    palette: SPINE_PALETTES[Math.abs(hash) % SPINE_PALETTES.length],
    height: 195 + (Math.abs(hash) % 35),
    hash,
  };
}

const MIN_SPINE_DEPTH = 28; // px; below this a 12px title no longer fits across the spine

// The two colours that tint the spine and back faces, taken from the palette's gradient.
export function paletteTint(palette) {
  const colours = String(palette?.bg || '').match(/#[0-9a-f]{6}/gi) || ['#1F2937', '#111827'];
  return [colours[0], colours[1] || colours[0]];
}

// A book on the shelf is a real-sized 3D book: height from the book's hash (so a shelf does not
// reshuffle), cover 2:3, thickness from the page count with a floor so the title stays readable.
export function spineGeometry(book) {
  const { height } = getSpinePalette(book);
  const coverWidth = Math.round(height / 1.5);
  const depth = Math.max(MIN_SPINE_DEPTH, Math.round(coverWidth * bookDepthRatio(book?.pageCount)));
  return { height, coverWidth, depth };
}

// What a screen reader (and the tooltip) says about a spine: the book and how far along it is.
export function spineLabel(book) {
  const base = `${book?.title} by ${book?.author || 'Unknown author'}`;
  switch (book?.status) {
    case 'reading': {
      const read = Math.round(readFraction(book) * 100);
      return read > 0 ? `${base}, reading, ${read}% read` : `${base}, reading`;
    }
    case 'finished': return Number(book.rating) > 0 ? `${base}, finished, rated ${book.rating} of 5` : `${base}, finished`;
    case 'wishlist': return `${base}, want to read`;
    case 'dnf': return `${base}, set aside`;
    default: return base;
  }
}

export function buildBookSpine(book, utils, actions = {}) {
  const { palette } = getSpinePalette(book);
  const { height, coverWidth, depth } = spineGeometry(book);

  const spine = document.createElement('div');
  spine.className = 'book-spine';
  spine.bookId = book.id;
  spine.dataset.bookId = book.id;
  spine.dataset.action = 'show-book-details';
  spine.setAttribute('role', 'button');
  spine.setAttribute('tabindex', '0');
  const label = spineLabel(book);
  spine.setAttribute('aria-label', label);
  spine.title = label;
  spine.style.setProperty('--spine-accent', palette.accent);
  spine.style.setProperty('--spine-w', `${depth}px`);
  spine.style.setProperty('--spine-h', `${height}px`);

  // The book stands with its spine out (the CSS sets the turn); the cover is the front face.
  const book3d = renderBook3D(book, { cover: utils.buildCover(book, 'cover-md').trim(), width: coverWidth, tint: paletteTint(palette), minDepth: MIN_SPINE_DEPTH, spineText: true });
  spine.innerHTML = `
    ${book.status === 'reading' ? '<div class="spine-ribbon" aria-hidden="true"></div>' : ''}
    ${book3d}
    ${book.isFavorite ? '<span class="spine-favorite-star" title="Favorite"><i class="ph-fill ph-star" aria-hidden="true"></i></span>' : ''}
  `;

  spine.addEventListener('click', (e) => {
    e.stopPropagation();
    actions.showBookDetails?.(book.id);
  });
  spine.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      actions.showBookDetails?.(book.id);
    }
  });

  return spine;
}

const SHELF_GAP = 8;     // px between spines (matches .bookshelf-spines gap)
const BOOKS_PER_SHELF = 10;

// Split books into shelves so each row's spines fit `available` px, with at most ten to a shelf.
// A row always holds at least one book, whatever its width.
export function packShelves(books, available, { gap = SHELF_GAP, max = BOOKS_PER_SHELF } = {}) {
  const rows = [];
  let row = [];
  let width = 0;
  for (const book of books) {
    const depth = spineGeometry(book).depth;
    const next = row.length ? width + gap + depth : depth;
    if (row.length && (next > available || row.length >= max)) {
      rows.push(row);
      row = [book];
      width = depth;
    } else {
      row.push(book);
      width = next;
    }
  }
  if (row.length) rows.push(row);
  return rows;
}

export function renderBookshelfView(books, container, utils, actions = {}, { append = false } = {}) {
  const existing = append ? container.querySelector?.('.bookshelf-showcase') : null;
  if (!append) container.innerHTML = '';
  if (!books || !books.length) return;

  const showcase = existing || document.createElement('div');
  showcase.className = 'bookshelf-showcase';

  // The row's side padding is 48px, or 16px on a phone (see .bookshelf-spines).
  const viewport = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const available = (container.clientWidth || viewport) - 2 * (viewport < 600 ? 16 : 48);
  for (const chunk of packShelves(books, available)) {
    const tier = document.createElement('div');
    tier.className = 'bookshelf-tier';

    const spinesRow = document.createElement('div');
    spinesRow.className = 'bookshelf-spines';
    chunk.forEach(book => {
      const spine = buildBookSpine(book, utils, actions);
      spinesRow.appendChild(spine);
    });

    const plank = document.createElement('div');
    plank.className = 'bookshelf-plank';
    plank.innerHTML = '<div class="bookshelf-plank-top"></div><div class="bookshelf-plank-face"></div>';

    tier.appendChild(spinesRow);
    tier.appendChild(plank);
    showcase.appendChild(tier);
  }

  if (!existing) container.appendChild(showcase);
}
