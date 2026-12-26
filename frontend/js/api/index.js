import * as BookIdentity from './bookIdentity.js';
import { NormalizeBook } from './normalizeBook.js';
import { OpenLibraryAPI } from './openLibrary.js';
import { GoogleBooksAPI } from './googleBooks.js';
import { GutendexAPI } from './gutendex.js';
import { InternetArchiveAPI } from './internetArchive.js';
import { WikipediaAPI } from './wikipedia.js';
import { MergeBooks } from './mergeBooks.js';
import { BookCache } from './cache.js';
import { MIN_SEARCH_LENGTH } from '../shared/searchQuery.js';

export const BookAPI = (() => {
  if (typeof window !== 'undefined') window.LibriqApiMeta = window.LibriqApiMeta || Object.freeze({
    appName: 'LibriQ',
    appVersion: '4.6',
    contactEmail: 'support@libriq.app',
  });

  let _lastSearchMeta = {
    query: '',
    fromCache: false,
    offline: false,
    blockedOffline: false,
    networkFailure: false,
  };

  async function searchCuratedClassics(options = {}) {
    const found = await OpenLibraryAPI.searchFreeClassics(options);
    return found.length ? found : GutendexAPI.searchCuratedClassics(options);
  }

  async function searchBooks(query) {
    const q = (query || '').trim();
    if (q.length < MIN_SEARCH_LENGTH) return [];

    _lastSearchMeta = {
      query: q,
      fromCache: false,
      offline: !navigator.onLine,
      blockedOffline: false,
      networkFailure: false,
    };

    if (BookCache.has(q)) {
      _lastSearchMeta.fromCache = true;
      return BookCache.get(q);
    }

    if (!navigator.onLine) {
      _lastSearchMeta.blockedOffline = true;
      return [];
    }

    const [olBooks, gbBooks] = await Promise.all([
      OpenLibraryAPI.search(q),
      GoogleBooksAPI.search(q),
    ]);

    const hadNetworkFailure = Boolean(
      OpenLibraryAPI.hadNetworkFailure?.() || GoogleBooksAPI.hadNetworkFailure?.()
    );

    let results;

    if (olBooks.length > 0) {
      results = MergeBooks.merge(olBooks, gbBooks);
    } else if (gbBooks.length > 0) {
      results = gbBooks;
    } else {
      results = [];
    }

    results = await _enrichSearchDescriptions(results);

    if (results.length === 0 && hadNetworkFailure) {
      _lastSearchMeta.offline = true;
      _lastSearchMeta.networkFailure = true;
    }

    if (results.length > 0) {
      BookCache.set(q, results);
    }

    return results;
  }

  async function lookupISBN(isbn) {
    if (!isbn) return null;

    const cacheKey = `isbn:${isbn}`;
    if (BookCache.has(cacheKey)) {
      return BookCache.get(cacheKey)?.[0] || null;
    }

    const [olBook, gbBook] = await Promise.all([
      OpenLibraryAPI.lookupISBN(isbn),
      GoogleBooksAPI.lookupISBN(isbn),
    ]);

    let result = MergeBooks.mergeOne(olBook, gbBook);
    if (
      result &&
      !NormalizeBook.isUsefulDescription(result.description) &&
      typeof OpenLibraryAPI.enrichBook === 'function' &&
      (result.openLibraryWorkKey || String(result.openLibraryId || '').includes('/works/'))
    ) {
      result = await OpenLibraryAPI.enrichBook(result);
    }

    if (result) {
      BookCache.set(cacheKey, [result]);
    }

    return result;
  }

  async function searchOpenLibrary(query) {
    return OpenLibraryAPI.search(query);
  }

  async function searchGoogleBooks(query) {
    return GoogleBooksAPI.search(query);
  }

  async function _enrichSearchDescriptions(results) {
    if (!Array.isArray(results) || results.length === 0) return [];
    const needsDescription = results
      .map((book, index) => ({ book, index }))
      .filter(({ book }) => (
        !NormalizeBook.isUsefulDescription(book.description) &&
        (book.openLibraryWorkKey || String(book.openLibraryId || '').includes('/works/'))
      ))
      .slice(0, 6);
    if (needsDescription.length === 0) return results;

    const enriched = await Promise.all(needsDescription.map(({ book }) => OpenLibraryAPI.enrichBook(book)));
    const next = results.slice();
    enriched.forEach((book, idx) => {
      if (book) next[needsDescription[idx].index] = book;
    });
    return next;
  }

  async function fetchBookDescription(book) {
    if (!book) return null;
    if (NormalizeBook.isUsefulDescription(book.description)) {
      return book.description;
    }

    // 1. If Open Library work key exists, try enriching work record
    if (book.openLibraryWorkKey || String(book.openLibraryId || '').includes('/works/')) {
      try {
        const enriched = await OpenLibraryAPI.enrichBook(book);
        if (NormalizeBook.isUsefulDescription(enriched?.description)) {
          return enriched.description;
        }
      } catch {
        // continue to Wikipedia fallback
      }
    }

    // 2. Try Wikipedia summary
    try {
      const wiki = await WikipediaAPI.findBookDescription(book);
      if (NormalizeBook.isUsefulDescription(wiki?.description)) {
        return wiki.description;
      }
    } catch {
      return null;
    }

    return null;
  }

  return {
    searchBooks,
    lookupISBN,
    searchOpenLibrary,
    searchGoogleBooks,
    searchBySubject: OpenLibraryAPI.searchBySubject,
    searchCuratedClassics,
    enrichBook: OpenLibraryAPI.enrichBook,
    enrichBookLinks: InternetArchiveAPI.enrichBookLinks,
    fetchBookDescription,
    findWikipediaDescription: WikipediaAPI.findBookDescription,
    isSameBook: BookIdentity.isSameBook,
    getSourceLabels: BookIdentity.getSourceLabels,
    normalizeSource: BookIdentity.normalizeSource,
    buildSourceBadgeData: BookIdentity.buildSourceBadgeData,
    chooseBestDescription: NormalizeBook.chooseBestDescription,
    isUsefulDescription: NormalizeBook.isUsefulDescription,
    normalizeDescriptionText: NormalizeBook.normalizeDescriptionText,
    getLastSearchMeta: () => ({ ..._lastSearchMeta }),
  };

})();
