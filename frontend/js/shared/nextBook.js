// What to read next: the books on Want to read, put in an order, each with a reason taken from
// the reader's own shelves. Nothing leaves the device, and the order stays the same until the
// shelves change.
import { genreNames } from './bookWords.js';

const SHORT = 250; // pages, at most
const LONG = 450; // pages, at least
const LOVED = 4; // stars
export const SHOWN = 3; // books that stand on the shelf at once
const SAME_AUTHOR = 6; // what sharing an author is worth, next to 1 for a genre
const MOST_SHARED = 3; // genres that count

// Said of so many books that sharing one means nothing.
const VAGUE = new Set(['fiction', 'nonfiction', 'non-fiction', 'general', 'novel', 'novels', 'literature', 'books', 'book', 'reading level', 'large type books', 'accessible book', 'protected daisy', 'in library', 'long now manual for civilization', 'open library staff picks', 'open_syllabus_project', 'translations', 'english language', 'new york times bestseller', 'bestseller', 'juvenile fiction']);

const fold = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const pagesOf = book => Math.max(0, Math.floor(Number(book.pageCount) || 0));
const addedOf = book => new Date(book.dateAdded || book.createdAt || NaN).getTime() || 0;
const starsOf = book => Number(book.rating) || 0;
const authorOf = book => { const name = fold(book.author); return name === 'unknown author' ? '' : name; };
const isLoved = book => Boolean(book.isFavorite) || starsOf(book) >= LOVED;

const likedOf = book => (book.isFavorite ? 4 : isLoved(book) ? starsOf(book) - 1 : 0);

// The genres of a book, by their folded name.
export function clearGenres(book) {
  const names = genreNames([...(Array.isArray(book.genres) ? book.genres : []), ...(Array.isArray(book.subjects) ? book.subjects : [])]);
  return new Map(names.filter(name => name.length <= 30 && !/[:=\d]/.test(name) && !VAGUE.has(fold(name))).map(name => [fold(name), name]));
}

const howLiked = book => (book.isFavorite ? 'one of your favorites' : starsOf(book) >= LOVED ? `which you gave ${starsOf(book)} stars` : 'which you finished');

// The finished book that speaks loudest for this one, and what the two share.
function kinship(book, genres, read) {
  const author = authorOf(book);
  if (!author && !genres.size) return null;
  let best = null;
  for (const other of read) {
    const sameAuthor = Boolean(author) && other.author === author;
    // Most liked first, so once even a perfect match cannot win, nothing after it can.
    if (best && best.score >= other.liked + SAME_AUTHOR + MOST_SHARED) break;
    let shared = 0;
    let first = '';
    for (const key of other.genres.keys()) {
      if (!genres.has(key)) continue;
      first ||= key;
      if (++shared === MOST_SHARED) break;
    }
    if (!sameAuthor && !shared) continue;
    const score = (sameAuthor ? SAME_AUTHOR : 0) + shared + other.liked;
    if (!best || score > best.score) best = { score, sameAuthor, first, other };
  }
  if (!best) return null;
  const { score, sameAuthor, first, other } = best;
  return {
    score,
    loved: isLoved(other.book),
    reason: sameAuthor
      ? `By the author of ${other.book.title}, ${howLiked(other.book)}.`
      : `${genres.get(first)}, like ${other.book.title}, ${howLiked(other.book)}.`,
  };
}

const since = book => (addedOf(book) ? new Date(addedOf(book)).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : '');

function survey(books) {
  const all = (Array.isArray(books) ? books : []).filter(Boolean);
  // A finished book with a low rating says what not to pick, so it is never a reason.
  const done = all.filter(book => book.status === 'finished').map(book => ({ book, author: authorOf(book), genres: clearGenres(book), liked: likedOf(book) }));
  const read = done.filter(({ book }) => isLoved(book) || !starsOf(book)).sort((a, b) => b.liked - a.liked);
  const finished = new Set(done.flatMap(({ genres }) => [...genres.keys()]));
  const waiting = all.filter(book => book.status === 'wishlist').sort((a, b) => addedOf(a) - addedOf(b));
  const dated = waiting.filter(addedOf);
  const longest = dated.length > 1 && since(dated[0]) !== since(dated[1]) ? dated[0] : null;
  return waiting.map(book => {
    const genres = clearGenres(book);
    const kin = kinship(book, genres, read);
    return {
      book,
      kin,
      pages: pagesOf(book),
      fresh: finished.size && genres.size && [...genres.keys()].every(key => !finished.has(key)) ? [...genres.values()][0] : '',
      wait: book === longest ? `Waiting longest, since ${since(book)}.` : since(book) ? `On your shelf since ${since(book)}.` : 'Waiting on your shelf.',
    };
  });
}

const byKin = (a, b) => (b.kin?.score || 0) - (a.kin?.score || 0);

// Two that suit your taste, then the one that has waited longest, and round again.
function mixed(entries) {
  const suited = entries.filter(entry => entry.kin).sort(byKin);
  const taken = new Set();
  const order = [];
  let nextSuited = 0;
  let nextWaiting = 0;
  while (order.length < entries.length) {
    while (taken.has(suited[nextSuited])) nextSuited++;
    while (taken.has(entries[nextWaiting])) nextWaiting++;
    const kin = order.length % SHOWN < 2 ? suited[nextSuited] : null;
    const entry = kin || entries[nextWaiting];
    taken.add(entry);
    order.push({ book: entry.book, reason: kin ? kin.kin.reason : entry.wait });
  }
  return order;
}

const MOODS = {
  short: {
    label: 'Short',
    fits: entry => entry.pages > 0 && entry.pages <= SHORT,
    sort: (a, b) => a.pages - b.pages,
    reason: entry => `Only ${entry.pages} ${entry.pages === 1 ? 'page' : 'pages'}.`,
  },
  long: {
    label: 'Long',
    fits: entry => entry.pages >= LONG,
    sort: (a, b) => b.pages - a.pages,
    reason: entry => `${entry.pages.toLocaleString('en-US')} pages to settle into.`,
  },
  favorites: { label: 'Like my favorites', fits: entry => entry.kin?.loved, sort: byKin, reason: entry => entry.kin.reason },
  different: { label: 'Something different', fits: entry => entry.fresh, sort: () => 0, reason: entry => `You haven’t finished any ${entry.fresh} here yet.` },
};

// `picks` is every book on Want to read that fits the mood, best first, as { book, reason }.
// `moods` are the ones worth offering: those that leave some books in and some out.
export function whatNext(books, mood = 'any') {
  const entries = survey(books);
  const chosen = Object.hasOwn(MOODS, mood) ? MOODS[mood] : null;
  const picks = chosen
    ? entries.filter(chosen.fits).sort(chosen.sort).map(entry => ({ book: entry.book, reason: chosen.reason(entry) }))
    : mixed(entries);
  const some = entries.length <= SHOWN ? [] : Object.entries(MOODS).filter(([, { fits }]) => {
    const count = entries.filter(fits).length;
    return count > 0 && count < entries.length;
  }).map(([key, { label }]) => ({ key, label }));
  return { picks, moods: some.length ? [{ key: 'any', label: 'Anything' }, ...some] : [] };
}
