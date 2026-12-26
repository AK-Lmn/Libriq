import { createProfileSection } from '../profile/profileSection.js';
import { renderSettings } from './settingsView.js';

export function createSettingsPage({ storage, utils, constants, actions, documentRoot }) {
  if (!storage || !utils || !constants || !actions) {
    throw new TypeError('createSettingsPage requires storage, utils, constants, and actions.');
  }
  const pageDocument = documentRoot || globalThis.document;
  let boundMain = null;
  const profile = createProfileSection({ storage, utils, actions, documentRoot });
  const open = new Set(); // the drawers pulled out: Settings redraws when a sync or backup ends

  const activeTheme = () => actions.getActiveTheme?.() || pageDocument.documentElement.getAttribute('data-theme') || 'dark';

  function accountModel(firebase) {
    if (!firebase.initialized) return { state: 'loading' };
    if (!firebase.available) return { state: 'missing' };
    if (!firebase.user) return { state: 'signedOut' };
    const email = String(firebase.user.email || '').trim();
    const info = actions.getUserEmailAuthInfo(firebase.user) || { email, emailVerified: false, hasPasswordProvider: false, hasEmail: Boolean(email) };
    const password = Boolean(info.hasEmail && info.hasPasswordProvider);
    return {
      state: 'ready',
      email: info.email || email,
      google: Boolean(info.providerData?.length) && info.providerData.every(provider => provider.providerId === 'google.com'),
      password,
      unverified: password && !info.emailVerified,
    };
  }

  function syncModel(firebase) {
    const sync = actions.getSyncState?.() || { enabled: false };
    const offline = actions.getSessionPreference?.() === 'offline';
    const when = value => (value ? utils.formatDate(value) : 'Not yet');
    return {
      state: !firebase.initialized ? 'loading' : !firebase.available || !actions.hasFirestore() ? 'missing' : 'ready',
      enabled: Boolean(sync.enabled) && !offline,
      signedIn: Boolean(firebase.user || actions.getCurrentUser()),
      offline,
      pending: sync.pending,
      pendingSince: sync.pendingSince,
      lastSyncedAt: sync.lastSyncedAt,
      error: sync.status === 'error' ? sync.lastError : '',
      details: [
        ['Device ID', sync.deviceId || 'Not yet'],
        ['Listener', sync.listenerAttached ? 'Connected' : 'Not connected'],
        ['Sync path', sync.syncPath || sync.listenerPath || 'Not yet'],
        ['Last snapshot', when(sync.lastSnapshotAt)],
        ['Last write', when(sync.lastWriteAt)],
        ['Last error', sync.lastError || 'None'],
        ['Books waiting', String(sync.pendingBookIds?.length || 0)],
        ['Deletes waiting', String(sync.pendingDeleteIds?.length || 0)],
        ['Tombstones', String(sync.tombstoneCount ?? 0)],
        ['Oldest tombstone', sync.oldestTombstoneAt ? utils.formatDate(sync.oldestTombstoneAt) : 'None'],
        ['Allowed to sync', sync.eligibilityAllowed ? 'Yes' : 'Not right now'],
      ],
    };
  }

  function backupModel(firebase) {
    if (!firebase.initialized) return { state: 'loading' };
    if (!firebase.available || !actions.hasFirestore()) return { state: 'missing' };
    if (!firebase.user) return { state: 'signedOut' };
    const saved = storage.getCloudBackupMeta?.() || {};
    const cloud = actions.getCloudBackupState();
    const last = cloud.lastSavedAt || saved.lastCloudBackupAt;
    return {
      state: 'ready',
      message: cloud.pending ? 'Backing up…' : cloud.message || (saved.lastCloudBackupAt ? 'Cloud backup is on.' : 'No cloud backup yet.'),
      lastSaved: last ? actions.formatLastSavedLabel(last) || `Last backed up: ${utils.formatDate(last)}` : '',
      count: saved.bookCount,
    };
  }

  function renderSettingsPage() {
    const main = pageDocument.getElementById('mainContent');
    if (!main) {
      console.error('[LibriQ] Missing #mainContent while rendering settings page.');
      return;
    }
    const firebase = actions.getFirebaseState();
    const held = pageDocument.activeElement?.closest?.('#settingsPage [data-action]')?.dataset;
    const typed = pageDocument.getElementById('changeEmailInput');
    const address = typed && typed.value !== typed.defaultValue ? typed.value : null;
    main.innerHTML = renderSettings({
      profile: profile.render(),
      esc: utils.sanitize,
      date: utils.formatDate,
      theme: activeTheme(),
      account: accountModel(firebase),
      digest: actions.getWeeklyDigest?.() || { loaded: false, enabled: false },
      sync: syncModel(firebase),
      backup: backupModel(firebase),
      file: { last: storage.getBackupMeta?.()?.lastExportedAt || null },
      version: constants.VERSION,
      open,
    });
    bindSettingsActions(main);
    // What you were on stays under your fingers when the page redraws.
    if (address !== null && pageDocument.getElementById('changeEmailInput')) pageDocument.getElementById('changeEmailInput').value = address;
    if (held) main.querySelector?.(`[data-action="${held.action}"]${held.themeChoice ? `[data-theme-choice="${held.themeChoice}"]` : ''}`)?.focus({ preventScroll: true });
  }

  function bindSettingsActions(main) {
    if (boundMain === main) return;
    boundMain = main;
    profile.bind(main);
    // `toggle` does not bubble, so it is caught on the way down.
    main.addEventListener('toggle', event => {
      const key = event.target.dataset?.drawer;
      if (key) open[event.target.open ? 'add' : 'delete'](key);
    }, true);
    main.addEventListener('click', event => {
      const trigger = event.target.closest?.('[data-action]');
      if (!trigger || trigger.disabled) return;
      const handlers = {
        'toggle-theme': () => actions.toggleTheme?.(),
        'choose-theme': () => { if (trigger.dataset.themeChoice !== activeTheme()) actions.toggleTheme?.(); },
        'open-help': () => actions.navigate?.('help'),
        'choose-session-mode': () => actions.navigate?.('session'),
        'export-data': () => actions.exportData?.(),
        'prompt-import': () => actions.promptImportData?.(),
        'open-goodreads-import': () => actions.openGoodreadsImport?.(),
        'open-kindle-import': () => actions.openKindleImport?.(),
        'delete-library': () => actions.confirmDeleteLibraryData?.(),
        'delete-account': () => actions.confirmDeleteAccount?.(),
        'clear-local-cache': () => actions.clearLocalCache?.(),
        'account-action': () => actions.accountAction?.(trigger.dataset.accountAction),
        'remove-device-data': () => actions.signOutAndRemoveDeviceData?.(),
        'send-verification': () => actions.sendVerification?.(),
        'refresh-email-status': () => actions.refreshEmailStatus?.(),
        'reset-password': () => actions.resetPassword?.(),
        'change-email': () => actions.changeEmail?.(pageDocument.getElementById('changeEmailInput')?.value),
        'backup-cloud': () => actions.backupToCloud?.(),
        'restore-cloud': () => actions.openCloudRestorePreview?.(),
        'merge-cloud': () => actions.openCloudMergePreview?.(),
        'toggle-sync': () => actions.toggleSync?.(trigger.dataset.syncEnabled === '1'),
        'toggle-weekly-digest': () => actions.toggleWeeklyDigest?.(trigger.dataset.weeklyDigest === '1'),
        'refresh-sync': () => actions.refreshSync?.(),
      };
      handlers[trigger.dataset.action]?.();
    });
    main.addEventListener('change', event => {
      if (event.target.matches?.('[data-action="import-file"]')) actions.importDataFromFile?.(event.target.files?.[0]);
    });
  }

  return renderSettingsPage;
}
