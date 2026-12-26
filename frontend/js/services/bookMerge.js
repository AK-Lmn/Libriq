// Combines two copies of one book that were both changed since they last agreed. For every book
// this device keeps a small "agreed copy": what the cloud and this device last had in common.
// Comparing each side with it shows who changed what, so an old copy with one edit no longer
// undoes everything done elsewhere, and "deleted there" can be told from "never had it".
// Pure: both copies come in the shape sync.js writes to the cloud.
import { compareTimes } from './compareTimes.js';

// Marks a copy written by an app that combined it with the cloud first. Copies without it come
// from older versions, which could send a stale book: they may not delete the reader's words.
export const MERGED_WRITER = '+merged';

const VERSION = 1; // raise when UNITS changes, so records made the old way are not compared
// Fields that only make sense together change together. Order matters: see agreedCopy.
const UNITS = [
  ['title'], ['author'], ['cover', 'coverUrl', 'imageLinks', 'coverId'], ['isbn', 'isbns'],
  ['status', 'currentPage', 'dateFinished'], ['dateStarted'], ['pages', 'pageCount'], ['description'], ['genres'],
  ['subjects', 'subjectPeople', 'subjectPlaces', 'subjectTimes'], ['language'], ['publisher'], ['publishYear'],
  ['firstPublishYear', 'editionCount'], ['rating'], ['review'], ['isFavorite'], ['notes', 'notesUpdatedAt'],
  ['source', 'sources', 'sourceBadges', 'sourceIds', 'identifiers', 'googleBooksId', 'openLibraryId', 'openLibraryWorkKey', 'openLibraryEditionKey',
    'openLibraryAuthorKeys', 'gutendexId', 'gutenbergId', 'internetArchiveId', 'internetArchiveIds', 'archiveUrl', 'readableSourceLinks', 'downloadLinks'],
];
const LISTS = ['tags', 'shelves'];

const isEmpty = value => !value || (typeof value === 'object' && !Object.keys(value).length);

// The cloud returns object keys in its own order, so they are sorted before comparing.
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join()}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${key}:${stable(value[key])}`).join()}}`;
  return JSON.stringify(value) ?? '';
}

// FNV-1a and a second multiplier: 64 bits, short enough to keep for every book.
function hash(text) {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

const unitHash = (book, fields) => {
  const values = fields.filter(field => field !== 'notesUpdatedAt').map(field => (isEmpty(book[field]) ? '' : stable(book[field])));
  return values.some(Boolean) ? hash(values.join('|')) : '';
};
const quoteHash = quote => hash(stable([quote.text || '', quote.page || null, quote.note || '']));

/** Old quotes can lack an id. Give them one made from their words, the same on every device. */
export function withQuoteIds(quotes) {
  return (Array.isArray(quotes) ? quotes : []).filter(Boolean)
    .map(quote => (quote.id ? quote : { ...quote, id: `q-${hash(`${quote.text || ''}|${quote.createdAt || ''}`)}` }));
}

/** What to remember about a copy both sides have. Hashes, not text, so it stays small. */
export function agreedCopy(book) {
  return {
    v: VERSION,
    u: UNITS.map(fields => unitHash(book, fields)).join('.'),
    q: Object.fromEntries((book.quotes || []).map(quote => [quote.id, quoteHash(quote)])),
    ...Object.fromEntries(LISTS.map(list => [list, [...(book[list] || [])].sort()])),
  };
}

export const sameCopy = (a, b) => stable(a) === stable(b);

function mergeList(mine, theirs, base) {
  const kept = theirs.filter(item => mine.includes(item) || !base.includes(item));
  return [...kept, ...mine.filter(item => !theirs.includes(item) && !base.includes(item))];
}

function mergeQuotes(mine, theirs, base, { mineNewer, trusted }) {
  const ours = new Map(mine.map(quote => [quote.id, quote]));
  const kept = theirs.map(their => {
    const our = ours.get(their.id);
    const known = base[their.id];
    if (!our) return known === quoteHash(their) ? null : their; // deleted here, unless reworded there
    if (quoteHash(their) === known) return our;
    if (quoteHash(our) === known) return their;
    return (compareTimes(our.updatedAt, their.updatedAt) || (mineNewer ? 1 : -1)) > 0 ? our : their;
  }).filter(Boolean);
  const seen = new Set(theirs.map(quote => quote.id));
  const onlyOurs = mine.filter(quote => !seen.has(quote.id) && !(trusted && base[quote.id] === quoteHash(quote)));
  return [...onlyOurs, ...kept];
}

/**
 * @returns {null | { book: object, changed: boolean, upload: boolean }}
 *   null: no agreed copy to compare with.
 *   changed: the result differs from this device's copy; upload: it differs from the cloud's.
 */
export function mergeThree(mine, theirs, base) {
  if (base?.v !== VERSION) return null;
  const agreed = base.u.split('.');
  const mineNewer = compareTimes(mine.updatedAt, theirs.updatedAt) >= 0;
  const trusted = String(theirs.appVersion || '').endsWith(MERGED_WRITER);
  const book = { ...theirs };

  UNITS.forEach((fields, i) => {
    const our = unitHash(mine, fields);
    const their = unitHash(theirs, fields);
    if (our === their) return;
    const [name] = fields;
    let keepOurs = their === agreed[i] || (our !== agreed[i] && mineNewer);
    if (name === 'notes') {
      const order = compareTimes(theirs.notesUpdatedAt, mine.notesUpdatedAt);
      if (our !== agreed[i] && their !== agreed[i] && order) keepOurs = order < 0;
      if (!their && !trusted && order <= 0) keepOurs = true;
    }
    if (name === 'review' && !their && !trusted) keepOurs = true;
    if (keepOurs) fields.forEach(field => { book[field] = mine[field]; });
  });
  LISTS.forEach(list => { book[list] = mergeList(mine[list] || [], theirs[list] || [], base[list] || []); });
  book.quotes = mergeQuotes(mine.quotes || [], theirs.quotes || [], base.q || {}, { mineNewer, trusted });
  book.createdAt = theirs.createdAt || mine.createdAt;
  book.dateAdded = theirs.dateAdded || mine.dateAdded;

  const result = agreedCopy(book);
  const changed = !sameCopy(result, agreedCopy(mine));
  const upload = !sameCopy(result, agreedCopy(theirs));
  // Dated after the cloud's copy, or other devices would take it for one they already have.
  if (upload) book.updatedAt = mineNewer && mine.updatedAt !== theirs.updatedAt ? mine.updatedAt : new Date(new Date(theirs.updatedAt || 0).getTime() + 1).toISOString();
  return { book, changed, upload };
}
