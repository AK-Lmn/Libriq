import { readFraction } from '../../shared/book3d.js';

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
