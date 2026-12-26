import { escapeHtml } from '../../shared/escapeHtml.js';
import { AccessibleDialog } from '../../components/ui/dialog.js';
import { MAX_IMPORT_FILE_BYTES } from '../../services/importExportService.js';

export function createKindleImportPage({
  parseClippings,
  buildImportPlan,
  applyKindleImportPlan,
  actions = {},
  documentRoot,
} = {}) {
  if (typeof parseClippings !== 'function') throw new TypeError('createKindleImportPage requires parseClippings.');
  if (typeof buildImportPlan !== 'function') throw new TypeError('createKindleImportPage requires buildImportPlan.');
  if (typeof applyKindleImportPlan !== 'function') throw new TypeError('createKindleImportPage requires applyKindleImportPlan.');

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
    let modal = pageDocument.getElementById?.('kindleImportModal');
    if (!modal) {
      modal = pageDocument.createElement?.('div');
      if (!modal) return null;
      modal.id = 'kindleImportModal';
      modal.className = 'modal-overlay';
      modal.hidden = true;
      modal.setAttribute?.('role', 'dialog');
      modal.setAttribute?.('aria-modal', 'true');
      modal.setAttribute?.('aria-labelledby', 'kindleImportTitle');
      modal.setAttribute?.('aria-describedby', 'kindleImportDescription');
      pageDocument.body?.appendChild?.(modal);
    }
    return modal;
  }

  function renderShell(modal) {
    modal.innerHTML = `
      <div class="modal modal--centered kindle-import-panel" tabindex="-1">
        <div class="modal-header">
          <h2 class="modal-title" id="kindleImportTitle">Import from Kindle</h2>
          <button class="modal-close" type="button" aria-label="Close Kindle import" data-action="cancel-kindle-import"><span class="home-icon home-icon--close" aria-hidden="true"></span></button>
        </div>
        <div class="modal-body">
          <p class="import-lead" id="kindleImportDescription">Bring over your highlights and notes. You see everything before it is added.</p>
          <div class="import-file">
            <label for="kindleClippingsInput">My Clippings.txt</label>
            <p class="import-hint" id="kindleFileHint">Connect your Kindle by USB, then choose the text file in its documents folder.</p>
            <input id="kindleClippingsInput" type="file" accept=".txt,text/plain" aria-describedby="kindleFileHint" data-action="select-kindle-file" />
          </div>
          <div id="kindleImportPreview" aria-live="polite" aria-atomic="true"></div>
          <p class="import-privacy">The file is read on this device. No Amazon account is needed.</p>
        </div>
        <div class="modal-footer kindle-import-footer">
          <button class="btn btn-secondary" type="button" data-action="cancel-kindle-import">Cancel</button>
          <button class="btn btn-primary" id="continueKindleImport" type="button" data-action="continue-kindle-import" disabled>Import</button>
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
        initialFocus: '.kindle-import-footer [data-action="cancel-kindle-import"]',
      });
      dialog.open();
    } else {
      modal.hidden = false;
      modal.querySelector?.('[data-action="cancel-kindle-import"]')?.focus?.();
    }
    return true;
  }

  function close({ notify = false } = {}) {
    revision += 1;
    importing = false;
    dialog?.close();
    const modal = getDocument()?.getElementById?.('kindleImportModal');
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
    if (!event.target.matches?.('[data-action="select-kindle-file"]')) return;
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
      renderError();
      return;
    }
    setState('reading');
    renderMessage('Reading your clippings…', 'Looking for your highlights and notes. Nothing has been added yet.', 'processing');
    try {
      const text = await file.text();
      if (request !== revision) return;
      if (!String(text).trim()) {
        renderEmpty();
        return;
      }
      const parsed = parseClippings(text);
      if (!Array.isArray(parsed?.books) || parsed.books.length === 0) {
        renderError();
        return;
      }
      const existingBooks = actions.getExistingBooks?.() || [];
      const importPlan = buildImportPlan({ parsedBooks: parsed.books, existingBooks });
      const existingQuotesByBookId = actions.getExistingQuotesByBookId?.(existingBooks) || buildQuoteIndex(existingBooks);
      const quoteImportPlan = applyKindleImportPlan({ importPlan, existingQuotesByBookId });
      previewResult = { parsed, importPlan, quoteImportPlan, file };
      renderPreview(previewResult);
      setContinueEnabled(true);
      actions.previewReady?.(previewResult);
    } catch (error) {
      if (request !== revision) return;
      previewResult = null;
      setContinueEnabled(false);
      renderError();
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
    if (action === 'cancel-kindle-import') {
      event.preventDefault?.();
      if (!importing) close({ notify: true });
    } else if (action === 'continue-kindle-import' && previewResult && !importing) {
      event.preventDefault?.();
      const request = revision;
      const detail = previewResult;
      importing = true;
      setContinueEnabled(false);
      setState('importing');
      renderMessage('Importing your clippings…', 'Adding books and quotes to your library. Please keep this window open.', 'processing');
      getDocument()?.getElementById?.('kindleImportModal')?.querySelector?.('.kindle-import-panel')?.focus?.();
      try {
        const result = await actions.continueImport?.(detail);
        if (request !== revision) return;
        importing = false;
        if (result !== false) {
          renderMessage('Import complete', 'Your highlights and notes are with their books.', 'complete');
          close();
        } else renderExecutionError();
      } catch (error) {
        if (request !== revision) return;
        importing = false;
        renderExecutionError();
        actions.executionError?.(error, detail);
      }
    }
  }

  function renderPreview({ importPlan, quoteImportPlan, file }) {
    const preview = getDocument()?.getElementById?.('kindleImportPreview');
    if (!preview) return;
    const values = [
      ['kindleBooksMatched', 'Books you already have', importPlan.booksMatched],
      ['kindleBooksToCreate', 'Books to add', importPlan.booksCreated],
      ['kindleHighlightsDetected', 'Highlights found', importPlan.totalHighlights],
      ['kindleNotesDetected', 'Notes found', importPlan.totalNotes],
      ['kindleQuotesToImport', 'Quotes to add', quoteImportPlan.importedQuotes],
      ['kindleQuotesSkipped', 'Quotes you already have', quoteImportPlan.skippedQuotes],
    ];
    setState('preview');
    preview.innerHTML = `
      <div class="import-preview" id="kindleImportSummary">
        <h3>Ready to import</h3>
        <p class="import-filename">${escapeHtml(file?.name || 'My Clippings.txt')}</p>
        <dl class="import-counts">
          ${values.map(([id, label, value]) => `<div class="import-count"><dt>${label}</dt><dd id="${id}">${Number(value) || 0}</dd></div>`).join('')}
        </dl>
        <p class="import-explanation">Nothing has changed yet. Quotes you already have are skipped.</p>
      </div>`;
  }

  function renderInitial() {
    const preview = getDocument()?.getElementById?.('kindleImportPreview');
    if (preview) preview.innerHTML = '';
  }

  function renderExecutionError() {
    renderPreview(previewResult);
    const preview = getDocument()?.getElementById?.('kindleImportPreview');
    if (preview) preview.innerHTML = `
      <div class="import-message import-message--error" id="kindleImportError" role="alert">
        <div><h3>The import stopped partway</h3><p>Some quotes may already be in your library. You can import the file again: quotes you already have are skipped.</p></div>
      </div>${preview.innerHTML}`;
    setState('error');
    setContinueEnabled(true);
    getDocument()?.getElementById?.('kindleImportModal')?.querySelector?.('.kindle-import-footer [data-action="cancel-kindle-import"]')?.focus?.();
  }

  function setState(state) {
    const modal = getDocument()?.getElementById?.('kindleImportModal');
    modal?.setAttribute?.('data-state', state);
    const input = getDocument()?.getElementById?.('kindleClippingsInput');
    if (input) input.disabled = importing;
    modal?.querySelectorAll?.('[data-action="cancel-kindle-import"]').forEach(button => { button.disabled = importing; });
    const button = getDocument()?.getElementById?.('continueKindleImport');
    if (button) button.textContent = importing ? 'Importing…' : 'Import';
  }

  function renderEmpty() {
    setState('empty');
    renderMessage('No clippings found', 'That file is empty. Choose My Clippings.txt from your Kindle’s documents folder.', 'empty');
  }

  function renderError() {
    setState('error');
    renderMessage('We couldn’t read that file', 'Choose My Clippings.txt from your Kindle’s documents folder.', 'error');
  }

  function renderMessage(title, body, state) {
    const preview = getDocument()?.getElementById?.('kindleImportPreview');
    if (!preview) return;
    preview.innerHTML = `
      <div class="import-message import-message--${state}" id="${state === 'error' || state === 'empty' ? 'kindleImportError' : 'kindleImportStatus'}" ${state === 'error' ? 'role="alert"' : ''}>
        <div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(body)}</p></div>
        </div>
      `;
  }

  function setContinueEnabled(enabled) {
    const button = getDocument()?.getElementById?.('continueKindleImport');
    if (button) button.disabled = !enabled;
  }

  return { open, close, getPreview: () => previewResult, getSelectedFile: () => selectedFile };
}


function buildQuoteIndex(books) {
  return Object.fromEntries((Array.isArray(books) ? books : [])
    .filter(book => book?.id)
    .map(book => [book.id, Array.isArray(book.quotes) ? book.quotes : []]));
}
