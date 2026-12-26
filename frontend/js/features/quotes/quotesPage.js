// Quotes: every line you kept, on slips of paper beside the book it came from.
import { markWords, searchWords } from '../../shared/searchWords.js';

export function aggregateLibraryQuotes(books) {
  const aggregated = [];
  for (const book of Array.isArray(books) ? books : []) {
    if (!book || typeof book !== 'object') continue;
    const bookQuotes = Array.isArray(book.quotes) ? book.quotes : [];
    for (let quoteIndex = 0; quoteIndex < bookQuotes.length; quoteIndex += 1) {
      const quote = bookQuotes[quoteIndex];
      if (!quote || typeof quote !== 'object') continue;
      const text = String(quote.text || '').trim();
      const note = String(quote.note || '').trim();
      if (!text && !note) continue;
      aggregated.push({
        ...quote,
        id: String(quote.id || ''),
        text,
        note,
        page: quote.page ?? null,
        bookId: String(book.id || ''),
        bookTitle: String(book.title || 'Unknown title'),
        bookAuthor: String(book.author || 'Unknown author'),
        source: quote.source === 'kindle' ? 'kindle' : 'manual',
        kind: quote.source === 'kindle' && !text && note ? 'note' : 'highlight',
        key: `${String(book.id || '')}:${String(quote.id || quoteIndex)}`,
      });
    }
  }
  return aggregated;
}

// Every key typed looks through every quote, so the plain words of each are worked out once.
const prepared = new Map();
function wordsOf(text) {
  let words = prepared.get(text);
  if (words === undefined) {
    if (prepared.size > 20000) prepared.clear();
    words = searchWords(text);
    prepared.set(text, words);
  }
  return words;
}

export function filterLibraryQuotes(quotes, { query = '', filter = 'all' } = {}) {
  const kept = (Array.isArray(quotes) ? quotes : []).filter(quote => {
    if (filter === 'manual' && quote.source !== 'manual') return false;
    if (filter === 'kindle-highlights' && !(quote.source === 'kindle' && quote.kind === 'highlight')) return false;
    if (filter === 'kindle-notes' && !(quote.source === 'kindle' && quote.kind === 'note')) return false;
    return true;
  });
  const typed = String(query || '').trim();
  if (!typed) return kept;
  const phrase = searchWords(typed);
  if (!phrase) return kept.filter(quote => `${quote.text} ${quote.note}`.includes(typed)); // only signs, like an emoji
  const wanted = phrase.split(' ');
  return phraseFirst(kept.map(quote => [quote, wordsOf(`${quote.text} | ${quote.note} | ${quote.bookTitle} | ${quote.bookAuthor}`)])
    .filter(([, text]) => wanted.every(word => text.includes(word))), phrase);
}

function phraseFirst(found, phrase) {
  const exact = found.filter(([, text]) => text.includes(phrase));
  return [...exact, ...found.filter(match => !exact.includes(match))].map(([quote]) => quote);
}

// For Library search, where books come first: only what a line or its note says, by the start of
// each word, and not for words that are in every line.
const EVERYWHERE = new Set(['the', 'and', 'for', 'but', 'not', 'you', 'are', 'was', 'his', 'her', 'she', 'him', 'had', 'has', 'that', 'this', 'with', 'from', 'they', 'have']);
export function quoteLines(quotes, query) {
  const phrase = searchWords(query);
  const wanted = phrase.split(' ').filter(Boolean);
  if (!wanted.some(word => (word.length > 2 && !EVERYWHERE.has(word)) || /[^a-z0-9]/.test(word))) return [];
  return phraseFirst(quotes.map(quote => [quote, wordsOf(`${quote.text} | ${quote.note}`)])
    .filter(([, text]) => wanted.every(word => (/^[a-z0-9]+$/.test(word) ? ` ${text}`.includes(` ${word}`) : text.includes(word)))), phrase);
}

