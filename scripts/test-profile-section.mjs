import assert from 'node:assert/strict';
import { createProfileSection } from '../frontend/js/features/profile/profileSection.js';
import { resolveAccountDisplayName } from '../frontend/js/accountDisplayName.js';

const saved = [];
const toasts = [];
const utils = { sanitize: value => String(value ?? ''), toast: (...args) => toasts.push(args) };
const make = (profile, user = null) => createProfileSection({
  storage: { getProfile: () => profile, saveProfile: value => saved.push(value) },
  utils, actions: { getCurrentUser: () => user }, documentRoot: { querySelector: () => null },
});

// Names: your own first, then the account's, then the start of the email.
const account = { displayName: 'Account Reader', email: 'account@example.com' };
assert.equal(resolveAccountDisplayName({ name: 'Local Reader' }, account), 'Local Reader');
assert.equal(resolveAccountDisplayName({ name: 'Reader' }, account), 'Account Reader');
assert.equal(resolveAccountDisplayName({ name: 'Reader' }, { displayName: '', email: 'email.reader@example.com' }), 'Email');
assert.equal(resolveAccountDisplayName({ name: 'Reader' }, null), 'Reader');
assert.match(make({ name: 'Reader' }, account).render(), /value="Account Reader"/);

const section = make({ name: 'Signed In Reader', bio: 'Book lover', createdAt: '2024-03-10T12:00:00Z' });
const html = section.render();
assert.match(html, /Book lover/);
assert.match(html, /Joined March 10, 2024/);
assert.match(html, /<details class="profile-editor">/);
assert.doesNotMatch(html, /type="file"|name="email"|name="location"|onclick=|onsubmit=/);
assert.equal(saved.length, 0, 'a known join date is not written again');

const listeners = new Map();
const counter = { textContent: '' };
section.bind({ addEventListener: (type, handler) => listeners.set(type, handler), querySelector: () => counter });
listeners.get('input')({ target: { id: 'profileBio', value: 'Hello' } });
assert.equal(counter.textContent, '5 / 200');

let prevented = false;
const editor = { open: true, querySelector: () => ({ focus: () => { editor.focused = true; } }) };
listeners.get('submit')({
  target: { id: 'profileForm', elements: { profileName: { value: 'Updated Reader' }, profileBio: { value: 'Always reading.' } }, closest: () => editor },
  preventDefault: () => { prevented = true; },
});
assert.ok(prevented);
assert.equal(editor.open, false);
assert.deepEqual(saved, [{ name: 'Updated Reader', bio: 'Always reading.' }]);
assert.deepEqual(toasts, [['Profile saved', 'success']]);

editor.open = true;
listeners.get('keydown')({ key: 'Escape', target: { closest: () => editor }, preventDefault() {} });
assert.equal(editor.open, false);
assert.ok(editor.focused);
console.log('Profile section tests passed');
