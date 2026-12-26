// Draws Book details: the book on its shelf, and your quotes and notes kept beside it.
// Markup only; bookDetailsPage.js listens.
import { genreNames, languageName } from '../../shared/bookWords.js';
import { TURN_REST, turnValueText } from '../../shared/book3dTurn.js';

const FOLD_AT = 420; // characters of description before it is folded

const SHELVES = { reading: 'Reading now', wishlist: 'Want to read', finished: 'Finished', dnf: 'Set aside' };
export const shelfName = status => SHELVES[status] || 'In your library';

const svg = (box, path) => `<svg class="book-details-icon" viewBox="0 0 ${box} ${box}" aria-hidden="true"><path d="${path}"/></svg>`;
export const STAR = svg(20, 'M10 1.9l2.45 5.02 5.5.8-3.98 3.92.94 5.53L10 14.56l-4.91 2.61.94-5.53L2.05 7.72l5.5-.8z');
const HEART = svg(18, 'M9 15.75 3.75 11.25C2.62 10.12 1.5 8.85 1.5 7.12a4.12 4.12 0 0 1 7.5-2.4 4.12 4.12 0 0 1 7.5 2.4c0 1.73-1.12 3-2.25 4.13z');

const count = value => Math.max(0, Math.floor(Number(value) || 0));

export function progressLine(book) {
  const pages = count(book.pageCount);
  if (book.status !== 'reading' || !pages) return null;
  const page = Math.min(pages, count(book.currentPage));
  const left = pages - page;
  return {
    percent: Math.round((page / pages) * 100),
    at: `Page ${page.toLocaleString('en-US')} of ${pages.toLocaleString('en-US')}`,
    left: `${left.toLocaleString('en-US')} ${left === 1 ? 'page' : 'pages'} left`,
  };
}

export function bookFacts(book, utils, sources = []) {
  const named = genreNames(book.genres);
  const genres = (named.length ? named : genreNames(book.subjects)).slice(0, 3);
  const day = value => value && utils.formatDate(value);
  return [
    ['Published', [book.publishYear, book.publisher].filter(Boolean).join(', ')],
    ['Pages', count(book.pageCount) && count(book.pageCount).toLocaleString('en-US')],
    ['Genre', genres.join(', ')],
    ['Language', languageName(book.language)],
    ['Added', day(book.dateAdded)],
    ['Started', day(book.dateStarted)],
    ['Finished', day(book.dateFinished)],
    ['Details from', sources.join(', ')],
  ].filter(([, value]) => value);
}