export function createQuotesPage({ storage, utils, actions = {}, clipboard, downloadMarkdown, documentRoot } = {}) {
  if (!storage || !utils) throw new TypeError('createQuotesPage requires storage and utils.');
  let boundMain = null;
  let query = '';
  let filter = 'all';
  let limit = BATCH; // how many are drawn
  let ordered = [];
  let watch = null;
  const getDocument = () => documentRoot || globalThis.document;

  function getQuotes() {
    return aggregateLibraryQuotes(storage.getBooks?.() || []);
  }

  function render({ root } = {}) {
    const pageDocument = getDocument();
    const main = root || pageDocument?.getElementById?.('mainContent');
    if (!main) return;
    const quotes = getQuotes();
    // Only the kinds you have are worth choosing between.
    const kinds = KINDS.map(([value, label]) => [value, label, filterLibraryQuotes(quotes, { filter: value }).length]).filter(([, , count]) => count);
    if (!kinds.some(([value]) => value === filter)) filter = 'all';
    const search = quotes.length > 2;
    if (!search) query = '';
    main.innerHTML = `
      <div class="page bookcase quotes-page" id="quotesPage">
        <header class="shelf-head">
          <button class="shelf-back quotes-back" type="button" data-action="open-library" aria-label="Back to the Library"><span class="home-icon home-icon--chevron" aria-hidden="true"></span></button>
          <div class="shelf-heading"><h1 class="shelf-title">Quotes</h1>${quotes.length ? `<span class="shelf-total">${quotes.length} saved</span>` : ''}</div>
        </header>
        <div class="quotes-room">
          ${search ? `<div class="room-search" role="search">
            <span class="home-icon home-icon--search" aria-hidden="true"></span>
            <input type="search" id="quotesSearchInput" aria-label="Search quotes and notes" placeholder="Search quotes and notes" value="${utils.sanitize(query)}" autocomplete="off" spellcheck="false" />
            <button type="button" data-action="clear-quotes-search" aria-label="Clear search" ${query ? '' : 'hidden'}><span class="home-icon home-icon--close" aria-hidden="true"></span></button>
          </div>` : ''}
          ${kinds.length > 2 ? `<div class="quotes-kinds" id="quotesFilters" role="group" aria-label="Show">${kinds.map(([value, label, count]) => `<button type="button" aria-pressed="${value === filter}" data-action="filter-quotes" data-filter="${value}">${label} <span>${count}</span></button>`).join('')}</div>` : ''}
          <p class="room-said" id="quotesResultsStatus" role="status"></p>
          <div class="quotes-list" id="quotesLibraryList"></div>
          <button class="home-link" id="quotesMore" type="button" data-action="more-quotes" hidden>Show more quotes</button>
        </div>
      </div>`;
    bindEvents(main);
    renderResults(quotes);
  }

  function renderResults(quotes = getQuotes()) {
    const list = getDocument()?.getElementById?.('quotesLibraryList');
    if (!list) return;
    const found = filterLibraryQuotes(quotes, { query, filter });
    const status = getDocument()?.getElementById?.('quotesResultsStatus');
    if (status) status.textContent = !quotes.length || (!query && filter === 'all') ? '' : found.length ? `${found.length} of ${quotes.length} quotes` : 'No quotes match. Try another word.';
    ordered = [];
    if (!quotes.length) {
      list.innerHTML = EMPTY;
      return;
    }
    const books = new Map();
    for (const quote of found) books.set(quote.bookId, [...(books.get(quote.bookId) || []), quote]);
    ordered = [...books.values()].flat();
    list.innerHTML = buildBooks(ordered.slice(0, limit));
    watchMore();
  }

  function buildBooks(quotes) {
    const books = new Map();
    for (const quote of quotes) books.set(quote.bookId, [...(books.get(quote.bookId) || []), quote]);
    return [...books].map(([id, kept]) => buildBook(storage.getBookById?.(id), kept, utils, query)).join('');
  }

  // Thousands of Kindle highlights would freeze the page if they were all drawn on every key.
  function showMore() {
    const list = getDocument()?.getElementById?.('quotesLibraryList');
    const next = ordered.slice(limit, limit + BATCH);
    if (!list || !next.length) return;
    const same = next.findIndex(quote => quote.bookId !== ordered[limit - 1].bookId);
    const rest = same === -1 ? next : next.slice(0, same); // of the book it stopped in
    if (rest.length) list.querySelector('.quotes-book:last-child .quotes-slips').insertAdjacentHTML('beforeend', buildSlips(rest, utils, query));
    if (rest.length < next.length) list.insertAdjacentHTML('beforeend', buildBooks(next.slice(rest.length)));
    limit += BATCH;
    watchMore();
  }

  function watchMore() {
    watch?.disconnect();
    const button = getDocument()?.getElementById?.('quotesMore');
    if (!button) return;
    button.hidden = ordered.length <= limit;
    if (button.hidden || !globalThis.IntersectionObserver) return;
    watch = new globalThis.IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) showMore(); }, { rootMargin: '800px 0px' });
    watch.observe(button);
  }

  function bindEvents(main) {
    if (boundMain === main) return;
    boundMain = main;
    main.addEventListener('input', event => {
      if (event.target.id !== 'quotesSearchInput') return;
      query = String(event.target.value || '').trim();
      const clear = main.querySelector?.('[data-action="clear-quotes-search"]');
      if (clear) clear.hidden = !query;
      limit = BATCH;
      renderResults();
    });
    main.addEventListener('click', event => {
      const trigger = event.target.closest?.('[data-action]');
      if (!trigger) return;
      if (trigger.dataset.action === 'filter-quotes') {
        filter = trigger.dataset.filter || 'all';
        limit = BATCH;
        main.querySelectorAll?.('#quotesFilters button').forEach(kind => kind.setAttribute?.('aria-pressed', String(kind === trigger)));
        renderResults();
      } else if (trigger.dataset.action === 'clear-quotes-search') {
        query = '';
        limit = BATCH;
        const input = getDocument()?.getElementById?.('quotesSearchInput');
        if (input) input.value = '';
        trigger.hidden = true;
        renderResults();
        input?.focus?.();
      } else if (trigger.dataset.action === 'more-quotes') {
        showMore();
      } else if (trigger.dataset.action === 'open-library') {
        actions.navigate?.('library');
      } else if (trigger.dataset.action === 'open-kindle-import') {
        actions.openKindleImport?.();
      } else if (trigger.dataset.action === 'open-quote-book') {
        actions.showBookDetails?.(trigger.dataset.bookId);
      } else if (['copy-quote', 'copy-quote-citation', 'export-quote-markdown'].includes(trigger.dataset.action)) {
        const quote = getQuotes().find(item => item.key === trigger.dataset.quoteKey);
        if (!quote) return;
        handleQuoteAction(trigger.dataset.action, quote);
      } else {
        return;
      }
      event.preventDefault?.();
    });
  }

  async function handleQuoteAction(action, quote) {
    try {
      if (action === 'copy-quote') {
        await getClipboardAdapter(clipboard).writeText(getQuoteContent(quote));
        utils.toast?.('Quote copied', 'success');
      } else if (action === 'copy-quote-citation') {
        await getClipboardAdapter(clipboard).writeText(formatQuoteCitation(quote));
        utils.toast?.('Quote copied with its source', 'success');
      } else {
        const markdown = formatQuoteMarkdown(quote);
        await (downloadMarkdown || downloadMarkdownFile)({ filename: buildQuoteFilename(quote), text: markdown });
        utils.toast?.('Quote saved as a file', 'success');
      }
    } catch (error) {
      utils.toast?.(action === 'export-quote-markdown' ? 'Could not save the file' : 'Could not copy quote', 'error');
      actions.quoteActionError?.(error, action, quote);
    }
  }

  // Open on a search, from the Library.
  render.search = words => {
    query = String(words || '').trim();
    filter = 'all';
    limit = BATCH;
  };
  return render;
}

