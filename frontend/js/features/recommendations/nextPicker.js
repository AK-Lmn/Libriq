// "What should I read next?": three books from Want to read, one of them in front with the reason
// it was picked. Which books and why is decided in shared/nextBook.js.
import { SHOWN, whatNext } from '../../shared/nextBook.js';

export function createNextPicker({ storage, library, utils, constants, actions, documentRoot, say }) {
  const esc = utils.sanitize;
  let mood = 'any';
  let from = 0;
  let frontId = null;
  let shown = []; // the books standing there now

  const inFront = () => shown.find(({ book }) => String(book.id) === frontId) || shown[0] || null;

  function render() {
    const books = storage.getBooks() || [];
    let { picks, moods } = whatNext(books, mood);
    // The shelves changed and this mood no longer has anything to offer.
    if (mood !== 'any' && !moods.some(({ key }) => key === mood)) {
      mood = 'any';
      ({ picks, moods } = whatNext(books));
    }
    if (from >= picks.length) from = 0;
    shown = picks.slice(from, from + SHOWN);
    const front = inFront();
    if (!front) return '';
    return `
        <section class="next" id="nextPicker" data-count="${shown.length}" aria-labelledby="nextTitle">
          <h2 class="ins-title" id="nextTitle">What should I read next?</h2>
          ${moods.length ? `<div class="quotes-kinds next-moods" role="group" aria-label="In the mood for">${moods.map(({ key, label }) => `<button type="button" data-action="picker-mood" data-mood="${key}" aria-pressed="${key === mood}">${label}</button>`).join('')}</div>` : ''}
          <div class="shelf shelf--covers next-shelf">
            <div class="shelf-edge"><span>Waiting on your shelf</span>${picks.length > SHOWN ? '<button type="button" data-action="picker-others" aria-label="Show others from Want to read">Show others</button>' : ''}</div>
            <ul class="home-spines shelf-row">${shown.map(({ book }) => `<li><button class="shelf-book" type="button" data-action="picker-front" data-book-id="${esc(book.id)}" aria-pressed="${book === front.book}" aria-label="${esc(book.title)}">${utils.buildCover(book, 'cover-md', { threeD: true })}</button></li>`).join('')}</ul>
            <div class="shelf-top" aria-hidden="true"></div>
          </div>
          <div class="next-words" id="nextWords">${renderWords(front)}</div>
        </section>`;
  }

  function renderWords({ book, reason }) {
    const id = esc(book.id);
    return `
            <h3 class="home-title">${esc(book.title)}</h3>
            <p class="home-author">${esc(book.author || 'Unknown author')}</p>
            <p class="next-reason">${esc(reason)}</p>
            <div class="next-do">
              <button class="home-btn" type="button" data-action="picker-start" data-book-id="${id}">Start reading</button>
              <button class="home-link" type="button" data-action="picker-details" data-book-id="${id}">See details</button>
            </div>`;
  }

  const told = ({ book, reason }) => `${book.title}. ${reason}`;

  function redraw(focus) {
    const section = documentRoot.getElementById('nextPicker');
    if (!section) return;
    const scrolled = section.querySelector('.next-moods')?.scrollLeft || 0;
    section.outerHTML = render();
    const drawn = documentRoot.getElementById('nextPicker');
    const moods = drawn?.querySelector('.next-moods');
    if (moods) moods.scrollLeft = scrolled;
    drawn?.querySelector(focus)?.focus({ preventScroll: true });
    if (shown.length) say(told(inFront()));
  }

  // Only the marks and the words change, so the books can move to their new places.
  function bringForward(id) {
    frontId = String(id);
    const front = inFront();
    const section = documentRoot.getElementById('nextPicker');
    if (!front || !section) return;
    section.querySelectorAll('.shelf-book').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.bookId === String(front.book.id))));
    documentRoot.getElementById('nextWords').innerHTML = renderWords(front);
    say(told(front));
  }

  const handlers = {
    'picker-mood': ({ mood: key }) => {
      mood = key;
      from = 0;
      frontId = null;
      redraw(`[data-mood="${mood}"]`);
    },
    'picker-others': () => {
      from += SHOWN;
      frontId = null;
      redraw('[data-action="picker-others"]');
    },
    'picker-front': ({ bookId }) => bringForward(bookId),
    'picker-details': ({ bookId }) => library.showDetailsModal(bookId),
    'picker-start': ({ bookId }) => {
      library.setStatus(bookId, constants.STATUS.READING);
      actions.navigate('dashboard');
    },
  };

  return { render, handle: data => handlers[data.action]?.(data) };
}