export function safeLink(value) {
  try {
    const url = new URL(String(value || ''));
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

export function readLinks(book) {
  const links = [book.archiveUrl, ...(Array.isArray(book.readableSourceLinks) ? book.readableSourceLinks : [])].map(safeLink).filter(Boolean);
  return [...new Set(links)].map(href => {
    const { hostname } = new URL(href);
    return { href, label: `Read it on ${/(^|\.)archive\.org$/.test(hostname) ? 'Internet Archive' : hostname}` };
  });
}

export function renderDescription(description, esc) {
  const text = String(description || '').replace(/<[^>]*>/g, '').trim();
  if (!text) return '';
  if (text.length <= FOLD_AT) return `<p class="book-details-desc-text">${esc(text)}</p>`;
  return `<p class="book-details-desc-text is-folded">${esc(text)}</p>
    <button class="home-link" type="button" data-details-action="unfold" aria-expanded="false">Read more</button>`;
}

export function renderQuotes(quotes, esc, newId = null) {
  if (!quotes.length) return '<p class="quote-empty-state">None yet. Keep a line you want to come back to.</p>';
  return quotes.map(quote => {
    const text = String(quote.text || '').trim();
    const note = String(quote.note || '').trim();
    const tag = text ? 'blockquote' : 'p';
    const under = [text && note, quote.source === 'kindle' && (text ? 'Kindle highlight' : 'Kindle note')].filter(Boolean);
    const button = (action, label) => `<button type="button" data-quote-action="${action}" data-quote-id="${esc(quote.id)}">${label}</button>`;
    return `
      <article class="quote-list-item"${quote.id === newId ? ' data-new' : ''}>
        <${tag} class="quote-list-text">${esc(text || note || 'Untitled quote')}</${tag}>
        ${quote.page ? `<span class="quote-list-page">p. ${esc(quote.page)}</span>` : ''}
        ${under.map(line => `<p class="quote-list-note">${esc(line)}</p>`).join('')}
        <div class="quote-list-actions">${button('edit', 'Edit')}${button('delete', 'Delete')}</div>
      </article>`;
  }).join('');
}

export const renderTags = (tags, esc) => (tags || []).map(tag => `<li>${esc(tag)}</li>`).join('');
export const tagsLabel = tags => (tags?.length ? 'Edit' : 'Add tags');
export const quoteCount = n => (n ? `${n} saved` : '');
export const ratingLabel = rating => (rating ? 'Your rating' : 'Not rated');

function renderRating(book) {
  if (book.status === 'wishlist' && !book.rating) return '';
  const star = value => `<button class="star${value <= (book.rating || 0) ? ' filled' : ''}" type="button" data-action="set-book-rating" data-rating="${value}" aria-pressed="${value === book.rating}" aria-label="Rate ${value} out of 5">${STAR}</button>`;
  return `
    <div class="book-details-rating" id="bookDetailsRating" role="group" aria-label="Your rating">
      ${[1, 2, 3, 4, 5].map(star).join('')}
      <span class="book-details-rating-text">${ratingLabel(book.rating)}</span>
    </div>`;
}

function renderProgress(book, finish, esc) {
  const line = progressLine(book);
  if (!line) return '';
  return `
    <section class="book-details-progress" aria-label="Reading progress">
      <div class="home-progress" role="progressbar" aria-label="Reading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${line.percent}"><span style="width:${line.percent}%"></span></div>
      <p class="home-pages"><span>${line.at}</span><span>${line.left}</span></p>
      ${finish ? `<p class="home-finish">${esc(finish)}</p>` : ''}
    </section>`;
}

function renderActions(book) {
  if (book.status === 'finished') return '';
  const reading = book.status === 'reading';
  const start = book.status === 'dnf' ? 'Pick it up again' : 'Start reading';
  return `
    <div class="book-details-actions">
      <button class="home-btn" type="button" id="bookDetailsPrimaryBtn" data-next="${reading ? 'progress' : 'start'}">${reading ? 'Update page' : start}</button>
      <button class="home-link" type="button" id="bookDetailsFinishBtn">${reading ? 'Mark finished' : 'I’ve read it'}</button>
      ${reading ? '<button class="home-link" type="button" id="bookDetailsSetAsideBtn">Set aside</button>' : ''}
    </div>`;
}

export function renderDetails(book, { utils, sources = [], finish = '' }) {
  const esc = utils.sanitize;
  const quotes = book.quotes || [];
  const tags = Array.isArray(book.tags) ? book.tags : [];
  const facts = bookFacts(book, utils, sources);
  const links = readLinks(book);
  const favorite = book.isFavorite ? 'Remove from favorites' : 'Add to favorites';
  return `
    <section class="book-details-side" aria-label="The book">
      <button class="book-details-favorite" type="button" id="bookDetailsFavorite" aria-label="${favorite}" title="${favorite}" aria-pressed="${Boolean(book.isFavorite)}">${HEART}</button>
      <div class="book-details-stage">
        <div class="book-details-book" id="bookDetailsBook" role="slider" tabindex="0" aria-label="Turn the book" aria-valuemin="-180" aria-valuemax="180" aria-valuenow="${TURN_REST}" aria-valuetext="${turnValueText(TURN_REST, book)}">
          ${utils.buildCover(book, 'cover-xl', { threeD: true, spineText: true })}
        </div>
      </div>
      <div class="book-details-shelf"><span>${shelfName(book.status)}</span><button class="book-details-edit" type="button" id="editBookBtn">Edit book</button></div>
      <div class="book-details-words">
        <div class="book-details-heading">
          <div>
            <h2 class="book-details-title">${esc(book.title)}</h2>
            <p class="book-details-author">${esc(book.author)}</p>
          </div>
          ${renderRating(book)}
        </div>
        ${renderProgress(book, finish, esc)}
        ${renderActions(book)}
      </div>
    </section>

    <div class="book-details-main">
      <section class="book-details-section" id="bookQuotesSection" aria-labelledby="bookQuotesTitle">
        <div class="book-details-section-head">
          <h3 id="bookQuotesTitle">Quotes</h3>
          <span class="book-details-aside" id="bookQuotesCount">${quoteCount(quotes.length)}</span>
        </div>
        <div class="book-details-paper book-details-form" id="bookQuoteForm" hidden>
          <label for="bookQuoteTextInput">Quote</label>
          <textarea id="bookQuoteTextInput" rows="3"></textarea>
          <div class="book-details-form-row">
            <div><label for="bookQuotePageInput">Page</label><input id="bookQuotePageInput" type="number" inputmode="numeric" min="1" ${count(book.pageCount) ? `max="${count(book.pageCount)}"` : ''} step="1" /></div>
            <div><label for="bookQuoteNoteInput">Your thought</label><input id="bookQuoteNoteInput" type="text" /></div>
          </div>
          <div class="book-details-form-actions">
            <button class="book-details-save" type="button" id="saveBookQuoteBtn">Save quote</button>
            <button class="book-details-cancel" type="button" id="cancelBookQuoteBtn">Cancel</button>
          </div>
        </div>
        <div class="book-quotes-list" id="bookQuotesList" aria-live="polite"></div>
        <button class="book-details-add" type="button" id="addBookQuoteBtn">Add a quote</button>
      </section>

      <section class="book-details-section" aria-labelledby="bookNotesTitle">
        <div class="book-details-section-head">
          <h3 id="bookNotesTitle">Notes</h3>
          <span class="book-details-aside" id="bookNotesMeta" role="status">${book.notesUpdatedAt && book.notes ? `Saved ${esc(utils.formatDate(book.notesUpdatedAt))}` : ''}</span>
        </div>
        <div class="book-details-paper book-details-page">
          <textarea id="bookNotesTextarea" rows="3" aria-labelledby="bookNotesTitle" placeholder="Write what you think. Only you can read it.">${esc(book.notes ?? '')}</textarea>
          <button class="book-details-save" type="button" id="saveBookNoteBtn" hidden>Save note</button>
        </div>
      </section>

      <section class="book-details-section" aria-labelledby="bookAboutTitle">
        <div class="book-details-section-head"><h3 id="bookAboutTitle">About this book</h3></div>
        <div class="book-details-about">
          <div>
            <div id="bookDescription">${renderDescription(book.description, esc)}</div>
            ${links.map(({ href, label }) => `<a class="home-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`).join('')}
          </div>
          ${facts.length ? `<dl class="book-details-facts">${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>` : ''}
        </div>
      </section>

      <section class="book-details-section" id="bookShelvesSection" aria-labelledby="bookTagsTitle">
        <div class="book-details-section-head">
          <h3 id="bookTagsTitle">Tags</h3>
          <button class="home-link" type="button" id="editBookTagsBtn" aria-expanded="false" aria-controls="bookTagsForm">${tagsLabel(tags)}</button>
        </div>
        <ul class="book-details-tags" id="bookTagsList">${renderTags(tags, esc)}</ul>
        <div class="book-details-paper book-details-form" id="bookTagsForm" hidden>
          <label for="bookShelvesInput">Tags, with commas between them</label>
          <input id="bookShelvesInput" type="text" value="${esc(tags.join(', '))}" />
          <div class="book-details-form-actions"><button class="book-details-save" type="button" id="saveBookShelvesBtn">Save tags</button></div>
        </div>
      </section>

      <div class="book-details-footer" id="bookDetailsFooter">
        <button class="home-link" type="button" id="refreshBookBtn">Look up details again</button>
        <button class="home-link" type="button" id="removeBookBtn">Remove book</button>
      </div>
    </div>`;
}