const BATCH = 40;

const KINDS = [['all', 'All'], ['manual', 'Typed by you'], ['kindle-highlights', 'Kindle highlights'], ['kindle-notes', 'Kindle notes']];

const EMPTY = `
            <div class="sheet quotes-empty">
              <h2>Keep the lines you love</h2>
              <p>Open a book you are reading and choose Add a quote. Every line you keep is here, beside its book.</p>
              <div class="sheet-buttons"><button class="sheet-btn" type="button" data-action="open-library">Open your library</button><button class="sheet-btn sheet-btn--quiet" type="button" data-action="open-kindle-import">Bring Kindle highlights</button></div>
            </div>`;

function buildBook(book, quotes, utils, query) {
  const esc = utils.sanitize;
  const mark = value => markWords(value, query, esc);
  const [{ bookId, bookTitle, bookAuthor }] = quotes;
  const cover = book && utils.buildCover?.(book, 'cover-md', { threeD: true });
  return `
            <section class="quotes-book">
              <button class="quotes-source" type="button" data-action="open-quote-book" data-book-id="${esc(bookId)}" aria-label="Details for ${esc(bookTitle)}">
                ${cover ? `<span class="shelf-book">${cover}</span>` : ''}<span class="quotes-named"><span role="heading" aria-level="2">${mark(bookTitle)}</span><span>${mark(bookAuthor)}</span></span>
              </button>
              <div class="quotes-slips">${buildSlips(quotes, utils, query)}</div>
            </section>`;
}

