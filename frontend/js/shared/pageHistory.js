// The Back button. Each page opened gets a history entry that remembers how far down it was,
// and so does opening a dialog, so Back closes the dialog before it leaves the page.
const OPEN = '[role="dialog"]:not([hidden]), dialog[open]';

export function createPageHistory(win, { isOpen, close } = {}) {
  const { document: doc, history } = win;
  const works = typeof history?.pushState === 'function';
  const somethingOpen = isOpen || (() => Boolean(doc?.querySelector?.(OPEN)));
  // Escape already closes every dialog the right way, or is refused while one is busy.
  const closeTop = close || (() => {
    const event = new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    (doc.activeElement || doc.body).dispatchEvent(event);
    if (!event.defaultPrevented) [...doc.querySelectorAll('dialog[open]')].at(-1)?.close();
  });
  let onGuard = false; // the current entry is the spare one a dialog added
  let traveling = false;

  const url = () => win.location.pathname + win.location.search + (win.location.hash || '');
  const push = (to, guard) => {
    history.pushState({ guard }, '', to);
    onGuard = guard;
  };

  return {
    // Before the page is replaced, while it still has its scroll position.
    leaving() {
      if (works && !traveling && !onGuard) history.replaceState({ ...history.state, y: Math.round(win.scrollY || 0) }, '', url());
    },
    // `fresh` pages take the current entry: the first one, and the one after signing in.
    opened(to, { fresh = false } = {}) {
      if (to === url()) return;
      if (!works || fresh || traveling || onGuard) {
        history.replaceState({}, '', to);
        onGuard = false;
      } else push(to, false);
    },
    dialogOpened() {
      if (works && !onGuard) {
        this.leaving();
        push(url(), true);
      }
    },
    // Returns true when Back was used up by a dialog, or by the entry one left.
    back(event, { samePage, here }) {
      const left = onGuard;
      onGuard = Boolean(event?.state?.guard);
      if (somethingOpen()) {
        closeTop();
        if (!samePage) push(here, somethingOpen());
        else if (somethingOpen()) push(here, true);
        return true;
      }
      if (left && !onGuard && samePage) {
        history.back();
        return true;
      }
      return false;
    },
    travel(open) {
      traveling = true;
      try { open(); } finally { traveling = false; }
    },
  };
}

// Made on first use, so importing this touches no browser globals.
let made = null;
export const pageHistory = () => (made ||= createPageHistory(globalThis.window));
