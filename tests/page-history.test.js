import test from 'node:test';
import assert from 'node:assert/strict';

async function setup() {
  const { createPageHistory } = await import('../frontend/js/shared/pageHistory.js');
  const entries = [{ state: null, url: '/' }];
  let at = 0;
  let open = 0;
  const location = { pathname: '/', search: '', hash: '' };
  const show = () => { location.hash = entries[at].url.replace(/^\//, ''); };
  const win = {
    location, scrollY: 0,
    history: {
      get state() { return entries[at].state; },
      pushState(state, _t, url) { entries.splice(at + 1); entries.push({ state, url }); at += 1; show(); },
      replaceState(state, _t, url) { entries[at] = { state, url }; show(); },
      back() { press(); },
    },
  };
  const pages = createPageHistory(win, { isOpen: () => open > 0, close: () => { open -= 1; } });
  let page = '/';
  const go = (url, options) => { pages.leaving(); page = url; win.scrollY = 0; pages.opened(url, options); };
  function press() {
    if (at === 0) { page = 'left the app'; return; }
    at -= 1; show();
    const landed = entries[at];
    if (pages.back({ state: landed.state }, { samePage: landed.url === page, here: page })) return;
    pages.travel(() => { page = landed.url; });
    win.scrollY = landed.state?.y || 0;
  }
  const dialog = () => { open += 1; pages.dialogOpened(); };
  return { win, go, press, dialog, close: () => { open -= 1; }, page: () => page, open: () => open, entries };
}

test('Back returns to the last page, where you were on it', async () => {
  const app = await setup();
  app.go('/', { fresh: true });
  app.go('/#library');
  app.win.scrollY = 420;
  app.go('/#settings');
  app.press();
  assert.equal(app.page(), '/#library');
  assert.equal(app.win.scrollY, 420);
  app.press();
  assert.equal(app.page(), '/');
});

test('Back closes a dialog and stays on the page, even on the first page', async () => {
  const app = await setup();
  app.dialog();
  app.press();
  assert.equal(app.open(), 0);
  assert.equal(app.page(), '/');
});

test('Back closes one dialog at a time', async () => {
  const app = await setup();
  app.go('/#library');
  app.dialog(); app.dialog();
  app.press();
  assert.equal(app.open(), 1);
  app.press();
  assert.equal(app.open(), 0);
  assert.equal(app.page(), '/#library');
  app.press();
  assert.equal(app.page(), '/');
});

test('a dialog closed by its own button costs no extra press', async () => {
  const app = await setup();
  app.go('/#library');
  app.dialog(); app.close();
  app.press();
  assert.equal(app.page(), '/');
});

test('opening a page from a dialog replaces the entry the dialog added', async () => {
  const app = await setup();
  app.go('/#library');
  app.dialog(); app.close();
  app.go('/#settings');
  app.press();
  assert.equal(app.page(), '/#library');
});

test('signing in does not leave the sign-in page behind Back', async () => {
  const app = await setup();
  app.go('/#library', { fresh: true });
  assert.equal(app.entries.length, 1);
});
