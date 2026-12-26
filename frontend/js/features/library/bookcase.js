// Brings the bookcase to life: opening shelves, taking books out, arranging and
// searching. bookcaseView.js draws; bookcaseMotion.js plays the way from one view to the next.
import { fitCoverShape } from '../../shared/coverShape.js';
import { readCoverColor } from '../../shared/coverColor.js';
import { pageHistory } from '../../shared/pageHistory.js';
import { MIN_SEARCH_LENGTH } from '../../shared/searchQuery.js';
import { clearSidebarSearch } from '../../sidebarSearch.js';
import { clearStatusBar, paintRoom, tintStatusBar, watchSpines, watchTheme } from '../dashboard/homeRoom.js';
import { bookcaseModel, COVER_BATCH, renderArrange, renderBody, renderBookcase, renderFound, renderHead, SHELF_BATCH } from './bookcaseView.js';
import { captureBooks, captureHome, playScene, stopScene } from './bookcaseMotion.js';
import { createArrangement } from './shelves.js';

const TYPING = 400; // ms of quiet before the web is searched
const COLORS_AT_ONCE = 150; // covers read when books are put in colour order
const fresh = () => ({ status: null, open: null, query: null, pulledId: null, from: null, limit: 0, found: null, notice: '', arranging: false });

// Phones get their own way of showing a book that is taken out, and of searching.
const WIDE = '(min-width: 769px)';
const STATUS_PAGE = { reading: 'reading', wishlist: 'wishlist', favorites: 'favorites', dnf: 'abandoned' };
// Kept in step with bookcase.css: the panel, the sides of a shelf, a cover and a book with words.
const panelWidth = win => (win.innerWidth < 1100 ? 0 : Math.min(430, win.innerWidth * 0.3)); // narrower, it lies on top
const [SIDES, COVER, TOLD] = [104, 134, 330];

// A wide shelf holds what fits; the rest is behind "All". Reads first, then writes.
export function fitRow(row) {
  const items = [...row.children];
  const rest = items.find(li => li.matches('.shelf-rest'));
  const add = items.find(li => li.matches('.shelf-add'));
  const books = items.filter(li => li !== rest && li !== add);
  books.forEach(li => { li.hidden = false; });
  if (rest) rest.hidden = false;
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  const taken = li => (li ? li.offsetWidth + gap : 0);
  const room = row.clientWidth - parseFloat(getComputedStyle(row).paddingRight) - taken(add);
  const ends = books.map(li => li.offsetLeft + li.offsetWidth);
  const drawnAll = !rest || Number(/\d+/.exec(rest.textContent)?.[0]) === books.length;
  const fits = drawnAll && ends.every(end => end <= room);
  const limit = fits ? Infinity : room - taken(rest);
  if (rest) rest.hidden = fits;
  books.forEach((li, i) => { li.hidden = i > 0 && ends[i] > limit; });
}

