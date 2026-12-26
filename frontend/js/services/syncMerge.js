// How a remote snapshot is merged into this device's library. Pure: no
// storage, network or status changes; sync.js applies the result. The field
// helpers are passed in so the rules can be tested on their own.

export function compareTimes(a, b) {
  const at = new Date(a || 0).getTime();
  const bt = new Date(b || 0).getTime();
  if (!Number.isFinite(at) || !Number.isFinite(bt)) return 0;
  return at === bt ? 0 : (at > bt ? 1 : -1);
}

/**
 * @returns {{ books: object[], changed: boolean, conflicts: number, uploadNeeded: boolean, log: Array<[string, object]> }}
 *   books: the merged library (inputs are not mutated)
 *   uploadNeeded: a local copy is newer than the remote one and should go up
 *   log: [message, detail] pairs for the sync debug log
 */
export function mergeBooks({ localBooks, remoteBooks, fingerprint, normalize, mergeOne, toLocal }) {
  const byId = new Map(localBooks.map(book => [book.id, book]));
  const books = localBooks.map(book => ({ ...book }));
  const log = [];
  let changed = false;
  let conflicts = 0;
  let uploadNeeded = false;
  const indexOf = id => books.findIndex(book => book.id === id);

  remoteBooks.forEach(remote => {
    if (!remote?.id) return;
    const local = byId.get(remote.id);
    const remoteTime = remote.updatedAt || remote.createdAt || null;
    const localTime = local?.updatedAt || local?.createdAt || null;
    const remoteFavorite = typeof remote.isFavorite === 'boolean' ? remote.isFavorite : null;

    // A tombstone at least as new as the local edit removes the book.
    if (remote.deletedAt && compareTimes(remote.deletedAt, localTime) >= 0) {
      const idx = indexOf(remote.id);
      if (idx !== -1) {
        books.splice(idx, 1);
        changed = true;
        log.push(['remote book applied', { bookId: remote.id, reason: 'deletedAt tombstone', remoteFavorite }]);
      }
      return;
    }

    if (!local) {
      books.push(toLocal(remote));
      changed = true;
      log.push(['remote book applied', { bookId: remote.id, reason: 'new book from remote', remoteFavorite }]);
      return;
    }

    const cmp = compareTimes(remoteTime, localTime);
    if (cmp > 0) {
      books[indexOf(remote.id)] = mergeOne(local, remote);
      changed = true;
      log.push(['remote book applied', { bookId: remote.id, reason: 'remote newer', remoteFavorite, localFavorite: Boolean(local.isFavorite) }]);
      return;
    }
    if (cmp < 0) {
      uploadNeeded = true;
      log.push(['remote book skipped', { bookId: remote.id, reason: 'local newer, queued upload', remoteFavorite, localFavorite: Boolean(local.isFavorite) }]);
      return;
    }

    // Timestamp tie.
    const favoriteChanged = typeof remote.isFavorite === 'boolean' && local.isFavorite !== remote.isFavorite;
    const hasRemoteUpdatedAt = Boolean(remote.updatedAt || remote.createdAt);
    if (favoriteChanged && (!hasRemoteUpdatedAt || remote.updatedAt === local.updatedAt)) {
      books[indexOf(remote.id)] = mergeOne(local, remote);
      changed = true;
      log.push(['remote book applied', { bookId: remote.id, reason: 'favorite changed on timestamp tie', remoteFavorite, localFavorite: Boolean(local.isFavorite) }]);
    } else if (remote.deletedAt && compareTimes(remote.deletedAt, local?.updatedAt || local?.createdAt || null) >= 0) {
      const idx = indexOf(remote.id);
      if (idx !== -1) {
        books.splice(idx, 1);
        changed = true;
      }
    } else if (fingerprint(normalize(local)) === fingerprint(remote)) {
      // Same timestamp and same content: our own upload coming back through
      // the listener, not a conflict.
      log.push(['remote book skipped', { bookId: remote.id, reason: 'echo of local book' }]);
    } else {
      conflicts += 1;
      log.push(['remote book skipped', { bookId: remote.id, reason: 'timestamp tie or missing timestamp', remoteFavorite, localFavorite: Boolean(local.isFavorite), remoteUpdatedAt: remote.updatedAt || null, localUpdatedAt: local.updatedAt || null }]);
    }
  });

  return { books, changed, conflicts, uploadNeeded, log };
}

// Details a reader can empty. Quotes and reviews are left out: they are the reader's own words,
// and nothing in the record says whether the other device ever had them.
const CLEARABLE = {
  description: null, coverUrl: null, genres: [], subjects: [], publisher: null, publishYear: null, language: null,
  rating: null, dateStarted: null, dateFinished: null,
};
const isEmpty = value => !value || (Array.isArray(value) && !value.length);

/**
 * Merging keeps our value where the other copy has none, so a detail emptied on another device
 * would stay here and then be uploaded again. This empties it here too.
 * - Only from a newer copy, and only for a field that copy really carries.
 * - Not while this device has unsent changes to the book.
 * - A note goes only if it was emptied after ours was written.
 */
export function followCleared(merged, local, remote, { unsent = false } = {}) {
  if (compareTimes(remote.updatedAt, local.updatedAt) <= 0) return merged;
  const cleared = {};
  if (!unsent) {
    for (const [field, empty] of Object.entries(CLEARABLE)) {
      if (field in remote && isEmpty(remote[field]) && !isEmpty(local[field])) cleared[field] = Array.isArray(empty) ? [] : empty;
    }
    if ('description' in cleared) Object.assign(cleared, { shortDescription: null, descriptionCleared: true });
  }
  if (local.notes && remote.notes === '' && remote.notesUpdatedAt && compareTimes(remote.notesUpdatedAt, local.notesUpdatedAt) > 0) {
    cleared.notes = '';
  }
  return { ...merged, ...cleared };
}

/**
 * The synced copy of a book has no room for "the reader emptied the description", so when the
 * synced library replaces the one on this device, that is carried over here.
 */
export function keepCleared(books, localBooks) {
  const cleared = new Set(localBooks.filter(book => book?.descriptionCleared || book?.description).map(book => book.id));
  return books.map(book => (cleared.has(book.id) && !book.description ? { ...book, descriptionCleared: true } : book));
}

/**
 * Ids of local delete tombstones that no longer apply: the same book is in
 * the local library again with an edit newer than the delete (undo, or the
 * book was added back). Uploading such a tombstone would delete the book in
 * the cloud right after it was restored.
 */
export function supersededTombstoneIds(books, tombstones) {
  const byId = new Map(books.map(book => [book.id, book]));
  return tombstones
    .filter(tombstone => {
      const book = byId.get(tombstone?.id);
      return book && compareTimes(book.updatedAt || book.createdAt, tombstone.deletedAt) > 0;
    })
    .map(tombstone => tombstone.id);
}
