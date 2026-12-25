// Movement while adding a book. Callers check motionAllowed() first.
const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const FALL = 'cubic-bezier(0.5, 0, 0.75, 1)';

// Each result's shelf slides in, then its book steps onto it and the words follow.
export function playResults(rows) {
  rows.slice(0, 12).forEach((row, i) => {
    const delay = i * 55;
    const run = (selector, frames, duration, wait, easing = OUT) => row.querySelectorAll(selector)
      .forEach(el => el.animate(frames, { duration, delay: delay + wait, easing, fill: 'backwards' }));
    run('.add-ledge', [{ transform: 'translateX(-60%)', opacity: 0 }, { transform: 'none', opacity: 1 }], 380, 0);
    run('.add-result-book', [{ transform: 'translateY(-36px)', opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }], 260, 160, FALL);
    run('.add-result-words, .add-quiet, :scope > .home-icon', [{ transform: 'translateY(8px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 320, 200);
  });
}

// Another shelf was picked: its name takes over on the edge, what it asks for appears, and
// everything below makes room. `change` does the actual work.
export function playShelfChange(modal, change) {
  const below = [...modal.querySelectorAll('.add-actions, .add-tags, .book-details-section')].filter(el => el.getClientRects().length);
  const were = below.map(el => el.getBoundingClientRect().top);
  change();
  modal.querySelector('#addShelfName').animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: OUT });
  below.forEach((el, i) => {
    const moved = were[i] - el.getBoundingClientRect().top;
    if (moved) el.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: 300, easing: OUT });
  });
  modal.querySelectorAll('.add-asks:not([hidden])').forEach(el => el.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 60, easing: OUT, fill: 'backwards' }));
}
