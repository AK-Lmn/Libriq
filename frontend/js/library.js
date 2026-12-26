import { BookAPI } from './api/index.js';
import { LIBRIQ } from './data.js';
import { Storage } from './storage.js';
import { Utils } from './utils.js';
import { LibriqFirebase } from './firebase-client.js';
import { createBookDetailsPage } from './features/bookDetails/bookDetailsPage.js';
import { confirmAction } from './components/ui/confirmation.js';
import { createAddBookPage } from './features/addBook/addBookPage.js';
import { shelfName } from './features/bookDetails/bookDetailsView.js';

export const Library = (() => {
  let initialized = false;

  function init() {
    if (initialized) return;
    initialized = true;
    _autoEnrichMissingDescriptions();
  }

  function _autoEnrichMissingDescriptions() {
    try {
      if (typeof Storage === 'undefined' || typeof Storage.getBooks !== 'function') return;
      const books = Storage.getBooks();
      const missing = books.filter(b => b && !b.description && !b.descriptionCleared);
      if (missing.length === 0) return;

      let seq = Promise.resolve();
      missing.slice(0, 10).forEach((b, idx) => {
        seq = seq
          .then(() => new Promise(resolve => setTimeout(resolve, idx === 0 ? 600 : 1200)))
          .then(() => refreshMetadata(b.id))
          .then(res => {
            if (res?.status === 'updated') {
              Navigation?.renderCurrentPage?.();
            }
          })
          .catch(error => console.warn('[Libriq] Metadata refresh failed:', error));
      });
    } catch {
      // non-fatal
    }
  }

  function _logActivity(type, book, payload = {}, source = null) {
    const event = Storage.buildActivityEvent(type, book, payload, source);
    if (event) {
      Storage.addActivityEvent(event);
      LibriqFirebase.queueActivitySync(event);
    }
  }

  function _parseShelfInput(value) {
    return Array.from(new Set(
      String(value || '')
        .split(',')
        .map(item => item.trim())
        .filter(Boolean)
    ));
  }

  function updateProgress(bookId, currentPage) {
    const book = Storage.getBookById(bookId);
    if (!book) return;

    const updates = { currentPage };

    if (book.pageCount && currentPage >= book.pageCount) {
      updates.status = LIBRIQ.STATUS.FINISHED;
      updates.dateFinished = new Date().toISOString();
      Utils.toast(`Congratulations! You finished "${book.title}"`, 'success');
    }

    Storage.updateBook(bookId, updates);
    Storage.updateStreak();
    const updated = Storage.getBookById(bookId);
    _logActivity(
      updates.status === LIBRIQ.STATUS.FINISHED ? 'book_finished' : 'progress_updated',
      updated,
      { currentPage, pageCount: updated?.pageCount || 0 },
      updated?.source || 'system'
    );
    Navigation.updateBadges();
    return updated;
  }


  function setStatus(bookId, newStatus) {
    const updates = { status: newStatus };
    const before = Storage.getBookById(bookId);

    if (newStatus === LIBRIQ.STATUS.READING) {
      // Picking up a book you set aside: you started it the first time.
      const pickedUp = before?.status === LIBRIQ.STATUS.DNF && before.dateStarted;
      updates.dateStarted = pickedUp || new Date().toISOString();
    }
    if (newStatus === LIBRIQ.STATUS.FINISHED) {
      updates.dateFinished = new Date().toISOString();
      updates.currentPage  = before?.pageCount || 0;
      Storage.updateStreak();
    }

    const book = Storage.updateBook(bookId, updates);
    if (!book) return null;
    _logActivity('status_changed', book, { status: newStatus }, book?.source || 'system');
    if (newStatus === LIBRIQ.STATUS.FINISHED) {
      _logActivity('book_finished', book, { status: newStatus }, book?.source || 'system');
    }
    Utils.toast(`Moved to ${shelfName(newStatus)}`, 'success');
    Navigation.updateBadges();
    return book;
  }

  // Saves what was changed in the edit form (readEditForm has checked it).
  function _saveEdit(bookId, patch) {
    const book = Storage.updateBook(bookId, patch);
    if (!book) return null;
    const log = (type, payload) => _logActivity(type, book, payload, book.source || 'system');
    const { FINISHED } = LIBRIQ.STATUS;
    if (patch.status) log('status_changed', { status: patch.status });
    if (patch.status === FINISHED && new Date(book.dateFinished).toDateString() === new Date().toDateString()) {
      log('book_finished', { status: FINISHED });
      Storage.updateStreak();
    }
    if (!patch.status) log('metadata_refreshed', { status: 'updated' });
    Utils.toast('Changes saved', 'success');
    return book;
  }

  function setRating(bookId, rating) {
    const current = Storage.getBookById(bookId);
    if (!current) return;
    const newRating = current.rating === rating ? null : rating;
    Storage.updateBook(bookId, { rating: newRating });
    _logActivity('rating_updated', Storage.getBookById(bookId), { rating: newRating }, current.source || 'system');
    Utils.toast(newRating ? `Rated ${newRating} of 5` : 'Rating cleared', 'info');
    const detailsModal = document.getElementById('bookDetailsModal');
    if (detailsModal && !detailsModal.hasAttribute('hidden')) return; // it fills in its own stars
    if (Navigation.currentPage === 'library' || Navigation.currentPage === 'finished') {
      Navigation.renderCurrentPage();
    }
  }

  function toggleFavorite(bookId) {
    const book = Storage.toggleFavorite(bookId);
    const msg = book?.isFavorite ? 'Added to favorites' : 'Removed from favorites';
    _logActivity(book?.isFavorite ? 'favorite_added' : 'favorite_removed', book, {}, book?.source || 'system');
    Utils.toast(msg, book?.isFavorite ? 'success' : 'info');
    return book;
  }


  async function removeBook(bookId, title) {
    if (!await confirmAction(`Remove "${title}" from your library?`, { title: 'Remove book?', confirmLabel: 'Remove book' })) return;
    if (!Storage.removeBook(bookId)) return;
    Utils.toast(`"${title}" removed`, 'info');
    Navigation.updateBadges();
    Navigation.renderCurrentPage();
  }
  async function refreshMetadata(bookId) {
    const current = Storage.getBookById(bookId);
    if (!current) return { status: 'error' };

    let candidate = await _fetchMetadataCandidate(current);
    if (candidate?.source === 'openlibrary') {
      candidate = await BookAPI.enrichBook(candidate);
    }
    if (candidate) {
      candidate = await BookAPI.enrichBookLinks({ ...current, ...candidate });
    }

    const updates = candidate ? _buildMetadataUpdates(current, candidate) : {};

    // If description is still missing, query Wikipedia / Open Library fallback
    if (!current.description && !updates.description) {
      try {
        const fallbackDesc = await BookAPI.fetchBookDescription(current);
        if (fallbackDesc) {
          updates.description = fallbackDesc;
          updates.shortDescription = fallbackDesc;
        }
      } catch {
        // ignore fallback errors
      }
    }

    if (Object.keys(updates).length === 0) return { status: 'no-new' };

    Storage.updateBook(bookId, updates);
    const updated = Storage.getBookById(bookId);
    _logActivity('metadata_refreshed', updated, { status: 'updated' }, updated?.source || 'system');
    return { status: 'updated' };
  }

  async function _autoEnrichDescription(bookId) {
    const current = Storage.getBookById(bookId);
    if (!current || current.description || current.descriptionCleared) return false;
    try {
      const desc = await BookAPI.fetchBookDescription(current);
      if (desc) {
        Storage.updateBook(bookId, { description: desc, shortDescription: desc });
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  // What the way back from a page like Book details is called.
  const PLACE_NAMES = { dashboard: 'Home', library: 'Library', reading: 'Library', wishlist: 'Library', finished: 'Library', quotes: 'Quotes', recommendations: 'Discover', stats: 'Insights', favorites: 'Library' };
  const placeName = () => PLACE_NAMES[globalThis.Navigation?.currentPage];

  const bookDetailsFeature = createBookDetailsPage({
    confirmAction,
    storage: Storage,
    utils: Utils,
    constants: LIBRIQ,
    bookApi: BookAPI,
    createId: () => crypto.randomUUID(),
    actions: {
      logActivity: (...args) => _logActivity(...args),
      parseShelfInput: value => _parseShelfInput(value),
      showProgressModal: bookId => showProgressModal(bookId),
      setStatus: (bookId, status) => setStatus(bookId, status),
      setRating: (bookId, rating) => setRating(bookId, rating),
      refreshMetadata: bookId => refreshMetadata(bookId),
      autoEnrichDescription: bookId => _autoEnrichDescription(bookId),
      toggleFavorite: bookId => toggleFavorite(bookId),
      editBook: (bookId, options) => {
        const book = Storage.getBookById(bookId);
        if (book) addBookFeature.openEdit(book, { ...options, back: 'Book' });
      },
      updateBadges: () => globalThis.Navigation?.updateBadges?.(),
      renderCurrentPage: () => globalThis.Navigation?.renderCurrentPage?.(),
      placeName,
    },
  });

  function showDetailsModal(bookId) {
    return bookDetailsFeature.render(bookId);
  }

  function closeDetailsModal() {
    return bookDetailsFeature.close();
  }

  function _normalizeMatchKey(book) {
    const clean = (str) => (str || '')
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const authorWord = clean(book.author).split(' ')[0] || '';
    return `${clean(book.title)}|${authorWord}`;
  }

  async function _fetchMetadataCandidate(book) {
    try {
      if (book.isbn) {
        const byIsbn = await BookAPI.lookupISBN(book.isbn);
        if (byIsbn) return byIsbn;
      }

      const query = `${book.title} ${book.author || ''}`.trim();
      const results = await BookAPI.searchBooks(query);
      if (!Array.isArray(results) || results.length === 0) return null;

      // 1. Exact match
      const targetKey = _normalizeMatchKey(book);
      const exact = results.find(result => _normalizeMatchKey(result) === targetKey);
      if (exact) return exact;

      // 2. Fuzzy match
      const clean = (str) => (str || '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
      const cleanBookTitle = clean(book.title);
      const authorTokens = clean(book.author).split(' ').filter(token => token.length > 2);

      const fuzzy = results.find(result => {
        const cleanResultTitle = clean(result.title);
        const titleMatch = cleanResultTitle.startsWith(cleanBookTitle) ||
                           cleanBookTitle.startsWith(cleanResultTitle) ||
                           cleanResultTitle.includes(cleanBookTitle) ||
                           cleanBookTitle.includes(cleanResultTitle);
        if (!titleMatch) return false;
        if (authorTokens.length === 0) return true;
        const resultAuthor = clean(result.author);
        return authorTokens.some(token => resultAuthor.includes(token));
      });

      return fuzzy || results[0] || null;
    } catch (err) {
      console.warn('[Libriq] Metadata refresh failed:', err);
      return null;
    }
  }

  function _buildMetadataUpdates(current, candidate) {
    const updates = {};
    const fields = ['pageCount', 'publisher', 'publishYear', 'coverUrl', 'genres', 'language', 'isbn', 'googleBooksId', 'openLibraryId', 'gutendexId', 'gutenbergId', 'internetArchiveId', 'internetArchiveIds', 'archiveUrl', 'readableSourceLinks'];

    fields.forEach((field) => {
      const currentValue = current[field];
      const candidateValue = candidate[field];
      const currentMissing =
        currentValue === null ||
        currentValue === undefined ||
        currentValue === '' ||
        (field === 'pageCount' && currentValue <= 0) ||
        (field === 'genres' && (!Array.isArray(currentValue) || currentValue.length === 0));
      const candidateValid =
        candidateValue !== null &&
        candidateValue !== undefined &&
        candidateValue !== '' &&
        (field !== 'pageCount' || candidateValue > 0) &&
        (field !== 'genres' || (Array.isArray(candidateValue) && candidateValue.length > 0));

      if (currentMissing && candidateValid) {
        updates[field] = candidateValue;
      }
    });

    const helper = BookAPI;
    const currentDescriptionUseful = helper.isUsefulDescription(current.description);
    const bestDescription = currentDescriptionUseful
      ? helper.normalizeDescriptionText(current.description)
      : helper.chooseBestDescription([
          { text: candidate.description, source: candidate.source || 'candidate', language: candidate.language, full: true },
          { text: candidate.shortDescription, source: candidate.source || 'candidate-snippet', language: candidate.language, snippet: true },
          { text: current.description, source: current.source || 'saved', language: current.language, full: true },
        ]);
    if (!currentDescriptionUseful && bestDescription && bestDescription !== helper.normalizeDescriptionText(current.description)) {
      updates.description = bestDescription;
    }

    const bestShortDescription = helper.chooseBestDescription([
      { text: current.shortDescription, source: current.source || 'saved-snippet', language: current.language, snippet: true },
      { text: candidate.shortDescription, source: candidate.source || 'candidate-snippet', language: candidate.language, snippet: true },
      { text: bestDescription || candidate.description, source: candidate.source || 'candidate', language: candidate.language, full: true },
    ], { preferShort: true });
    if (bestShortDescription && bestShortDescription !== helper?.normalizeDescriptionText?.(current.shortDescription)) {
      updates.shortDescription = bestShortDescription;
    }

    return updates;
  }

  // Adding a book, by search or by hand, and changing your page (features/addBook).
  const addBookFeature = createAddBookPage({
    utils: Utils,
    actions: {
      placeName: () => placeName(),
      addBook: (fields, { byHand }) => _addBook(fields, byHand),
      saveEdit: (bookId, patch) => _saveEdit(bookId, patch),
      savePage: (bookId, page) => {
        const updated = updateProgress(bookId, page);
        if (updated && updated.status !== LIBRIQ.STATUS.FINISHED) Utils.toast(`Page ${page} saved`, 'success');
        Navigation.renderCurrentPage();
      },
      finishBook: bookId => {
        setStatus(bookId, LIBRIQ.STATUS.FINISHED);
        Navigation.renderCurrentPage();
      },
      added: book => {
        Utils.toast(`“${book.title}” is on your ${shelfName(book.status)} shelf`, 'success');
        Navigation.updateBadges();
        Navigation.renderCurrentPage();
        if (book.description && book.coverUrl && book.pageCount) return;
        refreshMetadata(book.id).then(res => {
          if (res?.status === 'updated') Navigation.renderCurrentPage();
        }).catch(error => console.warn('[Libriq] Metadata refresh failed:', error));
      },
    },
  });

  function _addBook(fields, byHand) {
    const now = new Date().toISOString();
    const { STATUS } = LIBRIQ;
    const book = Storage.addBook({
      ...(byHand ? {
        id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        source: 'manual',
        isFavorite: false,
        notes: '',
        notesUpdatedAt: null,
        dateAdded: now,
      } : {}),
      ...fields,
      dateStarted: fields.status !== STATUS.WISHLIST ? now : null,
      dateFinished: fields.status === STATUS.FINISHED ? now : null,
    });
    if (!book) return null;
    if (byHand) _logActivity('manual_book_added', book, { status: book.status, rating: book.rating || null }, 'manual');
    else _logActivity('book_added', book, { status: book.status }, book.source || 'api');
    return book;
  }

  // `from` is where the chosen book stood on screen, so it can travel to its shelf from there.
  // `back` names what is behind, and `onAdded` lets that close too.
  function showAddModal(book, { manual = false, ...options } = {}) {
    if (manual) addBookFeature.openByHand(book, options);
    else addBookFeature.openChosen(book, options);
  }

  function closeAddModal() {
    addBookFeature.close();
  }

  function showProgressModal(bookId) {
    const book = Storage.getBookById(bookId);
    if (book) addBookFeature.openUpdatePage(book);
  }

  return {
    init,
    showAddModal, closeAddModal, placeName,
    updateProgress, setStatus, setRating,
    toggleFavorite, removeBook,
    showProgressModal,
    showDetailsModal, closeDetailsModal,
    refreshMetadata,
  };
})();

if (typeof window !== 'undefined') window.Library = Library;
