// Opening Book details: the book you had out travels to its shelf here, the shelf slides in
// under it, and the words and papers follow. Callers check motionAllowed() first.
const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';
const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const TRAVEL_MS = 620;

const onScreen = (rect, win) => rect.width > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < win.innerHeight && rect.left < win.innerWidth;

// The same book on the page behind, if it is out and in view.
function bookBehind(id, doc) {
  const win = doc.defaultView;
  return [...doc.querySelectorAll('#app [data-book-id] .book-3d')]
    .filter(el => el.closest('[data-book-id]').dataset.bookId === id)
    .map(el => el.getBoundingClientRect())
    .filter(rect => onScreen(rect, win))
    .sort((a, b) => b.height - a.height)[0] || null;
}

export const playOpening = (modal, id, doc) => playArrival(modal, bookBehind(id, doc), doc);

// `from` is where the book was, or null when it wasn't in view. Adding a book opens the same way.
export function playArrival(modal, from, doc) {
  const find = selector => modal.querySelector(selector);
  const wide = doc.defaultView.matchMedia('(min-width: 1100px)').matches;
  const book = find('.book-details-book');
  const to = book.querySelector('.book-3d')?.getBoundingClientRect();

  if (from && to?.height) {
    const x = from.left + from.width / 2 - (to.left + to.width / 2);
    const y = from.bottom - to.bottom;
    book.animate([{ transform: `translate(${x}px, ${y}px) scale(${from.height / to.height})` }, { transform: 'none' }], { duration: TRAVEL_MS, easing: EASE, fill: 'backwards' });
  } else {
    book.animate([{ opacity: 0, transform: 'translateY(-24px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: OUT, fill: 'backwards' });
  }
  if (wide) find('.book-details-shelf').animate([{ transform: 'translateX(-100%)' }, { transform: 'none' }], { duration: 520, easing: OUT, fill: 'backwards' });

  const rise = (elements, start) => elements.forEach((el, i) => el.animate(
    [{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }],
    { duration: 420, delay: start + i * 60, easing: OUT, fill: 'backwards' },
  ));
  rise([...(find('.book-details-words')?.children || [])], 260);
  rise([...find('.book-details-main').children], wide ? 200 : 420);
}
