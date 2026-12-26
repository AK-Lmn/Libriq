import assert from 'node:assert/strict';
import { createSettingsPage } from '../frontend/js/features/settings/settingsPage.js';

const listeners = new Map();
const main = {
  innerHTML: '',
  addEventListener(type, handler) { listeners.set(type, handler); },
};
const calls = [];
const user = { uid: 'user-1', displayName: 'Test Reader', email: 'reader@example.com', photoURL: '' };
let firebaseState = { initialized: true, available: true, user };
let sessionPreference = 'account';
let weeklyDigest = { loaded: true, enabled: false };
let firestore = true;
const render = createSettingsPage({
  storage: {
    getBackupMeta: () => ({ lastExportedAt: '2026-01-01T00:00:00Z' }),
    getCloudBackupMeta: () => ({ lastCloudBackupAt: '2026-01-02T00:00:00Z', bookCount: 9 }),
    getBooks: () => [{ id: 'book-1' }],
  },
  utils: {
    sanitize: value => String(value ?? ''),
    formatDate: value => `date:${value}`,
  },
  constants: { VERSION: '4.7.0' },
  actions: {
    getActiveTheme: () => 'dark',
    getFirebaseState: () => firebaseState,
    getUserEmailAuthInfo: () => ({
      email: user.email, emailVerified: true, hasPasswordProvider: false,
      hasEmail: true, providerData: [{ providerId: 'google.com' }],
    }),
    getCloudBackupState: () => ({ status: 'ready', message: 'Cloud backup active', lastSavedAt: '2026-01-02T00:00:00Z' }),
    formatLastSavedLabel: () => 'Last backed up: recently',
    hasFirestore: () => firestore,
    getCurrentUser: () => user,
    getSessionPreference: () => sessionPreference,
    getDisplayName: () => 'Test Reader',
    getSyncState: () => ({
      enabled: true, status: 'ready', listenerAttached: true,
      deviceId: 'device-1', syncPath: 'users/user-1/books',
      lastSnapshotAt: '2026-01-03T00:00:00Z', lastWriteAt: '2026-01-03T00:00:00Z',
      pendingBookIds: [], pendingDeleteIds: [], tombstoneCount: 0, eligibilityAllowed: true,
    }),
    toggleTheme: () => calls.push('theme'),
    refreshSync: () => calls.push('refresh-sync'),
    openGoodreadsImport: () => calls.push('goodreads-import'),
    openKindleImport: () => calls.push('kindle-import'),
    exportData: () => calls.push('export'),
    promptImportData: () => calls.push('import'),
    confirmDeleteLibraryData: () => calls.push('confirm-library'),
    confirmDeleteAccount: () => calls.push('confirm-account'),
    backupToCloud: () => calls.push('backup'),
    openCloudRestorePreview: () => calls.push('restore-preview'),
    openCloudMergePreview: () => calls.push('merge-preview'),
    toggleSync: enabled => calls.push(`sync:${enabled}`),
    accountAction: mode => calls.push(`account:${mode}`),
    signOutAndRemoveDeviceData: () => calls.push('remove-device-data'),
    getWeeklyDigest: () => weeklyDigest,
    toggleWeeklyDigest: enabled => calls.push(`digest:${enabled}`),
    importDataFromFile: file => calls.push(file),
  },
  documentRoot: {
    documentElement: { getAttribute: () => 'dark' },
    getElementById: id => id === 'mainContent' ? main : null,
  },
});

render();
assert.match(main.innerHTML, /id="settingsPage"/);
assert.match(main.innerHTML, /Test Reader/);
assert.match(main.innerHTML, /reader@example\.com/);
assert.match(main.innerHTML, /<span class="drawer-value">On<\/span>[\s\S]*id="syncStatusText">Your books are the same on every device/);
assert.match(main.innerHTML, /Device ID/);
assert.match(main.innerHTML, /device-1/);
assert.match(main.innerHTML, /Import from Goodreads/);
assert.match(main.innerHTML, /Import from Kindle/);
assert.match(main.innerHTML, /The copy has 9 books/);
assert.match(main.innerHTML, /LibriQ requires an account/);
assert.match(main.innerHTML, /data-theme-choice="dark" aria-pressed="true"/);
assert.match(main.innerHTML, /data-theme-choice="light" aria-pressed="false"/);
assert.doesNotMatch(main.innerHTML, /optional account|accounts are optional|works without an account|Alex Morgan|2\.4 MB|200 OK/i);
assert.doesNotMatch(main.innerHTML, /onclick=|onchange=/);
const panelHtml = name => main.innerHTML.split('<details class="drawer ').find(part => part.startsWith(`drawer--${name}"`)) || '';
assert.deepEqual([...main.innerHTML.matchAll(/data-drawer="(\w+)"/g)].map(found => found[1]), ['look', 'account', 'sync', 'data', 'privacy', 'about', 'danger'], 'deleting comes last');
assert.doesNotMatch(main.innerHTML, /data-drawer="\w+" open/, 'every drawer starts closed');
assert.doesNotMatch(panelHtml("data"), /data-action="delete-(library|account)"/, "Export / Import must not hold the delete buttons");
const danger = panelHtml("danger");
assert.match(danger, /data-action="delete-library"/, "Delete library lives in its own drawer");
assert.match(danger, /data-action="delete-account"/, "Delete account lives in its own drawer");
assert.match(danger, /<h2[^>]*>Delete my data/, 'the drawer says what it is');

