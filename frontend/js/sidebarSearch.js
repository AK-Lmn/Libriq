// The search field on the side of the bookcase. Typing opens the Library, which answers with your
// own books first (features/library/bookcase.js listens to the same field).
const field = (doc = document) => doc.getElementById('sidebarSearchInput');

const dress = input => {
  const filled = Boolean(input.value);
  input.closest('.sidebar-search')?.toggleAttribute('data-filled', filled);
  const clear = input.ownerDocument.getElementById('sidebarSearchClear');
  if (clear) clear.hidden = !filled;
};

// Leaving the results empties the field, without a search for nothing.
export function resetSidebarSearch(doc = document) {
  const input = field(doc);
  if (!input?.value) return;
  input.value = '';
  dress(input);
}

export function clearSidebarSearch(doc = document) {
  const input = field(doc);
  if (!input) return;
  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

// The keyboard shortcut. False when the field isn't on screen or a dialog is in front of it.
export function focusSidebarSearch(doc = document) {
  const input = field(doc);
  if (!input?.getClientRects?.().length || doc.querySelector('[role="dialog"]:not([hidden]), dialog[open]')) return false;
  input.focus();
  input.select();
  return true;
}

export function initSidebarSearch({ getRoute, goTo }, doc = document) {
  const input = field(doc);
  if (!input?.addEventListener) return;
  input.addEventListener('input', () => {
    dress(input);
    if (!input.value.trim() || getRoute() === 'library') return;
    goTo('library');
    input.focus(); // a new page takes the focus to its heading
  });
  input.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !input.value) return;
    event.preventDefault();
    clearSidebarSearch(doc);
  });
  doc.getElementById('sidebarSearchClear')?.addEventListener('click', () => {
    clearSidebarSearch(doc);
    input.focus();
  });
}
