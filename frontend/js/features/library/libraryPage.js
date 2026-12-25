import { createBookcase } from './bookcase.js';

// Phones and wider screens draw the bookcase differently.
const PHONE = '(max-width: 768px)';

const books = n => `${n} book${n === 1 ? '' : 's'}`;

// The line shown on the shelf after a Goodreads import.
export function shelfReadyMessage({ booksCreated = 0, booksMatched = 0 } = {}) {
  if (booksCreated && booksMatched) return `Your shelf is ready: ${books(booksCreated)} added, ${booksMatched} updated.`;
  if (booksCreated) return `Your shelf is ready: ${books(booksCreated)} added from Goodreads.`;
  if (booksMatched) return `Your shelf is ready: ${books(booksMatched)} updated from Goodreads.`;
  return 'Nothing new to add. Your shelf is up to date.';
}

export function createLibraryPage({ storage, actions = {} }) {
  let pendingNotice = '';
  const mountBookcase = createBookcase({ storage, actions });

  function renderAt({ root, refresh = false } = {}, status = null) {
    const main = root || globalThis.document?.getElementById('mainContent');
    if (!main) {
      console.error('[LibriQ] Missing #mainContent while rendering library page.');
      return undefined;
    }
    const unmount = mountBookcase(main, { refresh, status, notice: status ? '' : pendingNotice });
    if (!status) pendingNotice = '';
    // Turning a tablet or resizing a window crosses from one drawing to the other.
    const phone = globalThis.matchMedia?.(PHONE);
    const onChange = () => actions.refreshPage?.();
    phone?.addEventListener?.('change', onChange);
    return () => {
      phone?.removeEventListener?.('change', onChange);
      unmount?.();
    };
  }

  const renderLibraryPage = context => renderAt(context);
  // A route for one status: its shelf, opened up.
  renderLibraryPage.forStatus = status => context => renderAt(context, status);
  // The next render of the whole library has `notice` above it, once.
  renderLibraryPage.openShelf = ({ notice = '' } = {}) => { pendingNotice = String(notice || ''); };
  return renderLibraryPage;
}