export function createBookcase({ storage, actions = {} }) {
  const arrangement = createArrangement();
  // Outside the markup, so a redraw (a sync finishing, say) keeps you where you were.
  let state = fresh();
  let scrolls = {};
  let drawn = null; // { el, html }: what is on the page now
  // Covers give spines their colour as they load, without a redraw.
  const plain = html => html.replace(/--spine(-ink)?:[^;"]*/g, '');

  return function mountBookcase(main, { refresh = false, notice = '', status = null } = {}) {
    const doc = main.ownerDocument;
    const win = doc.defaultView;
    const topbar = doc.querySelector('.mobile-topbar');
    const wide = Boolean(win.matchMedia?.(WIDE).matches);
    const field = wide && !status ? doc.getElementById('sidebarSearchInput') : null;
    const home = refresh ? null : captureHome(main, wide);
    // Between the Library and a status page the books you were looking at move to their new place.
    const left = !refresh && state.status !== status ? main.querySelector('#libraryPage.bookcase') : null;
    const move = left && { kind: status ? 'open' : 'close', key: status || state.status, before: captureBooks(left), ghost: left.querySelector('#shelfBody') };
    if (!refresh || state.status !== status) {
      state = { ...fresh(), status, notice };
      scrolls = {};
    }
    let live = true;
    let stopSpines = () => {};
    let moreWatch = null;
    let searchTimer = 0;
    let sheet = null;

    if (field?.value.trim()) state.query = field.value;
    else if (wide) Object.assign(state, { query: null, found: null });

    const measure = () => {
      if (!wide) return { wide };
      const room = main.clientWidth - SIDES - (state.pulledId ? panelWidth(win) : 0);
      return { wide, across: Math.max(2, Math.floor((room + 24) / COVER)), told: Math.max(1, Math.floor(room / TOLD)) };
    };
    const model = () => bookcaseModel(storage.getBooks(), arrangement.get(), { ...state, ...measure() });
    const page = () => main.querySelector('#libraryPage');
    const find = (selector, id) => [...main.querySelectorAll(selector)].find(el => el.dataset.bookId === id || el.dataset.shelf === id);
    const scrollTo = top => win.scrollTo({ top, behavior: 'instant' });
    const say = text => { const said = main.querySelector('#shelfSaid'); if (said) said.textContent = text; };

    // Everything the fresh markup needs: cover shapes, spine colours, the wall, the next batch.
    const dress = now => {
      const el = page();
      el.querySelectorAll('.shelf-book').forEach(fitCoverShape);
      stopSpines();
      if (wide) el.querySelectorAll('.shelf-row').forEach(fitRow);
      stopSpines = watchSpines(el, doc);
      moreWatch?.disconnect();
      const row = el.querySelector('#shelfMore');
      if (row && win.IntersectionObserver) {
        moreWatch = new win.IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) showMore(); }, { rootMargin: '600px 0px' });
        moreWatch.observe(row);
      }
      topbar?.toggleAttribute('data-away', now.searching && !now.pulled); // hidden, so out of the tab order too
      paintRoom(doc, () => { if (live) tintStatusBar(doc); }, now.pulled || undefined);
    };

    const markDrawn = html => { drawn = { el: page(), html: plain(html) }; };

    const draw = () => {
      const rows = new Map([...main.querySelectorAll('.shelf-row')].map(row => [row.dataset.row, row.scrollLeft]));
      const now = model();
      if (state.pulledId && !now.pulled) state.pulledId = null; // removed meanwhile
      const html = renderBookcase(now);
      main.innerHTML = html;
      markDrawn(html);
      main.querySelectorAll('.shelf-row').forEach(row => { row.scrollLeft = rows.get(row.dataset.row) || 0; });
      dress(now);
      return now;
    };

    // From one view to the next: note where the books are, draw the new view, play the way there.
    const go = (change, kind, detail = {}) => {
      const el = page();
      const midway = kind === 'arrange' ? captureBooks(el) : null; // rearranged again on the way: go on from there
      stopScene(el);
      const view = el.dataset.view;
      const before = midway || captureBooks(el);
      const beside = kind === 'out' || kind === 'in'; // the shelves stay, only the panel changes
      const ghost = el.querySelector(beside ? '.shelf-panel' : '#shelfBody');
      const top = win.scrollY;
      if (kind !== 'back' && kind !== 'close') scrolls[view] = top;
      if (kind === 'arrange') el.querySelectorAll('.shelf-row').forEach(row => { row.scrollLeft = 0; });
      Object.assign(state, { notice: '', limit: 0 }, change);
      const now = draw();
      if (beside) scrollTo(top);
      else if (kind !== 'arrange') scrollTo(kind === 'back' || kind === 'close' ? scrolls[now.view] || 0 : 0);
      playScene(page(), { kind, before, ghost, ...detail });
      return now;
    };

    const showMore = () => {
      const { view, limit } = model();
      state.limit = Math.max(limit, view === 'open' ? COVER_BATCH : SHELF_BATCH) + (view === 'open' ? COVER_BATCH : SHELF_BATCH);
      const top = win.scrollY;
      draw();
      scrollTo(top);
    };

    const takeOut = el => {
      const id = el.dataset.bookId;
      const from = el.closest('[data-shelf]')?.dataset.shelf || (state.open ?? null);
      const old = state.pulledId;
      const now = wide
        ? go({ pulledId: id, from, limit: state.limit }, 'out', { id, from, old, oldFrom: state.from })
        : go({ pulledId: id, from: old ? state.from : from, limit: state.limit }, 'pull', { id });
      if (!now.pulled) return;
      say(`${now.pulled.title}, off the shelf`);
      main.querySelector('#shelfWords .home-btn')?.focus({ preventScroll: true });
    };

    const putBack = () => {
      const { pulledId: id, from } = state;
      go({ pulledId: null, from: null, limit: state.limit }, wide ? 'in' : 'back', { id, from });
      const shelf = from && find('.shelf', from);
      const books = [...(shelf || main).querySelectorAll('.home-spine, .shelf-book')];
      (books.find(el => el.dataset.bookId === id) || find('.home-spine, .shelf-book', id))?.focus({ preventScroll: true });
    };

    // Arrow keys walk along the shelf while a book is out.
    const takeNext = step => {
      const now = model();
      const books = now.view === 'search' ? now.matches : now.from?.books || [];
      const next = books[books.indexOf(now.pulled) + step];
      if (!next) return;
      const shelf = now.from && find('.shelf', now.from.key);
      const el = [...(shelf || main).querySelectorAll('.home-spine, .shelf-book')].find(book => book.dataset.bookId === next.id);
      if (el) takeOut(el);
    };

    const openShelf = key => {
      if (wide && STATUS_PAGE[key]) return actions.navigate?.(STATUS_PAGE[key]); // the ribbon goes along
      const now = go({ open: key, query: null, found: null }, 'open', { key });
      say(`${now.opened?.name || 'Library'} opened`);
      main.querySelector('.shelf-back')?.focus({ preventScroll: true });
    };

    const closeShelf = () => {
      if (state.status) return actions.navigate?.('library');
      const key = state.open;
      go({ open: null }, 'close', { key });
      find('.shelf-edge button', key)?.focus({ preventScroll: true });
    };

    // Searching: your own books answer at once, the web a moment after you stop typing.
    const look = async query => {
      const now = await (actions.findBooks?.(query) ?? { status: 'done', books: [] });
      if (!live || state.query?.trim() !== query) return;
      state.found = now;
      const web = main.querySelector('#shelfWeb');
      if (!web) return;
      web.innerHTML = renderFound(model());
      web.querySelectorAll('.shelf-book').forEach(fitCoverShape);
      markDrawn(renderBookcase(model()));
    };
    const search = () => {
      win.clearTimeout(searchTimer);
      const query = state.query?.trim() || '';
      if (query.length < MIN_SEARCH_LENGTH) { state.found = { status: 'done', books: [] }; return; }
      state.found = { status: 'busy', books: [] };
      searchTimer = win.setTimeout(() => look(query), TYPING);
    };

    const type = value => {
      const el = page();
      const was = el.dataset.view;
      stopScene(el);
      const before = captureBooks(el);
      if (wide) {
        Object.assign(state, { pulledId: null, from: null, notice: '' });
        el.querySelector('.shelf-panel')?.remove();
        delete el.dataset.pulled;
        if (was !== 'search') scrolls.beforeSearch = win.scrollY;
      }
      state.query = value;
      search();
      const now = model();
      const old = el.querySelector('#shelfBody');
      const body = old.cloneNode(false);
      body.innerHTML = renderBody(now);
      old.replaceWith(body);
      el.dataset.view = now.view;
      if (wide) {
        el.style.setProperty('--across', now.across);
        const head = doc.createElement('div');
        head.innerHTML = renderHead(now);
        el.querySelector('.shelf-head').replaceWith(head.firstElementChild);
      }
      markDrawn(renderBookcase(now));
      dress(now);
      if (now.view === 'search') scrollTo(0);
      else if (wide && was === 'search') scrollTo(scrolls.beforeSearch || 0);
      playScene(el, { kind: 'search', before, ghost: was === now.view ? null : old });
      if (now.query) say(`${now.matches.length} on your shelves`);
    };

    const openSearch = () => {
      if (state.pulledId) Object.assign(state, { pulledId: null, from: null });
      if (state.query === null) {
        scrolls.beforeSearch = win.scrollY;
        state.query = '';
        state.notice = '';
        draw();
      }
      main.querySelector('#librarySearchInput')?.focus();
    };
    const closeSearch = () => {
      if (wide) return clearSidebarSearch(doc);
      win.clearTimeout(searchTimer);
      go({ query: null, found: null }, 'close');
      scrollTo(scrolls.beforeSearch || 0);
      doc.getElementById('mobileSearchBtn')?.focus({ preventScroll: true });
    };

    // The arrange sheet is a real dialog: it keeps the focus, and Escape closes it. On wide screens
    // it hangs from its button and stays open, so you can watch the shelves change.
    const closeSheet = () => { sheet?.close(); };
    const openSheet = ({ again = false } = {}) => {
      sheet?.remove();
      sheet = doc.createElement('dialog');
      sheet.className = 'arrange';
      sheet.id = 'arrangeSheet';
      sheet.setAttribute('aria-labelledby', 'arrangeTitle');
      sheet.innerHTML = renderArrange(arrangement.get(), { orderOnly: Boolean(state.status), wide });
      const anchor = wide && main.querySelector('.shelf-arrange')?.getBoundingClientRect();
      if (anchor) {
        sheet.classList.add('arrange--hung');
        sheet.style.top = `${anchor.bottom + 10}px`;
        sheet.style.right = `${doc.documentElement.clientWidth - anchor.right}px`;
      }
      sheet.addEventListener('click', event => {
        if (event.target === sheet) return closeSheet(); // the dimmed page behind it
        const button = event.target.closest('button');
        if (button?.dataset.action === 'close-arrange') closeSheet();
        if (button?.dataset.action === 'set-arrangement') arrange(button.dataset.name, button.dataset.value);
      });
      sheet.addEventListener('close', ({ target }) => {
        target.remove();
        if (target !== sheet) return; // opened again before this one had finished closing
        sheet = null;
        state.arranging = false;
        if (wide) main.querySelector('.shelf-arrange')?.focus({ preventScroll: true });
      });
      if (again) sheet.style.animation = 'none';
      state.arranging = true;
      doc.body.append(sheet);
      sheet.showModal();
      pageHistory().dialogOpened();
    };

    const arrange = async (name, value) => {
      if (!wide) closeSheet();
      const changed = arrangement.get()[name] !== value;
      arrangement.set({ [name]: value });
      if (changed) go(name === 'by' ? { open: null } : {}, 'arrange');
      if (wide) sheet?.querySelectorAll(`[data-name="${name}"]`).forEach(el => el.setAttribute('aria-pressed', String(el.dataset.value === value)));
      else main.querySelector('.shelf-arrange')?.focus({ preventScroll: true });
      if (value !== 'color') return;
      // Covers not seen yet have no colour of their own. Read them, then put the books right.
      const shown = () => {
        const { opened, shelves } = model();
        return (opened ? [opened] : shelves.slice(0, SHELF_BATCH)).flatMap(shelf => shelf.books).slice(0, COLORS_AT_ONCE);
      };
      const order = () => shown().map(book => book.id).join();
      const was = order();
      await Promise.all(shown().map(book => readCoverColor(book, { doc })));
      const { view } = model();
      if (live && order() !== was && arrangement.get().sort === 'color' && ['shelves', 'open'].includes(view)) go({}, 'arrange');
    };

    const handlers = {
      'open-quotes': el => actions.openQuotes?.(el.dataset.query || ''),
      'open-shelf': el => openShelf(el.dataset.shelf),
      'close-shelf': closeShelf,
      'take-out': takeOut,
      'put-back': putBack,
      'show-more': showMore,
      'close-search': closeSearch,
      'retry-search': () => {
        state.found = { status: 'busy', books: [] };
        main.querySelector('#shelfWeb').innerHTML = renderFound(model());
        look(state.query.trim());
      },
      'arrange': () => openSheet(),
      'start-reading': el => {
        Object.assign(state, { pulledId: null, from: null, open: null, query: null, found: null });
        actions.startReading?.(el.dataset.bookId); // redraws
        if (state.status) actions.navigate?.('library'); // it has left this page: follow it
        scrollTo(0);
        find('.home-spine, .shelf-book', el.dataset.bookId)?.focus({ preventScroll: true });
      },
      'update-progress': el => actions.updateProgress?.(el.dataset.bookId),
      'show-book-details': el => actions.showBookDetails?.(el.dataset.bookId),
      'add-found': el => {
        const at = [...el.parentElement.children].indexOf(el);
        const from = el.closest('.shelf').querySelectorAll('.shelf-book .book-3d')[at]?.getBoundingClientRect();
        actions.addFound?.(state.found.books[Number(el.dataset.found)], from);
      },
      'open-manual-entry': () => actions.openManualEntry?.(),
      'open-search': () => actions.openSearch?.(),
      'import-goodreads': () => actions.openGoodreadsImport?.(),
    };

    const onClick = event => {
      const trigger = event.target.closest?.('[data-action]');
      const handler = trigger && page()?.contains(trigger) && handlers[trigger.dataset.action];
      if (!handler) return;
      event.preventDefault();
      event.stopPropagation();
      handler(trigger);
    };
    const onInput = event => { if (event.target.id === 'librarySearchInput') type(event.target.value); };
    const onSubmit = event => {
      if (event.target.id !== 'shelfSearch') return;
      event.preventDefault();
      doc.activeElement?.blur?.(); // puts the phone's keyboard away
    };
    const onKeyDown = event => {
      if (!page()?.contains(event.target)) return;
      if (wide && state.pulledId && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        return takeNext(event.key === 'ArrowRight' ? 1 : -1);
      }
      if (event.key !== 'Escape') return;
      const back = state.pulledId ? putBack : state.query !== null ? closeSearch : state.open || state.status ? closeShelf : null;
      if (!back) return;
      event.stopPropagation();
      event.preventDefault();
      back();
    };
    // On this page the magnifier in the top bar searches your shelves, not only the web.
    const onTopbar = event => {
      if (!event.target.closest?.('#mobileSearchBtn')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      openSearch();
    };

    const onField = () => type(field.value.trim() ? field.value : null);
    let shape = JSON.stringify(measure());
    let across = main.clientWidth;
    const onResize = () => {
      if (main.clientWidth === across) return;
      across = main.clientWidth;
      const now = JSON.stringify(measure());
      if (now !== shape) { const top = win.scrollY; draw(); scrollTo(top); }
      else page()?.querySelectorAll('.shelf-row').forEach(fitRow);
      shape = now;
    };

    main.addEventListener('click', onClick, true);
    field?.addEventListener('input', onField);
    // The page itself, not the window: the sidebar appearing takes room too.
    const roomWatch = wide && win.ResizeObserver ? new win.ResizeObserver(onResize) : null;
    roomWatch?.observe(main);
    main.addEventListener('input', onInput);
    main.addEventListener('submit', onSubmit);
    main.addEventListener('keydown', onKeyDown);
    topbar?.addEventListener('click', onTopbar, true);
    const stopTheme = watchTheme(doc);

    // A redraw behind your back keeps the focus, and the cursor in the search field.
    const now = model();
    // A sync that changed nothing here leaves the page alone, a book on its way included.
    const same = refresh && drawn?.el === page() && page() && drawn.html === plain(renderBookcase(now));
    const held = !same && refresh && main.contains(doc.activeElement) ? doc.activeElement : null;
    const typing = held?.id === 'librarySearchInput';
    const top = win.scrollY;
    if (same) dress(now);
    else {
      stopScene(page());
      draw();
      scrollTo(refresh ? top : 0);
    }
    if (typing) {
      const input = main.querySelector('#librarySearchInput');
      input?.focus({ preventScroll: true });
      input?.setSelectionRange(input.value.length, input.value.length);
    }
    else if (held?.dataset.action) {
      const { action, bookId, shelf } = held.dataset;
      const row = held.closest('[data-row]')?.dataset.row;
      const again = [...main.querySelectorAll(`[data-action="${action}"]`)].filter(el => el.dataset.bookId === bookId && el.dataset.shelf === shelf);
      (again.find(el => el.closest('[data-row]')?.dataset.row === row) || again[0])?.focus({ preventScroll: true });
    }
    if (state.arranging) openSheet({ again: true }); // a redraw, from a sync say, leaves it open
    if (state.found?.status === 'busy' || (wide && state.query && !state.found)) search();
    if (!refresh) playScene(page(), move || { kind: 'enter', before: home });
    if (state.notice && !refresh) main.querySelector('#libraryReadyNote')?.focus({ preventScroll: true });

    return () => {
      live = false;
      win.clearTimeout(searchTimer);
      stopSpines();
      stopTheme();
      moreWatch?.disconnect();
      sheet?.remove();
      topbar?.removeAttribute('data-away');
      topbar?.removeEventListener('click', onTopbar, true);
      main.removeEventListener('click', onClick, true);
      field?.removeEventListener('input', onField);
      roomWatch?.disconnect();
      main.removeEventListener('input', onInput);
      main.removeEventListener('submit', onSubmit);
      main.removeEventListener('keydown', onKeyDown);
      clearStatusBar(doc);
    };
  };
}
