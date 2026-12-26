// How you read, worked out from your own books: each thing it says comes with the numbers behind
// it, and is only said when there are enough books to mean something. Nothing leaves the device.
import { clearGenres } from '../../shared/nextBook.js';
import { finishedDate, finishedYear } from '../../shared/finishedDate.js';

const ENOUGH = 3; // books on each side of a comparison
const APART = 0.5; // stars between them
const LONG = 350; // pages
const DAY = 86400000;

const ratingOf = book => (typeof book.rating === 'number' && book.rating > 0 ? book.rating : 0);
const pagesOf = book => Math.max(0, Number(book.pageCount) || 0);
const average = list => list.reduce((sum, value) => sum + value, 0) / list.length;
const middle = list => {
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};
const days = value => { const n = Math.max(1, Math.round(value)); return `${n} ${n === 1 ? 'day' : 'days'}`; };
const starsRow = (name, books) => { const value = average(books.map(ratingOf)); return { name, value, shown: value.toFixed(1), books: books.length }; };

function groupBy(books, namesOf) {
  const groups = new Map();
  for (const book of books) {
    for (const [key, name] of namesOf(book)) {
      if (!groups.has(key)) groups.set(key, { name, books: [] });
      groups.get(key).books.push(book);
    }
  }
  return [...groups.values()].filter(group => group.books.length >= ENOUGH);
}

function bestGenre(rated) {
  const found = groupBy(rated, clearGenres).map(({ name, books }) => {
    const inside = new Set(books);
    const rest = rated.filter(book => !inside.has(book));
    return rest.length < ENOUGH ? null : [starsRow(name, books), starsRow('Your other books', rest)];
  }).filter(rows => rows && rows[0].value - rows[1].value >= APART)
    .sort(([a, restA], [b, restB]) => (b.value - restB.value) - (a.value - restA.value) || b.books - a.books);
  return found.length ? { key: 'genre', says: `${found[0][0].name} gets your best ratings.`, rows: found[0], most: 5 } : null;
}

const byLength = books => [['Under 350 pages', books.filter(book => pagesOf(book) && pagesOf(book) < LONG)], ['350 pages or more', books.filter(book => pagesOf(book) >= LONG)]];

function bestLength(rated) {
  const sides = byLength(rated);
  if (sides.some(([, books]) => books.length < ENOUGH)) return null;
  const rows = sides.map(([name, books]) => starsRow(name, books));
  if (Math.abs(rows[0].value - rows[1].value) < APART) return null;
  return { key: 'length', says: `You like ${rows[0].value > rows[1].value ? 'shorter' : 'longer'} books more.`, rows, most: 5 };
}

// A book added after it was read starts and ends on the same day, which says nothing about reading.
const daysOf = book => {
  const taken = (new Date(book.dateFinished || NaN) - new Date(book.dateStarted || NaN)) / DAY;
  return taken >= 1 ? taken : 0;
};

function readingTime(done) {
  const timed = done.filter(daysOf);
  if (timed.length < 4) return null;
  const sides = byLength(timed);
  const rows = sides.some(([, books]) => books.length < 2) ? [] : sides.map(([name, books]) => {
    const value = middle(books.map(daysOf));
    return { name, value, shown: days(value), books: books.length };
  });
  return { key: 'time', says: `A book takes you about ${days(middle(timed.map(daysOf)))}.`, note: `From ${timed.length} books with a start and a finish date.`, rows, most: Math.max(1, ...rows.map(row => row.value)) };
}

function favouriteAuthor(done) {
  const [top] = groupBy(done, book => {
    const name = String(book.author || '').trim();
    return name && !/^unknown( author)?$/i.test(name) ? [[name.toLowerCase(), name]] : [];
  }).sort((a, b) => b.books.length - a.books.length);
  if (!top) return null;
  const titles = top.books.map(book => String(book.title || 'Untitled'));
  const last = titles.length > 3 ? `${titles.length - 3} more` : titles[2];
  return { key: 'author', says: `You keep coming back to ${top.name}.`, note: `${titles.length} books finished: ${titles.slice(0, titles.length > 3 ? 3 : 2).join(', ')} and ${last}.`, rows: [] };
}

function whereSetAside(books) {
  const pages = books.filter(book => book.status === 'dnf').map(book => Number(book.currentPage) || 0).filter(page => page > 0);
  if (pages.length < ENOUGH) return null;
  return { key: 'aside', says: `You set books aside around page ${Math.round(middle(pages))}.`, note: `From ${pages.length} books you stopped reading.`, rows: [] };
}

export function howYouRead(books) {
  const all = (Array.isArray(books) ? books : []).filter(Boolean);
  const done = all.filter(book => book.status === 'finished');
  const rated = done.filter(ratingOf);
  return [bestGenre(rated), bestLength(rated), readingTime(done), favouriteAuthor(done), whereSetAside(all)].filter(Boolean);
}

// This year is only fair next to the same part of last year, and only with real finish dates.
export function besideLastYear(books, year, now = new Date()) {
  const partial = year === now.getFullYear();
  const of = wanted => (books || []).filter(book => finishedYear(book) === wanted);
  const [mine, before] = [of(year), of(year - 1)];
  if (!mine.length || !before.length || [...mine, ...before].some(book => !(book.dateFinished || book.completedAt || book.finishedAt))) return '';
  const dayOf = date => date.getMonth() * 100 + date.getDate();
  const then = partial ? before.filter(book => dayOf(new Date(finishedDate(book))) <= dayOf(now)) : before;
  const more = mine.length - then.length;
  const when = partial ? 'by this day last year' : `in ${year - 1}`;
  return more ? `${Math.abs(more)} ${more > 0 ? 'more' : 'fewer'} than ${when}.` : `The same as ${when}.`;
}