assert.match(main.innerHTML, /data-action="remove-device-data"[^>]*>\s*Sign out and remove/, "signed-in readers can sign out and remove this device's copy");
assert.doesNotMatch(danger, /remove-device-data/, 'removing the device copy is not with the delete buttons: the cloud copy stays');

// The weekly email is an opt-in row in the Account drawer, off by default.
assert.match(main.innerHTML, /data-action="toggle-weekly-digest" data-weekly-digest="0"[^>]*>\s*Turn on weekly email/);
assert.match(main.innerHTML, /Weekly reading email/);
assert.match(main.innerHTML, /reader@example\.com/, 'says which address it goes to');
weeklyDigest = { loaded: true, enabled: true };
render();
assert.match(main.innerHTML, /data-weekly-digest="1"[^>]*>\s*Turn off weekly email/);
weeklyDigest = { loaded: false, enabled: false };
render();
assert.match(main.innerHTML, /data-action="toggle-weekly-digest"[^>]*disabled/, 'disabled until the saved choice has loaded');
weeklyDigest = { loaded: true, enabled: false };
render();

const click = listeners.get('click');
click({ target: { closest: () => ({ dataset: { action: 'toggle-theme' } }) } });
click({ target: { closest: () => ({ dataset: { action: 'refresh-sync' } }) } });
click({ target: { closest: () => ({ dataset: { action: 'open-goodreads-import' } }) } });
click({ target: { closest: () => ({ dataset: { action: 'open-kindle-import' } }) } });
assert.deepEqual(calls, ['theme', 'refresh-sync', 'goodreads-import', 'kindle-import']);
calls.length = 0;
const action = (action, data = {}, disabled = false) => click({ target: { closest: () => ({ dataset: { action, ...data }, disabled }) } });
action('choose-theme', { themeChoice: 'dark' });
assert.deepEqual(calls, [], 'Choosing the active theme must not toggle it');
action('choose-theme', { themeChoice: 'light' });
for (const name of ['export-data', 'prompt-import', 'delete-library', 'delete-account', 'backup-cloud', 'restore-cloud', 'merge-cloud']) action(name);
action('toggle-sync', { syncEnabled: '1' });
action('account-action', { accountAction: 'signout' });
action('remove-device-data');
action('toggle-weekly-digest', { weeklyDigest: '0' });
assert.deepEqual(calls, ['theme', 'export', 'import', 'confirm-library', 'confirm-account', 'backup', 'restore-preview', 'merge-preview', 'sync:true', 'account:signout', 'remove-device-data', 'digest:false']);
action('backup-cloud', {}, true);
assert.equal(calls.length, 12, 'Disabled controls must not execute');
const file = { name: 'backup.json' };
listeners.get('change')({ target: { matches: () => true, files: [file] } });
assert.equal(calls.at(-1), file);
render();
assert.equal(listeners.get('click'), click, 'Only one delegated listener after rerender');
sessionPreference = 'offline';
render();
assert.match(main.innerHTML, /data-action="toggle-sync" disabled/);
assert.match(main.innerHTML, /Offline mode: books stay on this device/);
firestore = false;
render();
assert.match(main.innerHTML, /Cloud backup is unavailable right now/);
assert.doesNotMatch(main.innerHTML, /id="cloudBackupSaveBtn"/);
firebaseState = { initialized: false, available: false, user: null };
render();
assert.match(main.innerHTML, /Loading account status/);
firebaseState = { initialized: true, available: true, user: null };
render();
assert.match(main.innerHTML, /Sign in to your LibriQ account/);

console.log('Settings page tests passed');
