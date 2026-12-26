// Book details and Add a book scroll under their way back. `is-scrolled` brings in the bar
// behind it (book-details.css). Call the function it returns when you move the page yourself:
// a page that was hidden sends no scroll event.
export function watchScroll(page) {
  const mark = () => page.classList.toggle('is-scrolled', page.scrollTop > 4);
  page.addEventListener('scroll', mark, { passive: true });
  return mark;
}
