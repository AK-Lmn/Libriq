// Books added while nobody was signed in ("continue offline"). On a shared device they can
// belong to anyone, so they never move into an account by themselves: the reader is asked, and
// a yes moves them once. A no leaves them on the device and is remembered for that account.

/**
 * ask(books): resolves true (add them), false (no), or null when the question could not be shown.
 * @returns {Promise<{ status: 'none'|'later'|'declined'|'failed'|'added', count?: number }>}
 */
export async function offerSignedOutBooks({ storage, uid, ask, isSameBook, mergeRecords, queueActivity = () => {} }) {
  if (!uid || storage.getActiveAccountUid() !== uid) return { status: 'none' };
  const { books, activity, declinedIds } = storage.getSignedOutLibrary();
  const known = new Set([...declinedIds, ...storage.getBooks().map(book => book.id)]);
  if (!books.some(book => !known.has(book.id))) return { status: 'none' };

  const answer = await ask(books);
  // Another reader may have signed in while the question was open.
  if (answer === null || storage.getActiveAccountUid() !== uid) return { status: 'later' };
  if (!answer) {
    storage.declineSignedOutLibrary(books.map(book => book.id));
    return { status: 'declined' };
  }

  // Oldest first: each one goes to the front of the list.
  for (const book of [...books].reverse()) {
    const mine = storage.getBooks().find(saved => saved.id === book.id || isSameBook(saved, book));
    const saved = mine ? storage.updateBook(mine.id, mergeRecords(mine, book)) : storage.restoreBook(book);
    if (!saved) return { status: 'failed' };
  }
  const have = new Set(storage.getActivityLog().map(event => event.id));
  const events = activity.filter(event => !have.has(event.id));
  if (events.length) {
    storage.replaceActivityLog([...storage.getActivityLog(), ...events]);
    events.forEach(queueActivity);
  }
  storage.clearSignedOutLibrary();
  return { status: 'added', count: books.length };
}
