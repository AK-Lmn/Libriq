import { Storage } from './storage.js';
import { Utils } from './utils.js';

import { BookAPI } from './api/index.js';
import { Library } from './library.js';
import { focusSidebarSearch } from './sidebarSearch.js';
import { MIN_SEARCH_LENGTH } from './shared/searchQuery.js';
import { fitCoverShape } from './shared/coverShape.js';
import { motionAllowed } from './motion.js';
import { playResults } from './features/addBook/addBookMotion.js';
import { renderResult } from './features/addBook/addBookView.js';
import { shelfName } from './features/bookDetails/bookDetailsView.js';

const OWN_LIMIT = 6;

export const Search = (() => {
  let currentQuery = '';
  let focusedIndex = -1;
  // What the last search found: your own books, and the web's (null while it is still looking).
  let found = { own: [], web: null, meta: {} };
  let drawn = new Set(); // results already on screen, so only new ones step onto their shelf
  let searchDebounced;
  let filtersOpen = false;
  let activeFilters = _defaultFilters();
  let initialized = false;
  let searchRevision = 0;

  function getEls() {
    return {
      modal:       document.getElementById('searchModal'),
      input:       document.getElementById('searchInput'),
      resultsArea: document.getElementById('searchResults'),
      emptyState:  document.getElementById('searchEmptyState'),
      advancedToggle: document.getElementById('searchAdvancedToggle'),
      advancedReset:  document.getElementById('searchAdvancedReset'),
      advancedPanel:  document.getElementById('searchAdvancedFilters'),
      filterCount:    document.getElementById('searchFilterCount'),
      filterAuthor:   document.getElementById('searchFilterAuthor'),
      filterYear:     document.getElementById('searchFilterYear'),
      filterGenre:    document.getElementById('searchFilterGenre'),
      filterSources:  [...(document.getElementById('searchAdvancedFilters')?.querySelectorAll?.('[name="searchFilterSource"]') || [])],
      clear:          document.getElementById('clearSearch'),
      filterDesc:     document.getElementById('searchFilterDescription'),
      filterCover:    document.getElementById('searchFilterCover'),
    };
  }

  function _defaultFilters() {
    return {
      author: '',
      year: '',
      genre: '',
      source: 'all',
      hasDescription: false,
      hasCover: false,
    };
  }

  let _lastSearchTrigger = null;

  function open(trigger = document.activeElement) {
    _lastSearchTrigger = trigger instanceof HTMLElement ? trigger : null;
    const { modal, input } = getEls();
    const place = Library.placeName?.() || 'Back';
    document.getElementById('searchBackLabel').textContent = place;
    document.getElementById('closeSearch').setAttribute('aria-label', place === 'Back' ? 'Back' : `Back to ${place}`);
    Utils.show(modal, { trigger: _lastSearchTrigger, initialFocus: input });
    modal.scrollTop = 0;
    _syncFiltersUI();
    requestAnimationFrame(() => input.focus());
  }

  function updateShortcutLabel() {
    const badge = document.getElementById('searchShortcutBadge');
    if (badge) badge.textContent = Utils.getSearchShortcutLabel();
    const desktopBadge = document.getElementById('searchShortcutBadgeDesktop');
    if (desktopBadge) desktopBadge.textContent = Utils.getSearchShortcutLabel();
  }

  function close() {
    const { modal, input } = getEls();
    Utils.hide(modal);
    input.value = '';
    activeFilters = _defaultFilters();
    filtersOpen = false;
    _startOver();
    if (_lastSearchTrigger?.isConnected) {
      _lastSearchTrigger.focus?.({ preventScroll: true });
    }
    _lastSearchTrigger = null;
  }

  // Nothing typed, nothing found.
  function _startOver() {
    const { input, clear, advancedToggle } = getEls();
    currentQuery = '';
    searchRevision += 1;
    found = { own: [], web: null, meta: {} };
    focusedIndex = -1;
    if (clear) clear.hidden = !input.value;
    _syncFiltersUI();
    if (advancedToggle) advancedToggle.hidden = true;
    toggleAdvancedFilters(false);
    _clearResults();
    _setStatus(`Enter at least ${MIN_SEARCH_LENGTH} characters to search.`);
  }

  function _setStatus(message, busy = false) {
    const status = document.getElementById('searchStatus');
    if (status) status.textContent = message;
    getEls().resultsArea?.setAttribute('aria-busy', String(busy));
  }

  // Says what went wrong, under any books of yours that did match, with a way on.
  function _showRecovery(title, message, action = '') {
    const { modal, emptyState } = getEls();
    emptyState.innerHTML = `
      <h3>${Utils.sanitize(title)}</h3>
      <p>${Utils.sanitize(message)}</p>
      <div class="search-recovery-actions">
        ${action}
        <button class="home-btn home-btn--quiet" type="button" data-manual-entry>Add it by hand</button>
      </div>`;
    emptyState.querySelector('[data-manual-entry]')?.addEventListener('click', openManualEntry);
    emptyState.querySelector('[data-reset-filters]')?.addEventListener('click', resetFilters);
    emptyState.querySelector('[data-try-again]')?.addEventListener('click', () => executeSearch(currentQuery));
    emptyState.hidden = false;
    modal.dataset.recovery = '';
    _setStatus(title);
  }

  // Opens over the search, so going back finds your results where you left them.
  function openManualEntry() {
    const { modal } = getEls();
    const searching = !modal.hidden;
    Library.showAddModal({}, { manual: true, ...(searching ? { back: 'Search', onAdded: close } : {}) });
  }

  function _clearResults() {
    const { modal, resultsArea, emptyState } = getEls();
    [...resultsArea.childNodes].forEach(node => { if (node !== emptyState) node.remove(); });
    emptyState.hidden = true;
    emptyState.innerHTML = '';
    delete modal.dataset.recovery;
    drawn = new Set();
    _setListExpanded(false);
  }

  // The input is an ARIA combobox (APG list-autocomplete pattern). It
  // controls the results listbox while one is shown; arrow keys move
  // aria-activedescendant and DOM focus stays in the input.
  const LIST_ID = 'searchResultsList';
  let optionCounter = 0;

  function _setListExpanded(expanded) {
    const { input } = getEls();
    if (!input) return;
    input.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    if (expanded) input.setAttribute('aria-controls', LIST_ID);
    else input.removeAttribute('aria-controls');
    input.removeAttribute('aria-activedescendant');
  }

  function _createResultsList() {
    const list = document.createElement('div');
    list.className = 'search-results-list';
    list.id = LIST_ID;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Search results');
    return list;
  }

  function _appendGroup(list, key, label, items) {
    const group = document.createElement('div');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-labelledby', `searchGroup-${key}`);
    group.insertAdjacentHTML('beforeend', `<div class="search-section-label" id="searchGroup-${key}">${label}</div>`);
    const shelves = document.createElement('div');
    shelves.className = 'add-results';
    shelves.setAttribute('role', 'presentation');
    shelves.append(...items);
    group.appendChild(shelves);
    list.appendChild(group);
  }

  function _asOption(el, label) {
    el.id = `searchOption-${++optionCounter}`;
    el.setAttribute('role', 'option');
    el.setAttribute('aria-selected', 'false');
    el.setAttribute('aria-label', label);
    // Options are activated with Enter from the input; their inner buttons
    // stay clickable but out of the tab order.
    el.querySelectorAll('button, a').forEach(control => control.setAttribute('tabindex', '-1'));
    return el;
  }

  async function executeSearch(query) {
    if (!query || query.length < MIN_SEARCH_LENGTH) {
      _startOver();
      return;
    }
    const revision = ++searchRevision;
    currentQuery = query;
    focusedIndex = -1;
    _clearResults();
    found = { own: searchLocal(query), web: null, meta: {} };
    renderResults();

    try {
      const web = await BookAPI.searchBooks(query);
      if (revision !== searchRevision) return;
      found.web = web;
      found.meta = BookAPI.getLastSearchMeta?.() || {};
    } catch {
      if (revision !== searchRevision) return;
      // Rate limits and network trouble are told on the page; no console noise.
      found.web = [];
      found.meta = { networkFailure: true };
    }
    renderResults();
  }

  function searchLocal(query) {
    const q = query.toLowerCase();
    return Storage.getBooks().filter(b =>
      b.title.toLowerCase().includes(q) ||
      b.author.toLowerCase().includes(q) ||
      (b.isbn || '').includes(q)
    ).slice(0, OWN_LIMIT);
  }

  // Your books, and the web's without the ones you already have. A copy of yours that only the
  // web matched (by ISBN, say) is shown as yours.
  function _sortFound() {
    const own = [...found.own];
    const mine = Storage.getBooks();
    const web = (found.web || []).filter(book => {
      const yours = mine.find(b => BookAPI.isSameBook(b, book));
      if (yours && !own.some(b => b.id === yours.id)) own.push(yours);
      return !yours;
    });
    return { own, web };
  }

  function renderResults() {
    const { modal, resultsArea, emptyState, advancedToggle } = getEls();
    const { own, web } = _sortFound();
    const shown = _applyAdvancedFilters(web);
    const looking = found.web === null;
    const { networkFailure, offline, blockedOffline, fromCache } = found.meta;
    const failed = !web.length && networkFailure;

    document.getElementById(LIST_ID)?.remove();
    emptyState.hidden = true;
    delete modal.dataset.recovery;
    if (advancedToggle) advancedToggle.hidden = !web.length;

    if (own.length || shown.length) {
      const list = _createResultsList();
      if (own.length) _appendGroup(list, 'library', 'On your shelves', own.map(book => buildResult(book, true)));
      if (shown.length) _appendGroup(list, 'web', own.length ? 'New to you' : 'Found', shown.map(book => buildResult(book, false)));
      resultsArea.prepend(list);
      _setListExpanded(true);
      const items = [...list.querySelectorAll('[role="option"]')];
      focusedIndex = Math.min(focusedIndex, items.length - 1);
      if (focusedIndex >= 0) updateFocus(items);
      const fresh = items.filter(item => !drawn.has(item.dataset.key));
      if (fresh.length && motionAllowed(window)) playResults(fresh);
      items.forEach(item => drawn.add(item.dataset.key));
    } else {
      _setListExpanded(false);
    }

    const total = own.length + shown.length;
    const count = `${total} ${total === 1 ? 'book' : 'books'} found`;
    if (looking) _setStatus('Looking for more books…', true);
    else if (failed) _showRecovery('Couldn’t reach the book search', 'Check your connection and try again, or add the book yourself.', '<button class="home-btn" type="button" data-try-again>Try again</button>');
    else if (!web.length && (blockedOffline || offline)) _showRecovery('You’re offline', 'Finding new books needs the internet. You can still add one yourself.');
    else if (!total && web.length) _showRecovery('No book matches your filters', 'Clear them to see everything that was found.', '<button class="home-btn" type="button" data-reset-filters>Clear filters</button>');
    else if (!total) _showRecovery('No books found', `Nothing for “${currentQuery}”. Check the spelling, or add the book yourself.`);
    else _setStatus(`${count}${offline && fromCache ? ', from an earlier search' : _filtersActive() ? ' with your filters' : ''}.`);

    _updateFilterCount();
  }

  function buildResult(book, own) {
    const el = document.createElement('div');
    el.className = 'search-result-item';
    el.dataset.key = own ? `own:${book.id}` : `web:${book.id || `${book.title}|${book.author}`}`;
    el.innerHTML = renderResult(book, { utils: Utils, own });
    fitCoverShape(el);
    el.addEventListener('click', () => (own ? openOwn(book) : openAddModal(book, el)));
    const year = book.publishYear ? `, ${book.publishYear}` : '';
    return _asOption(el, own
      ? `${book.title} by ${book.author}, in your library, ${shelfName(book.status)}`
      : `${book.title} by ${book.author}${year}, press Enter to add`);
  }

  function openOwn(book) {
    close();
    Library.showDetailsModal(book.id);
  }

  function handleKeydown(e) {
    const { modal } = getEls();
    if (modal.hasAttribute('hidden') || modal.inert) return; // closed, or a book is open in front

    const items = Utils.$$(`#${LIST_ID} [role="option"]`);

    const picking = e.target === getEls().input;
    if (picking && e.key === 'ArrowDown') {
      e.preventDefault();
      focusedIndex = Math.min(focusedIndex + 1, items.length - 1);
      updateFocus(items);
    }

    if (picking && e.key === 'ArrowUp') {
      e.preventDefault();
      focusedIndex = Math.max(focusedIndex - 1, 0);
      updateFocus(items);
    }

    if (picking && e.key === 'Enter' && focusedIndex >= 0) {
      e.preventDefault();
      items[focusedIndex]?.click();
    }
  }

  function updateFocus(items) {
    items.forEach((el, i) => {
      el.classList.toggle('focused', i === focusedIndex);
      el.setAttribute('aria-selected', i === focusedIndex ? 'true' : 'false');
    });
    const active = items[focusedIndex];
    const { input } = getEls();
    if (active) input?.setAttribute('aria-activedescendant', active.id);
    else input?.removeAttribute('aria-activedescendant');
    active?.scrollIntoView({ block: 'nearest' });
  }

  function openAddModal(book, row) {
    const from = row.querySelector('.book-3d')?.getBoundingClientRect() || null;
    Library.showAddModal(book, { back: 'Results', from, onAdded: close });
  }

  function readFiltersFromUI() {
    const els = getEls();
    return {
      author: (els.filterAuthor?.value || '').trim(),
      year: (els.filterYear?.value || '').trim(),
      genre: (els.filterGenre?.value || '').trim(),
      source: els.filterSources.find(el => el.checked)?.value || 'all',
      hasDescription: !!els.filterDesc?.checked,
      hasCover: !!els.filterCover?.checked,
    };
  }

  function _filtersActive() {
    return Boolean(
      activeFilters.author ||
      activeFilters.year ||
      activeFilters.genre ||
      activeFilters.source !== 'all' ||
      activeFilters.hasDescription ||
      activeFilters.hasCover
    );
  }

  function _updateFilterCount() {
    const { filterCount } = getEls();
    if (!filterCount) return;
    const count = [
      activeFilters.author,
      activeFilters.year,
      activeFilters.genre,
      activeFilters.source !== 'all',
      activeFilters.hasDescription,
      activeFilters.hasCover,
    ].filter(Boolean).length;
    filterCount.textContent = count ? ` (${count})` : '';
    getEls().advancedReset.hidden = count === 0;
  }

  function toggleAdvancedFilters(force) {
    const { advancedPanel, advancedToggle } = getEls();
    filtersOpen = typeof force === 'boolean' ? force : !filtersOpen;
    if (advancedPanel) Utils.toggle(advancedPanel, filtersOpen);
    advancedToggle?.setAttribute('aria-expanded', filtersOpen ? 'true' : 'false');
  }

  function _syncFiltersUI() {
    const els = getEls();
    if (els.filterAuthor) els.filterAuthor.value = activeFilters.author;
    if (els.filterYear) els.filterYear.value = activeFilters.year;
    if (els.filterGenre) els.filterGenre.value = activeFilters.genre;
    els.filterSources.forEach(el => { el.checked = el.value === activeFilters.source; });
    if (els.filterDesc) els.filterDesc.checked = activeFilters.hasDescription;
    if (els.filterCover) els.filterCover.checked = activeFilters.hasCover;
    toggleAdvancedFilters(filtersOpen);
    _updateFilterCount();
  }

  function _applyAdvancedFilters(apiResults) {
    return apiResults.filter(book => {
      if (activeFilters.source !== 'all') {
        const source = String(book.source || '').toLowerCase();
        if (source !== activeFilters.source) return false;
      }

      if (activeFilters.author) {
        const author = String(book.author || '').toLowerCase();
        if (!author.includes(activeFilters.author.toLowerCase())) return false;
      }

      if (activeFilters.year) {
        const year = Number.parseInt(activeFilters.year, 10);
        if (!Number.isNaN(year) && Number(book.publishYear || 0) !== year) return false;
      }

      if (activeFilters.genre) {
        const genres = Array.isArray(book.genres) ? book.genres : [];
        const haystack = genres.join(' ').toLowerCase();
        if (!haystack.includes(activeFilters.genre.toLowerCase())) return false;
      }

      if (activeFilters.hasDescription && !String(book.description || '').trim()) return false;
      if (activeFilters.hasCover && !book.coverUrl) return false;

      return true;
    });
  }

  function applyFiltersFromUI() {
    activeFilters = readFiltersFromUI();
    if (currentQuery) renderResults();
  }

  function resetFilters() {
    activeFilters = _defaultFilters();
    _syncFiltersUI();
    if (currentQuery) renderResults();
    getEls().input.focus();
  }

  function init() {
    if (initialized) return;
    initialized = true;
    const { input } = getEls();

    searchDebounced = Utils.debounce((q) => {
      if (getEls().modal.hidden || q !== getEls().input.value.trim()) return;
      executeSearch(q);
    }, 350);

    input.addEventListener('input', (e) => {
      searchRevision += 1;
      getEls().clear.hidden = !e.target.value;
      searchDebounced(e.target.value.trim());
    });
    document.getElementById('clearSearch')?.addEventListener('click', () => {
      input.value = '';
      _startOver();
      input.focus();
    });

    updateShortcutLabel();

    document.getElementById('openSearch')?.addEventListener('click', open);
    document.getElementById('openSearchDesktop')?.addEventListener('click', open);
    document.getElementById('mobileSearchBtn')?.addEventListener('click', open);
    document.getElementById('closeSearch')?.addEventListener('click', close);

    document.addEventListener('keydown', (e) => {
      const isApple = Utils.isApplePlatform();
      const matchesShortcut = isApple ? e.metaKey : e.ctrlKey;
      if (matchesShortcut && e.key === 'k') {
        e.preventDefault();
        const { modal } = getEls();
        if (modal.inert) return;
        if (!modal.hasAttribute('hidden')) close();
        else if (!focusSidebarSearch()) open();
      }
      handleKeydown(e);
    });

    document.getElementById('searchModal')?.addEventListener('dialog:close', event => { if (event.target === event.currentTarget) close(); });

    document.getElementById('searchManualEntry')?.addEventListener('click', openManualEntry);
    document.getElementById('searchAdvancedToggle')?.addEventListener('click', () => toggleAdvancedFilters());
    document.getElementById('searchAdvancedReset')?.addEventListener('click', resetFilters);

    getEls().advancedPanel?.addEventListener('input', applyFiltersFromUI);
  }

  return { init, open, close, openManualEntry, updateShortcutLabel };
})();

if (typeof window !== 'undefined') window.Search = Search;
