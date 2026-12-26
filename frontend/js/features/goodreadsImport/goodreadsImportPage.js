import { escapeHtml } from '../../shared/escapeHtml.js';
import { AccessibleDialog } from '../../components/ui/dialog.js';
import { MAX_IMPORT_FILE_BYTES } from '../../services/importExportService.js';

const SHELF_NAMES = { reading: 'Reading', wishlist: 'Want to read', finished: 'Finished', abandoned: 'Did not finish' };

export function createGoodreadsImportPage({
  parseCsv,
  buildImportPlan,
  executeImport,
  actions = {},
  documentRoot,
} = {}) {
  if (typeof parseCsv !== 'function') throw new TypeError('createGoodreadsImportPage requires parseCsv.');
  if (typeof buildImportPlan !== 'function') throw new TypeError('createGoodreadsImportPage requires buildImportPlan.');

  let boundRoot = null;
  let previewResult = null;
  let selectedFile = null;
  let dialog = null;
  let revision = 0;
  let importing = false;
  const getDocument = () => documentRoot || globalThis.document;

  function ensureModal() {
    const pageDocument = getDocument();
    if (!pageDocument) return null;
    let modal = pageDocument.getElementById?.('goodreadsImportModal');
    if (!modal) {
      modal = pageDocument.createElement?.('div');
      if (!modal) return null;
      modal.id = 'goodreadsImportModal';
      modal.className = 'modal-overlay';
      modal.hidden = true;
      modal.setAttribute?.('role', 'dialog');
      modal.setAttribute?.('aria-modal', 'true');
      modal.setAttribute?.('aria-labelledby', 'goodreadsImportTitle');
      modal.setAttribute?.('aria-describedby', 'goodreadsImportDescription');
      pageDocument.body?.appendChild?.(modal);
    }
    return modal;
  }

  function renderShell(modal) {
    modal.innerHTML = `
      <div class="modal modal--centered goodreads-import-panel" tabindex="-1">
        <div class="modal-header">
          <h2 class="modal-title" id="goodreadsImportTitle">Import from Goodreads</h2>
          <button class="modal-close" type="button" aria-label="Close Goodreads import" data-action="cancel-goodreads-import"><span class="home-icon home-icon--close" aria-hidden="true"></span></button>
        </div>
        <div class="modal-body">
          <p class="import-lead" id="goodreadsImportDescription">Bring over your books, ratings and dates. You see everything before it is added.</p>
          <div class="import-file">
            <label for="goodreadsCsvInput">goodreads_library_export.csv</label>
            <p class="import-hint" id="goodreadsFileHint">In Goodreads, go to My Books, then Import and export, then Export Library. Choose the file it gives you.</p>
            <input id="goodreadsCsvInput" type="file" accept=".csv,text/csv,text/comma-separated-values" aria-describedby="goodreadsFileHint" data-action="select-goodreads-file" />
          </div>
          <div id="goodreadsImportPreview" aria-live="polite" aria-atomic="true"></div>
          <p class="import-privacy">The file is read on this device. Nothing is sent to Goodreads.</p>
        </div>
        <div class="modal-footer goodreads-import-footer">
          <button class="btn btn-secondary" type="button" data-action="cancel-goodreads-import">Cancel</button>
          <button class="btn btn-primary" id="continueGoodreadsImport" type="button" data-action="continue-goodreads-import" disabled>Import</button>
        </div>
      </div>`;
  }

  function open() {
    const modal = ensureModal();
    if (!modal) return false;
    dialog?.destroy();
    revision += 1;
    importing = false;
    previewResult = null;
    selectedFile = null;
    renderShell(modal);
    bindActions(modal);
    renderInitial();
    setState('initial');
    setContinueEnabled(false);
    if (typeof Element !== 'undefined' && modal instanceof Element) {
      dialog = new AccessibleDialog(modal, {
        panel: modal.firstElementChild,
        closeOnEscape: false,
        closeOnBackdrop: false,
        initialFocus: '.goodreads-import-footer [data-action="cancel-goodreads-import"]',
      });
      dialog.open();
    } else {
      modal.hidden = false;
      modal.querySelector?.('[data-action="cancel-goodreads-import"]')?.focus?.();
    }
    return true;
  }

  function close({ notify = false } = {}) {
    revision += 1;
    importing = false;
    dialog?.close();
    const modal = getDocument()?.getElementById?.('goodreadsImportModal');
    if (modal) modal.hidden = true;
    previewResult = null;
    selectedFile = null;
    if (notify) actions.cancel?.();
  }

  function bindActions(root) {
    if (boundRoot === root) return;
    boundRoot = root;
    root.addEventListener('change', handleFileChange);
    root.addEventListener('click', handleClick);
    root.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !importing) {
        event.preventDefault?.();
        close({ notify: true });
      }
    });
  }

  async function handleFileChange(event) {
    if (!event.target.matches?.('[data-action="select-goodreads-file"]')) return;
    if (importing) return;
    const request = ++revision;
    const file = event.target.files?.[0];
    previewResult = null;
    selectedFile = file || null;
    setContinueEnabled(false);
    if (!file) {
      renderInitial();
      setState('initial');
      return;
    }
    if (typeof file.size === 'number' && file.size > MAX_IMPORT_FILE_BYTES) {
      renderError(`File is too large (max ${Math.round(MAX_IMPORT_FILE_BYTES / 1024 / 1024)} MB).`);
      return;
    }
    if (typeof file.text !== 'function') {
      renderError('We couldn’t open that file. Try choosing it again.');
      return;
    }
    setState('reading');
    renderMessage('Reading your Goodreads export…', 'Looking for your books, ratings, shelves and dates. Nothing has been added yet.', 'processing');
    try {
      const text = await file.text();
      if (request !== revision) return;
      if (!String(text).trim()) {
        renderEmpty();
        return;
      }
      const parsed = parseCsv(text);
      if (!parsed?.ok || !Array.isArray(parsed?.books) || parsed.books.length === 0) {
        renderError(parsed?.error || 'We couldn’t find any books in that file. Is it the one Goodreads gave you?');
        return;
      }
      const existingBooks = actions.getExistingBooks?.() || [];
      const importPlan = buildImportPlan({ parsedBooks: parsed.books, existingBooks });
      previewResult = { parsed, importPlan, file };
      renderPreview(previewResult);
      setContinueEnabled(true);
      actions.previewReady?.(previewResult);
    } catch (error) {
      if (request !== revision) return;
      previewResult = null;
      setContinueEnabled(false);
      renderError(error?.message || 'We couldn’t read that file. Is it the one Goodreads gave you?');
      actions.previewError?.(error, file);
    }
  }

  async function handleClick(event) {
    if (event.target === boundRoot && !importing) {
      close({ notify: true });
      return;
    }
    const trigger = event.target.closest?.('[data-action]');
    if (!trigger) return;
    const action = trigger.dataset.action;
    if (action === 'cancel-goodreads-import') {
      event.preventDefault?.();
      if (!importing) close({ notify: true });
    } else if (action === 'continue-goodreads-import' && previewResult && !importing) {
      event.preventDefault?.();
      const request = revision;
      const detail = previewResult;
      importing = true;
      setContinueEnabled(false);
      setState('importing');
      renderMessage('Importing your Goodreads library…', 'Adding books, ratings and dates to your library. Please keep this window open.', 'processing');
      getDocument()?.getElementById?.('goodreadsImportModal')?.querySelector?.('.goodreads-import-panel')?.focus?.();
      try {
        let result;
        if (typeof actions.continueImport === 'function') {
          result = await actions.continueImport(detail);
        } else if (typeof executeImport === 'function') {
          result = executeImport({ importPlan: detail.importPlan, storage: actions.getStorage?.() });
        }
        if (request !== revision) return;
        importing = false;
        if (result !== false) {
          renderMessage('Import complete', 'Your Goodreads books are on your shelves.', 'complete');
          close();
        } else {
          renderExecutionError();
        }
      } catch (error) {
        if (request !== revision) return;
        importing = false;
        renderExecutionError();
        actions.executionError?.(error, detail);
      }
    }
  }

  function renderPreview({ importPlan, file }) {
    const preview = getDocument()?.getElementById?.('goodreadsImportPreview');
    if (!preview) return;
    const totals = importPlan.totals;
    const stats = [
      ['goodreadsBooksToCreate', 'New books to add', totals.toCreate],
      ['goodreadsBooksMatched', 'Existing books to update', totals.matched],
      ['goodreadsBooksFinished', 'Finished (Read)', totals.finished],
      ['goodreadsBooksReading', 'Currently reading', totals.reading],
      ['goodreadsBooksWishlist', 'Want to read', totals.wishlist],
      ['goodreadsBooksRated', 'With ratings', totals.rated],
    ];

    const sampleBooks = [
      ...importPlan.booksToCreate.map(b => ({ title: b.candidate.title, author: b.candidate.author, status: b.candidate.status, isNew: true })),
      ...importPlan.matchedBooks.map(b => ({ title: b.parsedBook.title, author: b.parsedBook.author, status: b.mappedStatus, isNew: false })),
    ].slice(0, 5);

    setState('preview');
    preview.innerHTML = `
      <div class="import-preview" id="goodreadsImportSummary">
        <h3>${escapeHtml(totals.total)} books found</h3>
        <p class="import-filename">${escapeHtml(file?.name || 'goodreads_library_export.csv')}</p>
        <dl class="import-counts">
          ${stats.map(([id, label, value]) => `
            <div class="import-count">
              <dt>${label}</dt>
              <dd id="${id}">${Number(value) || 0}</dd>
            </div>
          `).join('')}
        </dl>
        ${sampleBooks.length > 0 ? `
          <h4>Some of them</h4>
          <ul class="import-samples">${sampleBooks.map(b => `<li><span>${escapeHtml(b.title)} by ${escapeHtml(b.author)}</span><span>${SHELF_NAMES[b.status] || ''}</span></li>`).join('')}</ul>
        ` : ''}
        <p class="import-explanation">Nothing has changed yet. Books you already have get their rating and notes, not a second copy.</p>
      </div>`;
  }

  function renderInitial() {
    const preview = getDocument()?.getElementById?.('goodreadsImportPreview');
    if (preview) preview.innerHTML = '';
  }

  function renderExecutionError() {
    renderPreview(previewResult);
    const preview = getDocument()?.getElementById?.('goodreadsImportPreview');
    if (preview) {
      preview.innerHTML = `
        <div class="import-message import-message--error" id="goodreadsImportError" role="alert">
          <div><h3>The import stopped partway</h3><p>Some books may already be in your library. You can import the file again: books you already have are skipped.</p></div>
        </div>${preview.innerHTML}`;
    }
    setState('error');
    setContinueEnabled(true);
    getDocument()?.getElementById?.('goodreadsImportModal')?.querySelector?.('.goodreads-import-footer [data-action="cancel-goodreads-import"]')?.focus?.();
  }

  function setState(state) {
    const modal = getDocument()?.getElementById?.('goodreadsImportModal');
    modal?.setAttribute?.('data-state', state);
    const input = getDocument()?.getElementById?.('goodreadsCsvInput');
    if (input) input.disabled = importing;
    modal?.querySelectorAll?.('[data-action="cancel-goodreads-import"]').forEach(button => { button.disabled = importing; });
    const button = getDocument()?.getElementById?.('continueGoodreadsImport');
    if (button) button.textContent = importing ? 'Importing…' : 'Import';
  }

  function renderEmpty() {
    setState('empty');
    renderMessage('No books found', 'That file is empty. Choose the goodreads_library_export.csv file Goodreads gave you.', 'empty');
  }

  function renderError(description = 'Choose the goodreads_library_export.csv file Goodreads gave you.') {
    setState('error');
    renderMessage('We couldn’t read that file', description, 'error');
  }

  function renderMessage(title, body, state) {
    const preview = getDocument()?.getElementById?.('goodreadsImportPreview');
    if (!preview) return;
    preview.innerHTML = `
      <div class="import-message import-message--${state}" id="${state === 'error' || state === 'empty' ? 'goodreadsImportError' : 'goodreadsImportStatus'}" ${state === 'error' ? 'role="alert"' : ''}>
        <div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(body)}</p></div>
      </div>`;
  }

  function setContinueEnabled(enabled) {
    const button = getDocument()?.getElementById?.('continueGoodreadsImport');
    if (button) button.disabled = !enabled;
  }

  return { open, close, getPreview: () => previewResult, getSelectedFile: () => selectedFile };
}

