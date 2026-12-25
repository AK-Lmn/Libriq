// Movement on the signed-out page. Callers check motionAllowed() first. The books changing places
// is a CSS transition (.home-book); this adds what a transition can't.
const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const FALL = 'cubic-bezier(0.5, 0, 0.75, 1)';

const setDown = (book, delay = 0) => book.animate(
  [{ translate: '0 -46px', opacity: 0 }, { opacity: 1, offset: 0.5 }, { translate: '0 0', opacity: 1 }],
  { duration: 340, delay, easing: FALL, fill: 'backwards' },
);

const appear = (elements, from = 0) => elements.forEach((el, i) => el.animate(
  [{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }],
  { duration: 380, delay: from + i * 50, easing: OUT, fill: 'backwards' },
));

// Coming in: the side books are set down beside the one the boot screen left standing.
export function playArrival(page) {
  page.querySelectorAll('.home-book[data-place="side"]').forEach((book, i) => setDown(book, 80 + i * 130));
  appear([...page.querySelectorAll('.session-door > *')], 120);
}

// The book you pick steps up and over the other two; a book from the search is set down.
export function playPick(page, { isNew }) {
  const book = page.querySelector('.home-book[data-place="front"]');
  if (isNew) setDown(book);
  else book.animate([{ translate: '0 0' }, { translate: '0 -18px', easing: OUT }, { translate: '0 0' }], { duration: 560, easing: 'ease-out' });
  appear(page.querySelectorAll('#sessionShelfName, .session-heading > *'), 160);
}
