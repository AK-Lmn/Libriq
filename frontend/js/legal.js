// The public pages have no app shell; they follow the device's theme. Runs in <head>, before
// anything is drawn, so a light room never flashes dark first.
(() => {
  const light = globalThis.matchMedia?.('(prefers-color-scheme: light)').matches;
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
})();
