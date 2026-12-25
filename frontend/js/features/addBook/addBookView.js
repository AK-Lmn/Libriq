// Draws adding a book: the results on their shelves, the book you chose, a book added by hand,
// and changing your page. Markup and form rules only; addBookPage.js and search.js listen.
import { clampPage, saveLabel } from '../dashboard/homeView.js';
import { STAR, safeLink, shelfName } from '../bookDetails/bookDetailsView.js';

const FOUND = ['wishlist', 'reading', 'finished'];
const BY_HAND = [...FOUND, 'dnf'];

const count = value => Math.max(0, Math.floor(Number(value) || 0));
const plain = value => String(value || '').replace(/<[^>]*>/g, '').trim();
const list = value => [...new Set(String(value || '').split(',').map(item => item.trim()).filter(Boolean))];
const icon = name => `<span class="home-icon home-icon--${name}" aria-hidden="true"></span>`;

export const addLabel = status => `Add to ${shelfName(status)}`;

export function bookLine(book) {
  const pages = count(book.pageCount);
  return [book.publishYear, pages && `${pages.toLocaleString('en-US')} ${pages === 1 ? 'page' : 'pages'}`].filter(Boolean).join(', ');
}

// One search result: a book on its own piece of shelf.
export function renderResult(book, { utils, own = false, button = '<button class="add-quiet" type="button" data-add-book>Add</button>' }) {
  const esc = utils.sanitize;
  const line = own ? shelfName(book.status) : bookLine(book);
  return `
    <div class="add-result-book">${utils.buildCover(book, 'cover-md', { threeD: true })}</div>
    <div class="add-result-words">
      <p class="search-result-title">${esc(book.title)}</p>
      <p class="search-result-author">${esc(book.author || 'Unknown author')}</p>
      ${line ? `<p class="add-result-line">${esc(line)}</p>` : ''}
    </div>
    ${own ? icon('chevron') : button}
    <div class="add-ledge" aria-hidden="true"></div>`;
}

function renderSide(book, status, utils) {
  return `
    <section class="book-details-side" aria-hidden="true">
      <div class="book-details-stage"><div class="book-details-book">${utils.buildCover(book, 'cover-xl', { threeD: true, spineText: true })}</div></div>
      <div class="book-details-shelf"><span id="addShelfName">${shelfName(status)}</span></div>
    </section>`;
}

const renderHeading = (book, esc, line = '') => `
  <div class="add-heading">
    <h3 class="book-details-title">${esc(book.title)}</h3>
    <p class="book-details-author">${esc(book.author || 'Unknown author')}</p>
    ${line ? `<p class="add-line">${esc(line)}</p>` : ''}
  </div>`;

// Which shelf, and the one thing that shelf asks for: your page, or your stars.
function renderShelfChoice(book, status, options, esc) {
  const rating = count(book.rating);
  const tags = Array.isArray(book.tags) ? book.tags.join(', ') : '';
  return `
    <fieldset class="add-shelves">
      <legend>Which shelf?</legend>
      <div class="add-choices" data-count="${options.length}">
        ${options.map(value => `<label class="add-choice"><input type="radio" name="status" value="${value}"${value === status ? ' checked' : ''}><span>${shelfName(value)}</span></label>`).join('')}
      </div>
    </fieldset>
    <div class="add-asks" id="pageProgressGroup"${status === 'reading' ? '' : ' hidden'}>
      <label for="currentPageInput">What page are you on?</label>
      <input class="add-page" type="number" id="currentPageInput" name="currentPage" inputmode="numeric" min="0" step="1" value="${count(book.currentPage)}" autocomplete="off">
    </div>
    <div class="add-asks" id="ratingGroup"${status === 'finished' ? '' : ' hidden'}>
      <span id="addRatingLabel">Your rating</span>
      <div class="add-stars" id="addBookStars" role="group" aria-labelledby="addRatingLabel">
        ${[1, 2, 3, 4, 5].map(n => `<button class="star${n <= rating ? ' filled' : ''}" type="button" data-action="set-add-rating" data-rating="${n}" aria-label="Rate ${n} out of 5" aria-pressed="${n === rating}">${STAR}</button>`).join('')}
      </div>
      <input type="hidden" name="rating" id="ratingInput" value="${rating || ''}">
    </div>
    <div class="add-actions">
      <button class="home-btn" type="submit" id="addBookSubmit">${addLabel(status)}</button>
      <button class="home-link" type="button" data-action="show-add-tags" aria-expanded="${Boolean(tags)}" aria-controls="addTagsField"${tags ? ' hidden' : ''}>Add tags</button>
    </div>
    <div class="add-tags" id="addTagsField"${tags ? '' : ' hidden'}>
      <label for="tagsInput">Tags</label>
      <input class="add-field" type="text" id="tagsInput" name="tags" value="${esc(tags)}" aria-describedby="addTagsHint" autocomplete="off">
      <p class="add-line" id="addTagsHint">Put a comma between tags.</p>
    </div>`;
}

export function renderChosen(book, { utils }) {
  const esc = utils.sanitize;
  const about = plain(book.description || book.shortDescription);
  return `
    ${renderSide(book, 'wishlist', utils)}
    <div class="book-details-main">
      ${renderHeading(book, esc, bookLine(book))}
      <form id="addBookForm" class="add-form" novalidate>${renderShelfChoice({}, 'wishlist', FOUND, esc)}</form>
      ${about ? `<section class="book-details-section"><h3>About this book</h3><p class="book-details-desc-text">${esc(about)}</p></section>` : ''}
    </div>`;
}

