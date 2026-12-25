// What you did lately, at the end of Insights: every event the app kept, by day, with filters.
import { renderSelect } from '../insights/insightsView.js';

const FILTER_TYPES = Object.freeze({
  books: ['book_added', 'manual_book_added', 'status_changed', 'progress_updated', 'book_finished', 'rating_updated', 'favorite_added', 'favorite_removed'],
  progress: ['status_changed', 'progress_updated', 'book_finished'],
  notes: ['note_saved', 'note_cleared', 'quote_saved', 'quote_updated', 'quote_deleted'],
  backups: ['backup_exported', 'backup_imported', 'backup_cloud_saved', 'backup_cloud_restored', 'goodreads_imported', 'kindle_imported'],
  metadata: ['metadata_refreshed'],
});

const KINDS = [['all', 'All activity'], ['books', 'Books'], ['progress', 'Progress'], ['notes', 'Notes and quotes'], ['backups', 'Backups and imports'], ['metadata', 'Book info']];
const SHOWN = 8; // before "Show all"

const WHAT = Object.freeze({
  book_added: 'Added to your library', manual_book_added: 'Added by hand', status_changed: 'Moved to another shelf', progress_updated: 'Updated your page',
  book_finished: 'Finished', rating_updated: 'Changed the rating', favorite_added: 'Added to favorites', favorite_removed: 'Removed from favorites',
  note_saved: 'Saved a note', note_cleared: 'Cleared the note', quote_saved: 'Saved a quote', quote_updated: 'Changed a quote', quote_deleted: 'Deleted a quote',
  metadata_refreshed: 'Updated the book’s info', backup_exported: 'Exported a backup', backup_imported: 'Imported a backup',
  backup_cloud_saved: 'Backed up to the cloud', backup_cloud_restored: 'Restored a cloud backup', goodreads_imported: 'Imported from Goodreads', kindle_imported: 'Imported Kindle highlights',
});
const SHELF = { reading: 'Reading now', wishlist: 'Want to read', finished: 'Finished', dnf: 'Did not finish' };

export function filterActivityEvents(events, filter) {
  const list = Array.isArray(events) ? [...events] : [];
  const allowedTypes = FILTER_TYPES[filter];
  const filtered = allowedTypes ? list.filter(event => allowedTypes.includes(String(event.type || ''))) : list;
  return filtered.sort((a, b) => activityTime(b) - activityTime(a));
}

export function groupActivityByDate(events, now = new Date()) {
  const groups = new Map();
  const today = now.toDateString();
  const yesterday = new Date(now.getTime() - 86400000).toDateString();

  for (const event of events || []) {
    const date = new Date(event.timestamp || event.createdAt || now);
    const key = date.toDateString();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(event);
  }

  return Array.from(groups, ([key, items]) => ({
    label: key === today ? 'Today' : key === yesterday ? 'Yesterday' : new Date(key).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    items,
  }));
}

export function createActivityLog({ storage, utils, session = globalThis.sessionStorage }) {
  const { sanitize } = utils;
  let all = false;
  const read = key => session?.getItem?.(`libriq_activity_${key}`);

  function render() {
    const events = storage.getActivityLog?.() || [];
    const kind = Object.hasOwn(FILTER_TYPES, read('filter')) ? read('filter') : 'all';
    const books = new Map(events.filter(event => event.bookId).map(event => [String(event.bookId), event.bookTitle || 'Unknown title']));
    const bookId = books.has(read('book')) ? read('book') : 'all';
    const sort = read('sort') === 'oldest' ? 'oldest' : 'newest';
    const matching = filterActivityEvents(events, kind).filter(event => bookId === 'all' || String(event.bookId) === bookId);
    if (sort === 'oldest') matching.reverse();
    const shown = all ? matching : matching.slice(0, SHOWN);
    const count = value => (value === 'all' ? events.length : events.filter(event => FILTER_TYPES[value].includes(event.type)).length);
    const select = (name, label, options, chosen) => renderSelect(`data-log="${name}" aria-label="${label}"`, options, chosen);
    return `
    <section class="ins-log" id="activityLog" data-part="activity" aria-labelledby="insLog">
      <header class="ins-section-head">
        <h2 class="ins-title" id="insLog" tabindex="-1">Lately</h2>
        ${events.length ? `<div class="ins-filters">
          ${select('filter', 'Kind of activity', KINDS.map(([value, text]) => [value, `${text} (${count(value)})`]), kind)}
          ${select('book', 'Book', [['all', 'All books'], ...books], bookId)}
          ${select('sort', 'Order', [['newest', 'Newest first'], ['oldest', 'Oldest first']], sort)}
        </div>` : ''}
      </header>
      ${events.length ? `<p class="sr-only" role="status">${matching.length} ${matching.length === 1 ? 'event' : 'events'}</p>` : ''}
      ${shown.length ? groupActivityByDate(shown).map(day => `
      <h3 class="ins-day">${sanitize(day.label)}</h3>
      <ul class="ins-events">${day.items.map(event => `<li><span>${sanitize(whatHappened(event))}</span><span>${sanitize(event.bookTitle || '')}</span><time>${sanitize(timeOf(event))}</time></li>`).join('')}</ul>`).join('')
    : `<p class="ins-soft">${events.length ? 'Nothing here with these filters.' : 'Books you add, pages you read and notes you save are listed here.'}</p>`}
      ${matching.length > shown.length ? `<button class="home-link" type="button" data-action="show-all-activity">Show all ${matching.length}</button>` : ''}
    </section>`;
  }

  return {
    render,
    choose(name, value) { session?.setItem?.(`libriq_activity_${name}`, value); },
    showAll() { all = true; },
    reset() { all = false; },
  };
}

function activityTime(event) {
  const value = new Date(event?.timestamp || event?.createdAt || 0).getTime();
  return Number.isFinite(value) ? value : 0;
}

function timeOf(event) {
  const time = activityTime(event);
  return time ? new Date(time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
}

export function whatHappened({ type, payload = {} }) {
  const { status, rating, currentPage, pageCount } = payload || {};
  if (type === 'status_changed' && SHELF[String(status || '').toLowerCase()]) return `Moved to ${SHELF[String(status).toLowerCase()]}`;
  if (type === 'rating_updated' && rating) return `Rated ${rating} out of 5`;
  if (type === 'progress_updated' && currentPage != null) return `Page ${currentPage}${pageCount ? ` of ${pageCount}` : ''}`;
  return WHAT[type] || 'Activity';
}
