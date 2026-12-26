// A redraw swaps every button on the page for a new copy. This remembers which one an
// element was, and returns a function that finds its copy afterwards.
export function rememberPlace(element) {
  const { action, bookId } = element?.dataset || {};
  if (!element?.id && !action) return () => null;
  const selector = element.id
    ? `#${CSS.escape(element.id)}`
    : `[data-action="${CSS.escape(action)}"]${bookId ? `[data-book-id="${CSS.escape(bookId)}"]` : ''}`;
  // Several buttons can do the same thing, so keep which one of them it was.
  const index = [...document.querySelectorAll(selector)].indexOf(element);
  return () => {
    const copies = document.querySelectorAll(selector);
    return copies[index] || copies[0] || null;
  };
}