export function renderByHand(book, { utils }) {
  const esc = utils.sanitize;
  const status = BY_HAND.includes(book.status) ? book.status : 'wishlist';
  const genres = Array.isArray(book.genres) ? book.genres.join(', ') : '';
  const folded = ![book.coverUrl, book.publishYear, book.publisher, book.language, genres, book.description].some(Boolean);
  const field = (id, name, label, value, attrs = 'type="text"') => `
    <div class="add-paper-field"><label for="${id}">${label}</label><input id="${id}" name="${name}" value="${esc(value || '')}" autocomplete="off" ${attrs}></div>`;
  return `
    ${renderSide({ ...book, title: book.title || '', author: book.author || '' }, status, utils)}
    <div class="book-details-main">
      <form id="addBookForm" class="add-form" novalidate>
        <div class="book-details-paper add-paper">
          ${field('manualTitleInput', 'title', 'Title', book.title, 'type="text" required')}
          ${field('manualAuthorInput', 'author', 'Author', book.author, 'type="text" required')}
          ${field('manualPageCountInput', 'pageCount', 'Pages', count(book.pageCount), 'type="number" inputmode="numeric" min="1" step="1"')}
          <button class="add-paper-link" type="button" data-action="show-add-more" aria-expanded="${!folded}" aria-controls="addMoreFields"${folded ? '' : ' hidden'}>Cover, year and more</button>
          <div class="add-more" id="addMoreFields"${folded ? ' hidden' : ''}>
            ${field('manualCoverInput', 'coverUrl', 'Link to a cover picture', book.coverUrl, 'type="url" inputmode="url"')}
            ${field('manualYearInput', 'publishYear', 'Year', book.publishYear, 'type="number" inputmode="numeric" min="0" step="1"')}
            ${field('manualGenreInput', 'genres', 'Genre', genres)}
            ${field('manualPublisherInput', 'publisher', 'Publisher', book.publisher)}
            ${field('manualLanguageInput', 'language', 'Language', book.language)}
            <div class="add-paper-field add-paper-field--wide"><label for="manualDescriptionInput">What it is about</label><textarea id="manualDescriptionInput" name="description" rows="3">${esc(book.description || '')}</textarea></div>
          </div>
          <p class="add-paper-note">Only the title and author are needed.</p>
        </div>
        ${renderShelfChoice(book, status, BY_HAND, esc)}
      </form>
    </div>`;
}

export function renderUpdatePage(book, { utils }) {
  const pages = count(book.pageCount);
  const page = clampPage(book.currentPage, pages) ?? 0;
  const step = (by, name, label) => `<button class="add-quiet" type="button" data-action="step-progress" data-step="${by}" aria-label="${label}">${icon(name)}</button>`;
  return `
    ${renderSide(book, book.status, utils)}
    <div class="book-details-main">
      ${renderHeading(book, utils.sanitize)}
      <form id="progressForm" class="add-form" novalidate>
        <label class="add-question" for="progressPageInput">What page are you on?</label>
        <div class="add-stepper">
          ${step(-1, 'minus', 'One page back')}
          <input class="add-page" type="number" id="progressPageInput" name="currentPage" inputmode="numeric" min="0"${pages ? ` max="${pages}"` : ''} step="1" value="${page}" autocomplete="off">
          ${step(1, 'plus', 'One page on')}
        </div>
        ${pages ? `<input class="home-range" id="progressPageRange" type="range" aria-label="Page, by sliding" min="0" max="${pages}" value="${page}">
        <div class="home-pages"><span>0</span><span>${pages}</span></div>` : ''}
        <div class="add-actions">
          <button class="home-btn" type="submit" id="progressSave">${saveLabel(page, pages)}</button>
          <button class="home-link" type="button" data-action="finish-progress">Finished it</button>
        </div>
      </form>
    </div>`;
}

const whole = value => (/^\d+$/.test(value) ? Number(value) : NaN);

// What was typed, as a book, plus what is wrong with it as [field id, message]. A field its
// shelf doesn't show is not checked and not kept.
export function readAddForm(values, { byHand = false, pageCount = 0 } = {}) {
  const text = name => String(values[name] ?? '').trim();
  const problems = [];
  const status = BY_HAND.includes(values.status) ? values.status : 'wishlist';

  let pages = count(pageCount);
  if (byHand) {
    if (!text('title')) problems.push(['manualTitleInput', 'Enter the book’s title.']);
    if (!text('author')) problems.push(['manualAuthorInput', 'Enter the author.']);
    pages = text('pageCount') ? whole(text('pageCount')) : 0;
    if (text('pageCount') && !(pages > 0)) problems.push(['manualPageCountInput', 'Page count must be a positive number.']);
    if (text('coverUrl') && !safeLink(text('coverUrl'))) problems.push(['manualCoverInput', 'Use a link that starts with https://']);
  }

  const page = status === 'reading' && text('currentPage') ? whole(text('currentPage')) : 0;
  if (Number.isNaN(page)) problems.push(['currentPageInput', 'Current page must be zero or greater.']);
  else if (pages > 0 && page > pages) problems.push(['currentPageInput', `Current page cannot exceed page count (${pages}).`]);

  const rating = status === 'finished' ? whole(text('rating')) : 0;
  const fields = { status, currentPage: page || 0, rating: rating >= 1 && rating <= 5 ? rating : null, tags: list(values.tags) };
  if (!byHand) return { fields, problems };
  return {
    problems,
    fields: {
      ...fields,
      title: text('title'),
      author: text('author'),
      pageCount: pages || 0,
      coverUrl: text('coverUrl') || null,
      publishYear: whole(text('publishYear')) || null,
      publisher: text('publisher') || null,
      language: text('language') || 'English',
      genres: list(values.genres),
      description: text('description') || null,
    },
  };
}
