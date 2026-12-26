// When a finished book was finished. Without a finish date it is the last day the book changed,
// so every screen counts the book in the same year.
export function finishedDate(book) {
  if (book?.status !== 'finished') return null;
  for (const value of [book.dateFinished, book.completedAt, book.finishedAt, book.updatedAt, book.createdAt, book.dateAdded]) {
    const time = new Date(value || 0).getTime();
    if (Number.isFinite(time) && time > 0) return new Date(time).toISOString();
  }
  return null;
}

// The year on the reader's own calendar.
export function finishedYear(book) {
  const date = finishedDate(book);
  return date ? new Date(date).getFullYear() : null;
}
