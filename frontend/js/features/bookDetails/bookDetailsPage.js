import { confirmAction as presentConfirmation } from '../../components/ui/confirmation.js';
import { motionAllowed } from '../../motion.js';
import { bindBookTurn } from '../../shared/book3dTurn.js';
import { knownCoverColor, readCoverColor } from '../../shared/coverColor.js';
import { fitCoverShape } from '../../shared/coverShape.js';
import { finishLine } from '../../shared/finishEstimate.js';
import { coverStatusBar, paintWalls, uncoverStatusBar, wallColor } from '../../shared/roomPaint.js';
import { watchScroll } from '../../shared/scrolledBar.js';
import { playOpening } from './bookDetailsMotion.js';
import { quoteCount, ratingLabel, renderDescription, renderDetails, renderQuotes, renderTags, safeLink, tagsLabel } from './bookDetailsView.js';

const SOURCE_NAMES = { openlibrary: 'Open Library', google: 'Google Books' };

export function createBookDetailsPage({
  storage,
  utils,
  constants,
  bookApi,
  actions = {},
  documentRoot,
  createId = () => globalThis.crypto.randomUUID(),
  confirmAction: confirm = presentConfirmation,
} = {}) {
  if (!storage || !utils || !constants || !bookApi) throw new TypeError('createBookDetailsPage requires storage, utils, constants, and bookApi.');
  const { STATUS } = constants;
  const doc = documentRoot || globalThis.document;
  const esc = utils.sanitize;
  const log = (type, book, payload = {}) => actions.logActivity?.(type, book, payload, book?.source || 'system');

  // What is on screen: the book's id, and a way to keep a note that was typed but not saved.
  let shown = null;
  let boundModal = null;
  let markScrolled = null;

  const getModal = () => doc.getElementById('bookDetailsModal');
  const isOpen = modal => Boolean(modal) && !modal.hasAttribute('hidden');

  function sourceNames(book) {
    const names = bookApi.getSourceLabels(book);
    if (names.length) return names;
    if (safeLink(book.archiveUrl)) return ['Internet Archive'];
    if (!book.source || book.source === 'api') return [];
    return [SOURCE_NAMES[bookApi.normalizeSource(book.source)]].filter(Boolean);
  }

  const redrawPage = () => {
    actions.updateBadges?.();
    actions.renderCurrentPage?.();
  };

  // The wall takes the opened book's colour. Only this page's wall: the one behind keeps its own.
  function paint(modal, book) {
    if (!modal.style?.setProperty) return;
    const apply = rgb => {
      paintWalls(modal.style, rgb);
      coverStatusBar(doc, wallColor(modal, doc));
    };
    apply(knownCoverColor(book));
    readCoverColor(book, { doc }).then(rgb => { if (rgb && shown?.id === book.id && isOpen(modal)) apply(rgb); });
  }

  // Runs however the page is closed: the back button, Escape, or an action that leaves it.
  function leave() {
    shown?.keepNote();
    shown = null;
    uncoverStatusBar(doc);
  }

  function close() {
    leave();
    utils.hide(getModal());
  }

  function render(bookId) {
    shown?.keepNote(); // first, so the page is drawn with what you just wrote
    const book = storage.getBookById(bookId);
    const modal = getModal();
    const body = doc.getElementById('bookDetailsBody');
    if (!book || !modal || !body) return;

    const opening = !isOpen(modal) || shown?.id !== book.id;

    body.innerHTML = renderDetails(book, { utils, sources: sourceNames(book), finish: finishLine(book, storage.getActivityLog?.()) });
    const find = id => body.querySelector(`#${id}`);
    const on = (id, handler) => find(id)?.addEventListener('click', handler);
    const fresh = () => storage.getBookById(book.id);

    const back = modal.querySelector('.modal-close');
    if (back) {
      const place = actions.placeName?.() || 'Back';
      back.innerHTML = `<span class="home-icon home-icon--chevron" aria-hidden="true"></span><span>${esc(place)}</span>`;
      back.setAttribute?.('aria-label', place === 'Back' ? 'Back' : `Back to ${place}`);
    }

    if (boundModal !== modal) {
      boundModal = modal;
      markScrolled = watchScroll(modal);
      back?.addEventListener('click', close);
      modal.addEventListener('dialog:close', event => { if (event.target === modal) leave(); });
    }

    const turn = find('bookDetailsBook');
    bindBookTurn(turn, book);
    fitCoverShape(turn);
    bindNote();
    bindQuotes();
    bindTags();
    bindBook();
    paint(modal, book);
    utils.show(modal);
    if (opening) {
      modal.scrollTop = 0;
      markScrolled();
      if (motionAllowed(doc.defaultView)) playOpening(modal, book.id, doc);
    }
    if (!book.description) lookUpDescription();

    function lookUpDescription() {
      Promise.resolve(actions.autoEnrichDescription?.(book.id)).then(updated => {
        const box = updated && shown?.id === book.id && find('bookDescription');
        if (box) box.innerHTML = renderDescription(fresh()?.description, esc);
      }).catch(error => console.warn('[Libriq] Description lookup failed:', error));
    }

    // Notes: one page of paper. Save appears once you change it, and leaving keeps what you wrote.
    function bindNote() {
      const input = find('bookNotesTextarea');
      const saveButton = find('saveBookNoteBtn');
      const typed = () => input.value.trimEnd();
      const changed = () => typed() !== (fresh()?.notes ?? '').trimEnd();
      const save = () => {
        const notes = typed();
        const updated = storage.updateBook(book.id, { notes, notesUpdatedAt: new Date().toISOString() });
        log(notes ? 'note_saved' : 'note_cleared', updated, notes ? { length: notes.length } : {});
        find('bookNotesMeta').textContent = notes ? `Saved ${utils.formatDate(updated?.notesUpdatedAt)}` : '';
        saveButton.hidden = true;
        utils.toast(notes ? 'Note saved' : 'Note cleared', 'success');
      };
      input.value = book.notes ?? '';
      input.addEventListener('input', () => { saveButton.hidden = !changed(); });
      saveButton.addEventListener('click', () => {
        save();
        input.focus();
      });
      shown = { id: book.id, keepNote: () => { if (fresh() && changed()) save(); } };
    }

    function bindQuotes() {
      const form = find('bookQuoteForm');
      const list = find('bookQuotesList');
      const add = find('addBookQuoteBtn');
      const saveButton = find('saveBookQuoteBtn');
      const [text, page, note] = ['bookQuoteTextInput', 'bookQuotePageInput', 'bookQuoteNoteInput'].map(find);
      let editing = null;

      const quotes = () => (fresh()?.quotes || []).map(quote => ({
        ...quote,
        id: quote.id || createId(),
        text: String(quote.text || ''),
        page: quote.page ?? null,
        note: String(quote.note || ''),
        createdAt: quote.createdAt || new Date().toISOString(),
        updatedAt: quote.updatedAt || quote.createdAt || new Date().toISOString(),
      }));

      const draw = (saved, newId) => {
        list.innerHTML = renderQuotes(saved, esc, motionAllowed(doc.defaultView) ? newId : null);
        find('bookQuotesCount').textContent = quoteCount(saved.length);
      };

      const keep = (next, type, payload, newId) => {
        const updated = storage.updateBook(book.id, { quotes: next });
        draw(quotes(), newId);
        log(type, updated, payload);
        return updated;
      };

      const openForm = quote => {
        editing = quote?.id || null;
        text.value = quote?.text || '';
        page.value = quote?.page ?? '';
        note.value = quote?.note || '';
        saveButton.textContent = quote ? 'Save changes' : 'Save quote';
        form.hidden = false;
        add.hidden = true;
        text.focus();
      };

      const closeForm = () => {
        editing = null;
        form.hidden = true;
        add.hidden = false;
        add.focus();
      };

      const problem = (words, thought, onPage, old) => {
        if (!words && !(old?.source === 'kindle' && thought)) return ['Type the quote to save it.', text];
        if (!onPage) return null;
        const number = Number(onPage);
        if (!Number.isInteger(number) || number <= 0) return ['Page number must be a positive number.', page];
        if (book.pageCount && number > book.pageCount) return [`Page number cannot exceed ${book.pageCount}.`, page];
        return null;
      };

      const save = () => {
        const saved = quotes();
        const old = saved.find(quote => quote.id === editing);
        const words = String(text.value || '').trim();
        const thought = String(note.value || '').trim();
        const wrong = problem(words, thought, page.value, old);
        if (wrong) {
          utils.toast(wrong[0], 'error');
          wrong[1].focus();
          return;
        }
        const now = new Date().toISOString();
        const fields = { text: words, page: page.value ? Number(page.value) : null, note: thought, updatedAt: now };
        const id = old?.id || createId();
        const next = old
          ? saved.map(quote => (quote.id === id ? { ...quote, ...fields } : quote))
          : [{ id, createdAt: now, ...fields }, ...saved];
        const payload = { ...(fields.page ? { page: fields.page } : {}), quoteCount: next.length };
        if (!keep(next, old ? 'quote_updated' : 'quote_saved', payload, old ? null : id)) return;
        closeForm();
        utils.toast(old ? 'Quote updated' : 'Quote saved', 'success');
      };

      add.addEventListener('click', () => openForm(null));
      on('cancelBookQuoteBtn', closeForm);
      saveButton.addEventListener('click', save);
      list.addEventListener('click', async event => {
        const button = event.target.closest('button[data-quote-action]');
        const quote = button && quotes().find(item => item.id === button.dataset.quoteId);
        if (!quote) return;
        if (button.dataset.quoteAction === 'edit') {
          openForm(quote);
          return;
        }
        if (!await confirm('Delete this private quote?', { title: 'Delete private quote?', confirmLabel: 'Delete quote', trigger: button })) return;
        const next = quotes().filter(item => item.id !== quote.id);
        if (editing === quote.id) closeForm();
        if (keep(next, 'quote_deleted', { quoteCount: next.length })) utils.toast('Quote deleted', 'info');
        if (form.hidden) add.focus();
      });
      draw(quotes());
    }

    function bindTags() {
      const form = find('bookTagsForm');
      const toggle = find('editBookTagsBtn');
      const input = find('bookShelvesInput');
      const setOpen = open => {
        form.hidden = !open;
        toggle.setAttribute?.('aria-expanded', String(open));
        toggle.textContent = open ? 'Cancel' : tagsLabel(fresh()?.tags);
      };
      toggle.addEventListener('click', () => {
        const open = form.hidden;
        setOpen(open);
        if (!open) return;
        input.value = (fresh()?.tags || []).join(', ');
        input.focus();
      });
      on('saveBookShelvesBtn', () => {
        const updated = storage.updateBook(book.id, { tags: actions.parseShelfInput?.(input.value) || [] });
        find('bookTagsList').innerHTML = renderTags(updated?.tags, esc);
        setOpen(false);
        toggle.focus();
        utils.toast('Tags saved', 'success');
      });
    }

    // The book itself: how far you are, your stars, the heart, and the quiet links at the end.
    function bindBook() {
      // It moves to another shelf, so the page is drawn again with that shelf's words.
      const moveTo = (status, focus) => {
        actions.setStatus?.(book.id, status);
        redrawPage();
        render(book.id);
        body.querySelector(focus)?.focus({ preventScroll: true });
      };

      on('bookDetailsPrimaryBtn', () => {
        if (book.status !== STATUS.READING) {
          moveTo(STATUS.READING, '#bookDetailsPrimaryBtn');
          return;
        }
        close();
        actions.showProgressModal?.(book.id);
      });
      on('bookDetailsFinishBtn', () => moveTo(STATUS.FINISHED, '#bookDetailsRating button'));
      on('bookDetailsSetAsideBtn', () => moveTo(STATUS.DNF, '#bookDetailsPrimaryBtn'));

      // The form opens over this page. However it closes, this page has its colours back.
      on('editBookBtn', () => actions.editBook?.(book.id, {
        onSaved: () => {
          redrawPage();
          render(book.id);
          body.querySelector('#editBookBtn')?.focus({ preventScroll: true });
        },
        onClosed: () => { if (shown?.id === book.id && isOpen(modal)) paint(modal, fresh() || book); },
      }));

      const stars = find('bookDetailsRating');
      stars?.addEventListener('click', event => {
        const value = Number(event.target.closest?.('[data-action="set-book-rating"]')?.dataset.rating);
        if (!Number.isInteger(value) || value < 1 || value > 5) return;
        actions.setRating?.(book.id, value);
        const rating = fresh()?.rating || 0;
        stars.querySelectorAll?.('[data-rating]').forEach(star => {
          const at = Number(star.dataset.rating);
          star.classList.toggle('filled', at <= rating);
          star.setAttribute('aria-pressed', String(at === rating));
        });
        const words = stars.querySelector?.('.book-details-rating-text');
        if (words) words.textContent = ratingLabel(rating);
        redrawPage();
      });

      const heart = find('bookDetailsFavorite');
      heart.addEventListener('click', () => {
        const favorite = Boolean(actions.toggleFavorite?.(book.id)?.isFavorite);
        const label = favorite ? 'Remove from favorites' : 'Add to favorites';
        heart.title = label;
        heart.setAttribute?.('aria-label', label);
        heart.setAttribute?.('aria-pressed', String(favorite));
        redrawPage();
      });

      find('bookDescription')?.addEventListener('click', event => {
        const button = event.target.closest?.('[data-details-action="unfold"]');
        if (!button) return;
        const folded = button.previousElementSibling.classList.toggle('is-folded');
        button.setAttribute('aria-expanded', String(!folded));
        button.textContent = folded ? 'Read more' : 'Read less';
      });

      const refresh = find('refreshBookBtn');
      refresh.addEventListener('click', async () => {
        refresh.disabled = true;
        try {
          const { status } = await actions.refreshMetadata?.(book.id) || {};
          if (status === 'updated') {
            utils.toast('Details updated', 'success');
            redrawPage();
            if (shown?.id === book.id) render(book.id);
          } else if (status === 'no-new') utils.toast('No new details found', 'info');
          else utils.toast('Couldn’t look up the details', 'error');
        } catch {
          utils.toast('Couldn’t look up the details', 'error');
        } finally {
          refresh.disabled = false;
        }
      });

      const remove = find('removeBookBtn');
      remove.addEventListener('click', async () => {
        if (!await confirm(`Remove "${book.title}" from your library?`, { title: 'Remove book?', confirmLabel: 'Remove book', trigger: remove })) return;
        close();
        const snapshot = fresh();
        if (!storage.removeBook(book.id)) return;
        utils.toast(`"${book.title}" removed`, 'info', {
          action: {
            label: 'Undo',
            onClick: () => {
              if (!snapshot || !storage.restoreBook(snapshot)) return;
              utils.toast(`"${book.title}" restored`, 'success');
              redrawPage();
            },
          },
        });
        redrawPage();
      });
    }
  }

  return { render, close };
}
