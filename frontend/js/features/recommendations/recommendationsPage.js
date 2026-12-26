// Discover: a shelf of new books for each subject you read, one of free classics, and the books
// already waiting on your own shelf. Everything is picked from your library, on this device.
const ON_SHELF = 6;
const CLASSICS = { subjectKey: 'gutenberg-classics', label: 'Free on Project Gutenberg' };

export function createRecommendationsPage({ storage, library, bookApi, utils, constants, actions, documentRoot }) {
  if (!storage || !library || !bookApi || !utils || !constants || !actions) {
    throw new TypeError('createRecommendationsPage requires storage, library, bookApi, utils, constants, and actions.');
  }
  const pageDocument = documentRoot || globalThis.document;
  const recommendationBooks = new Map();
  const esc = utils.sanitize;
  let boundMain = null;
  let renderVersion = 0;
  let shelves = []; // { subjectKey, label, books, from }: `from` is the first book shown

  function renderRecommendationsPage() {
    const main = pageDocument.getElementById('mainContent');
    if (!main) {
      console.error('[LibriQ] Missing #mainContent while rendering recommendations page.');
      return Promise.resolve();
    }
    const version = ++renderVersion;
    const books = (storage.getBooks() || []).filter(Boolean);
    const waiting = _waitingBooks(books);
    const online = actions.isOnline();
    recommendationBooks.clear();
    shelves = [..._buildSubjectDiscoveryState(books).rails, CLASSICS].map(rail => ({ ...rail, books: null, from: 0 }));
    main.innerHTML = `
      <div class="page bookcase discover-page" id="recommendationsPage">
        <header class="shelf-head"><div class="shelf-heading"><h1 class="shelf-title">Discover</h1></div></header>
        <div class="discover-ask">
          <button class="room-ask" type="button" data-action="open-search"><span class="home-icon home-icon--search" aria-hidden="true"></span>Title, author or ISBN</button>
          <p class="room-said">${books.length ? 'Picked from your shelves. Only you see this.' : 'Some good places to start. Add a few books and these shelves follow your taste.'}</p>
        </div>
        <p class="sr-only" id="discoverStatus" role="status"></p>
        <div id="subjectDiscoveryRoot" aria-busy="${online}">${online ? shelves.map(renderShelf).join('') : renderMessage('You are offline', waiting.length ? 'New books show here when you are connected. These are already on your shelf.' : 'New books show here when you are connected.')}</div>
        ${waiting.length ? renderShelf({ subjectKey: 'waiting', label: 'Waiting on your shelf', books: waiting, from: 0 }) : ''}
      </div>`;
    bindRecommendationActions(main);
    return online ? findBooks(books, version, main) : Promise.resolve();
  }

  async function findBooks(books, version, main) {
    say('Looking for books');
    const root = pageDocument.getElementById('subjectDiscoveryRoot');
    const current = () => version === renderVersion && (typeof main.querySelector !== 'function' || main.querySelector('#recommendationsPage'));
    // A book stands on one shelf only, and never when you already have it.
    const placed = [...books];
    // Each shelf fills as its own answer comes, so a slow book site holds back only its own.
    await Promise.all(shelves.map(async shelf => {
      const found = await searchFor(shelf);
      if (!current()) return;
      shelf.books = found.filter(book => {
        if (!book || placed.some(other => bookApi.isSameBook(other, book))) return false;
        placed.push(book);
        return true;
      });
      const section = [...(root?.children || [])].find(el => el.dataset.subject === shelf.subjectKey);
      if (!section) return;
      if (shelf.books.length) section.outerHTML = renderShelf(shelf);
      else section.remove();
    }));
    if (!root || !current()) return;
    shelves = shelves.filter(shelf => shelf.books.length);
    if (!shelves.length) root.innerHTML = renderMessage('No new books right now', 'The book sites did not answer. Try again in a moment, or search for a book.', '<button class="home-btn" type="button" data-action="refresh-recommendations">Try again</button>');
    root.setAttribute('aria-busy', 'false');
    say(shelves.length ? `${shelves.length} ${shelves.length === 1 ? 'shelf' : 'shelves'} of books found` : 'No new books right now');
  }

  async function searchFor({ subjectKey }) {
    try {
      const found = await (subjectKey === CLASSICS.subjectKey
        ? bookApi.searchCuratedClassics({ limit: ON_SHELF * 2, topic: 'classics' })
        : bookApi.searchBySubject(subjectKey, { limit: ON_SHELF * 2 }));
      return Array.isArray(found) ? found : [];
    } catch { return []; }
  }

  function say(words) {
    const status = pageDocument.getElementById('discoverStatus');
    if (status) status.textContent = words;
  }

  const renderMessage = (title, words, button = '') => `
          <div class="discover-message"><h2 class="ins-title">${title}</h2><p class="ins-soft">${words}</p>${button}</div>`;

  function renderShelf(shelf) {
    const { subjectKey, label, books, from } = shelf;
    const id = `discover-${esc(subjectKey.replace(/\W+/g, '-'))}`;
    return `
          <section class="shelf shelf--covers ins-best discover-shelf" data-subject="${esc(subjectKey)}" aria-labelledby="${id}">
            <div class="shelf-edge"><h2 class="shelf-name" id="${id}">${esc(label)}</h2>${books?.length > ON_SHELF ? `<button type="button" data-action="show-others" data-subject="${esc(subjectKey)}" aria-label="Show others: ${esc(label)}">Show others</button>` : ''}</div>
            <ul class="home-spines shelf-row">${renderBooks(books, from)}</ul>
            <div class="shelf-top" aria-hidden="true"></div>
          </section>`;
  }

  function renderBooks(books, from) {
    if (!books) return '<li class="discover-gap" aria-hidden="true"><span></span></li>'.repeat(ON_SHELF);
    return books.slice(from, from + ON_SHELF).map(buildRecommendationCard).join('');
  }

  function buildRecommendationCard(book) {
    const key = String(book.id || `discovery-${recommendationBooks.size}`);
    recommendationBooks.set(key, book);
    const saved = Boolean(_resolveSavedBook(book));
    return `<li>
      <button class="shelf-book" type="button" data-action="open-recommendation" data-book-id="${esc(key)}" data-book-saved="${saved ? '1' : '0'}" aria-label="${esc(saved ? `Details for ${book.title}` : `Add ${book.title} to your library`)}">${utils.buildCover(book, 'cover-md', { threeD: true })}</button>
      <div class="ins-beside"><p>${esc(book.title)}</p><p>${esc(book.author || 'Unknown author')}</p></div>
    </li>`;
  }

  function _buildSubjectDiscoveryState(books) {
    const safeBooks = Array.isArray(books) ? books.filter(Boolean) : [];
    const subjectCounts = new Map();

    safeBooks.forEach((book) => {
      const weight = (book.isFavorite ? 4 : 1) + (typeof book.rating === 'number' ? book.rating : 0) + (book.status === constants.STATUS.FINISHED ? 2 : 0);
      _subjectCandidatesFromBook(book).forEach((subject) => {
        const key = subject.toLowerCase();
        subjectCounts.set(key, (subjectCounts.get(key) || 0) + weight);
      });
    });

    const fallback = ['fiction', 'fantasy', 'romance'];
    const ranked = [...subjectCounts.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
    const selected = ranked.length ? ranked.slice(0, 3) : fallback;
    return { rails: selected.map(subjectKey => ({ label: utils.formatDisplayName(subjectKey), subjectKey })) };
  }

  function _subjectCandidatesFromBook(book) {
    const values = [...(Array.isArray(book?.subjects) ? book.subjects : []), ...(Array.isArray(book?.genres) ? book.genres : [])];
    // Catalogue codes such as "nyt:hardcover-fiction=2020" are not names for a shelf.
    return Array.from(new Set(values.map(value => String(value || '').trim()).filter(value => value && value.length <= 30 && !/[:=\d]/.test(value))));
  }

  function _waitingBooks(books) {
    const score = book => (book.isFavorite ? 10 : 0) + (Number(book.rating) || 0);
    return books.filter(book => book.status === constants.STATUS.WISHLIST).sort((a, b) => score(b) - score(a)).slice(0, ON_SHELF);
  }

  function _resolveSavedBook(book) {
    return storage.getBookById(book.id) || (storage.getBooks?.() || []).find(saved => bookApi.isSameBook(saved, book));
  }

  function _prepareRecommendationBook(book) {
    const sourceData = bookApi.buildSourceBadgeData(book);
    return {
      ...book,
      ...sourceData,
      description: book.description || 'No description available yet.',
      genres: Array.isArray(book.genres) ? book.genres : [],
      subjects: Array.isArray(book.subjects) ? book.subjects : [],
      sourceBadges: Array.isArray(book.sourceBadges) ? book.sourceBadges : Array.isArray(sourceData.sourceBadges) ? sourceData.sourceBadges : [],
      sources: Array.isArray(book.sources) ? book.sources : Array.isArray(sourceData.sources) ? sourceData.sources : [],
    };
  }

  function showOthers(trigger) {
    const shelf = shelves.find(item => item.subjectKey === trigger.dataset.subject);
    const row = trigger.closest?.('.discover-shelf')?.querySelector?.('.shelf-row');
    if (!shelf?.books || !row) return;
    shelf.from = shelf.from + ON_SHELF < shelf.books.length ? shelf.from + ON_SHELF : 0;
    row.innerHTML = renderBooks(shelf.books, shelf.from);
    row.scrollLeft = 0;
    say(`Other books on ${shelf.label}`);
  }

  function bindRecommendationActions(main) {
    if (boundMain === main) return;
    boundMain = main;
    main.addEventListener('click', event => {
      const trigger = event.target.closest?.('[data-action]');
      if (!trigger || (typeof main.contains === 'function' && !main.contains(trigger))) return;
      if (trigger.dataset.action === 'open-search') actions.openSearch?.();
      if (trigger.dataset.action === 'refresh-recommendations') renderRecommendationsPage();
      if (trigger.dataset.action === 'show-others') showOthers(trigger);
      if (trigger.dataset.action === 'open-recommendation') {
        const book = recommendationBooks.get(String(trigger.dataset.bookId || ''));
        if (!book) return;
        const saved = _resolveSavedBook(book);
        if (saved) library.showDetailsModal(saved.id);
        else library.showAddModal(_prepareRecommendationBook(book));
      }
    });
  }

  return renderRecommendationsPage;
}
