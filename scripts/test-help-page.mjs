import assert from 'node:assert/strict';
import { createHelpPage } from '../frontend/js/features/help/helpPage.js';

const handlers = new Map();
const calls = [];
const main = {
  innerHTML: '',
  addEventListener(type, handler) { handlers.set(type, handler); },
};
const section = { scrolled: false, scrollIntoView() { this.scrolled = true; } };

const render = createHelpPage({
  storage: {
    getSyncReadiness: () => ({
      hasDeviceId: true,
      hasUpdatedAtCoverage: true,
      hasDeletedAtSupport: true,
      hasBackupMetadata: true,
      syncReady: true,
    }),
  },
  actions: {
    navigate: page => calls.push(page),
  },
  documentRoot: { getElementById: id => id === 'mainContent' ? main : id === 'help-section-2' ? section : null },
});

render();
assert.match(main.innerHTML, /<h1 class="shelf-title">Help<\/h1>/);
assert.doesNotMatch(main.innerHTML, /onclick=/);

const click = (action, extra = {}) => handlers.get('click')({ target: { closest: () => ({ dataset: { action, ...extra } }) } });
click('open-settings');
assert.deepEqual(calls, ['settings'], 'Help is reached from Settings, and goes back there');
click('open-guide-section', { sectionId: 'help-section-2' });
assert.equal(section.scrolled, true);
assert.equal((main.innerHTML.match(/ id="help-section-\d"/g) || []).length, 6);
assert.match(main.innerHTML, /LibriQ requires an account/);
assert.match(main.innerHTML, /Restore puts the copy in place of the library on this device/);
assert.match(main.innerHTML, /keeps this device’s version when the two differ/);
assert.doesNotMatch(main.innerHTML, /guest mode|works without an account|accounts are optional/i);
const originalHandler = handlers.get('click');
render();
assert.equal(handlers.get('click'), originalHandler, 'Renders do not duplicate delegated listeners');
assert.match(main.innerHTML, /Keyboard shortcuts/);
assert.match(main.innerHTML, /Your bookcase/);
assert.match(main.innerHTML, /id="helpSearchInput"/);
assert.match(main.innerHTML, /data-action="clear-help-search"/);

click('clear-help-search');

console.log('Help page tests passed');
