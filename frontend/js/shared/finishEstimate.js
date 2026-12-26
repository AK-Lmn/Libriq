// When you will finish a book, from the pages you have been reading. Every page update is in the
// activity log with its time. It says nothing until there is enough to go on.
const DAY = 86400000;
const WINDOW = 21; // days of reading that count
const QUIET = 10; // days without an update before it stops guessing
const MIN_DAYS = 3; // different days with an update
const TOO_FAR = 300; // days ahead; past this the date means little

const whole = value => Math.max(0, Math.floor(Number(value) || 0));
const timeOf = event => new Date(event.timestamp || event.createdAt || 0).getTime() || 0;

// The page updates that lead to the page you are on: this time through the book, and without
// a page that was typed wrong and put right later.
function pagesRead(book, events, now) {
  const mine = events.filter(event => event?.bookId === book.id && timeOf(event) <= now).sort((a, b) => timeOf(b) - timeOf(a));
  const kept = [];
  let page = whole(book.currentPage);
  for (const event of mine) {
    if (event.type === 'book_finished' || timeOf(event) < now - WINDOW * DAY) break;
    if (event.type !== 'progress_updated' || event.payload?.currentPage == null) continue;
    const at = whole(event.payload.currentPage);
    if (at > page) continue;
    page = at;
    kept.push({ page, time: timeOf(event) });
  }
  return kept; // newest first
}

export function finishEstimate(book, events, now = new Date()) {
  const left = whole(book?.pageCount) - whole(book?.currentPage);
  if (book?.status !== 'reading' || left <= 0 || !Array.isArray(events)) return null;
  const read = pagesRead(book, events, now.getTime());
  if (new Set(read.map(({ time }) => new Date(time).toDateString())).size < MIN_DAYS) return null;
  const last = read[0];
  const first = read[read.length - 1];
  if (now - last.time > QUIET * DAY) return null;
  // Up to now, not to the last update, so days without reading count too.
  const perDay = (last.page - first.page) / ((now - first.time) / DAY);
  const days = left / perDay;
  if (!(perDay > 0) || days > TOO_FAR) return null;
  return { perDay, date: new Date(now.getTime() + days * DAY) };
}

export function finishLine(book, events, now = new Date()) {
  const estimate = finishEstimate(book, events, now);
  if (!estimate) return '';
  const day = estimate.date.toDateString();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString();
  const when = day === now.toDateString() ? 'today' : day === tomorrow ? 'tomorrow' : `around ${estimate.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  return `At your pace, you’ll finish ${when}.`;
}