function buildSlips(quotes, { sanitize: esc }, query) {
  return quotes.map(quote => buildSlip(quote, esc, value => markWords(value, query, esc))).join('');
}

function buildSlip(quote, esc, mark) {
  const isNote = quote.kind === 'note';
  const tag = isNote ? 'p' : 'blockquote';
  const where = [
    quote.page !== null && quote.page !== '' ? `p. ${esc(String(quote.page))}` : '',
    quote.location != null && quote.location !== '' ? `Location ${esc(String(quote.location))}` : '',
    quote.source === 'kindle' ? (isNote ? 'Kindle note' : 'Kindle') : '',
  ].filter(Boolean).join(' · ');
  const action = (name, label) => `<button type="button" data-action="${name}" data-quote-key="${esc(quote.key)}">${label}</button>`;
  return `
                <article class="sheet quote-list-item${isNote ? ' quote-list-item--note' : ''}">
                  <${tag} class="quote-list-text">${mark(quote.text || quote.note)}</${tag}>
                  ${quote.text && quote.note ? `<p class="quote-note">${mark(quote.note)}</p>` : ''}
                  ${where ? `<p class="quote-where">${where}</p>` : ''}
                  <div class="quote-list-actions">${action('copy-quote', 'Copy')}${action('copy-quote-citation', 'Copy with source')}${action('export-quote-markdown', 'Save as file')}</div>
                </article>`;
}

export function getQuoteContent(quote) {
  return String(quote?.text || quote?.note || '').trim();
}

export function formatQuoteCitation(quote) {
  const content = getQuoteContent(quote);
  const author = String(quote?.bookAuthor || 'Unknown author').trim();
  const title = String(quote?.bookTitle || 'Unknown title').trim();
  const page = quote?.page !== null && quote?.page !== undefined && quote?.page !== '' ? `, p. ${quote.page}` : '';
  return `"${content}"\n\n\u2014 ${author}, ${title}${page}`;
}

export function formatQuoteMarkdown(quote) {
  const lines = [
    `> ${getQuoteContent(quote).replace(/\r?\n/g, '\n> ')}`,
    '',
    `Author: ${String(quote?.bookAuthor || 'Unknown author')}`,
    `Book: ${String(quote?.bookTitle || 'Unknown title')}`,
  ];
  if (quote?.page !== null && quote?.page !== undefined && quote?.page !== '') lines.push(`Page: ${quote.page}`);
  if (quote?.note) lines.push(`Note: ${quote.note}`);
  return lines.join('\n');
}

export function buildQuoteFilename(quote) {
  const title = String(quote?.bookTitle || 'quote').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  return `${title || 'quote'}-quote.md`;
}

function getClipboardAdapter(adapter) {
  if (adapter && typeof adapter.writeText === 'function') return adapter;
  if (globalThis.navigator?.clipboard?.writeText) return { writeText: text => globalThis.navigator.clipboard.writeText(text) };
  throw new Error('Clipboard is unavailable.');
}

async function downloadMarkdownFile({ filename, text }) {
  const pageDocument = globalThis.document;
  const BlobCtor = globalThis.Blob;
  const urlApi = globalThis.URL;
  if (!pageDocument?.createElement || !BlobCtor || !urlApi?.createObjectURL) throw new Error('File download is unavailable.');
  const url = urlApi.createObjectURL(new BlobCtor([text], { type: 'text/markdown;charset=utf-8' }));
  try {
    const anchor = pageDocument.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    urlApi.revokeObjectURL(url);
  }
}
