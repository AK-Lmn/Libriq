// Draws Settings: you, and a chest of drawers. A closed drawer says how things stand; inside is a
// sheet of paper with the choices. Markup only; settingsPage.js brings it to life.
const row = (title, words, control = '', className = '') => `
          <div class="sheet-row${className ? ` ${className}` : ''}"><div class="sheet-words"><h3>${title}</h3>${[].concat(words).filter(Boolean).map(line => (line.startsWith('<') ? line : `<p>${line}</p>`)).join('')}</div>${control}</div>`;
const button = (action, label, attrs = '', className = '') => `<button class="sheet-btn${className}" type="button" data-action="${action}"${attrs ? ` ${attrs}` : ''}>${label}</button>`;
const buttons = (...list) => `<div class="sheet-buttons">${list.join('')}</div>`;

// `theme`, `account`, `sync`, `backup`, `file`, `books`, `version` and `open` (the drawers pulled out).
export function renderSettings({ profile, esc, date, ...model }) {
  const drawer = (key, name, value, body) => `
        <details class="drawer drawer--${key}" data-drawer="${key}"${model.open.has(key) ? ' open' : ''}>
          <summary><h2 class="drawer-name">${name}</h2><i class="drawer-knob" aria-hidden="true"></i><span class="drawer-value">${esc(value)}</span></summary>
          <div class="drawer-in"><div class="sheet">${body}
          </div></div>
        </details>`;
  return `
    <div class="page bookcase settings-page" id="settingsPage">
      <header class="shelf-head"><div class="shelf-heading"><h1 class="shelf-title">Settings</h1></div></header>
      <div class="settings-room">
        <div class="settings-you">
          ${profile}
          <button class="settings-help" type="button" data-action="open-help">Help<span class="home-icon home-icon--chevron" aria-hidden="true"></span></button>
        </div>
        <div class="chest">
          ${drawer('look', 'Look', model.theme === 'dark' ? 'Dark' : 'Light', renderLook(model))}
          ${drawer('account', 'Account', accountValue(model.account), renderAccount(model, esc))}
          ${drawer('sync', 'Sync and backup', syncValue(model.sync), renderSync(model, esc, date) + renderBackup(model, esc, date))}
          ${drawer('data', 'Import and export', '', renderFiles(model, esc, date))}
          ${drawer('privacy', 'Privacy', '', renderPrivacy())}
          ${drawer('about', 'About LibriQ', `v${model.version}`, renderAbout())}
          ${drawer('danger', 'Delete my data', '', renderDanger())}
        </div>
      </div>
    </div>`;
}

const SPINES = [[7, 24], [10, 30], [6, 21], [9, 27], [8, 32], [11, 25]];
const renderLook = ({ theme }) => `
          <div class="looks" role="group" aria-label="Theme">${[['dark', 'Dark'], ['light', 'Light']].map(([value, label]) => `
            <button class="look look--${value}" type="button" data-action="choose-theme" data-theme-choice="${value}" aria-pressed="${theme === value}">
              <span class="look-room" aria-hidden="true">${SPINES.map(([w, h]) => `<i style="width:${w}px;height:${h}px"></i>`).join('')}</span>
              <span class="look-name">${label}</span>
            </button>`).join('')}
          </div>
          <p class="sheet-note">The wall takes its color from the book you are reading. If your device is set to reduce motion, LibriQ keeps still.</p>`;

function accountValue({ state, unverified }) {
  if (state === 'signedOut') return 'Signed out';
  return unverified ? 'Verify your email' : '';
}

function renderAccount({ account, digest, sync }, esc) {
  if (account.state === 'loading') return row('Account', 'Loading account status…');
  if (account.state === 'missing') return row('Account', 'Accounts are not available in this version.');
  if (account.state === 'signedOut') return row('Account', 'Sign in to your LibriQ account.', button('account-action', 'Sign in', 'id="accountActionBtn" data-account-action="signin"'));
  const { email, google, password, unverified } = account;
  return [
    row('Signed in', [email ? esc(email) : '', google ? 'Signed in with Google, which looks after your email and password.' : '']),
    unverified ? row('Verify your email', ['<p id="emailVerificationNotice">We send a link to your address. Open it, then come back here.</p>'],
      buttons(button('send-verification', 'Send the link', 'id="sendVerificationEmailBtn"'), button('refresh-email-status', 'I’ve verified it', 'id="refreshEmailStatusBtn"', ' sheet-btn--quiet'))) : '',
    password ? row('Password', 'We email you a link to choose a new one.', button('reset-password', 'Reset password', 'id="resetPasswordBtn"', ' sheet-btn--quiet')) : '',
    password ? row('Email address', 'We send a link to the new address to confirm it.', `<div class="sheet-field"><input id="changeEmailInput" type="email" aria-label="New email address" autocomplete="email" value="${esc(email)}" placeholder="New email address" />${button('change-email', 'Change email', 'id="changeEmailBtn"', ' sheet-btn--quiet')}</div>`) : '',
    email ? row('Weekly reading email', [`A short summary every Monday, sent to ${esc(email)}: books finished, your streak and your goal.`, digest.enabled && !sync.enabled ? 'It needs sync, which is off. Turn it on under Sync and backup.' : ''],
      button('toggle-weekly-digest', digest.enabled ? 'Turn off weekly email' : 'Turn on weekly email', `data-weekly-digest="${digest.enabled ? '1' : '0'}"${digest.loaded ? '' : ' disabled'}`, ' sheet-btn--quiet'), 'sheet-row--digest') : '',
    row('Offline use', 'Keep using LibriQ on this device without a connection.', button('choose-session-mode', 'Choose', 'aria-label="Choose offline use"', ' sheet-btn--quiet')),
    row('Sign out', 'Your books stay in your account.', button('account-action', 'Sign out', 'id="accountActionBtn" data-account-action="signout"', ' sheet-btn--quiet')),
    row('On a shared device?', 'Sign out and delete your books, notes and covers from this device. Your cloud library stays.', button('remove-device-data', 'Sign out and remove', '', ' sheet-btn--quiet')),
  ].join('');
}

function syncValue({ state, enabled, pending, error }) {
  if (state !== 'ready') return '';
  if (error) return 'Needs attention';
  return enabled ? (pending ? 'Waiting to sync' : 'On') : 'Off';
}

export function syncWords({ enabled, pending, offline, signedIn = true }) {
  if (offline) return 'Offline mode: books stay on this device.';
  if (!signedIn) return 'Sign in to keep your devices together.';
  if (!enabled) return 'Sync is off. Changes stay on this device.';
  return pending ? 'Saved here. It syncs when you are back online.' : 'Your books are the same on every device you sign in to.';
}

function renderSync({ sync }, esc, date) {
  if (sync.state === 'loading') return row('Sync', 'Checking…');
  if (sync.state === 'missing') return row('Sync', 'Sync is not available right now.');
  const last = sync.pending && sync.pendingSince ? `Saved here ${date(sync.pendingSince)}` : sync.lastSyncedAt ? `Last synced: ${date(sync.lastSyncedAt)}` : 'Last synced: Not yet';
  return `
          <div id="settingsSyncCard">${row('Sync', [
    `<p id="syncStatusText">${esc(syncWords(sync))}</p>`,
    `<p id="syncLastSyncedText">${esc(last)}</p>`,
    sync.error ? `<p id="syncErrorText">Sync needs attention: ${esc(sync.error)}</p>` : '',
  ], buttons(
    button('toggle-sync', sync.enabled ? 'Turn off sync' : 'Turn on sync', `${sync.signedIn && !sync.offline ? '' : 'disabled '}id="syncToggleBtn" data-sync-enabled="${sync.enabled ? '1' : '0'}"`, sync.enabled ? ' sheet-btn--quiet' : ''),
    button('refresh-sync', 'Check again', 'id="syncRefreshStatusBtn"', ' sheet-btn--quiet'),
  ))}
          </div>`;
}

function renderBackup({ backup, sync }, esc, date) {
  const details = sync.state === 'ready' ? `
          <details class="sheet-more"><summary>Technical details</summary>
            <dl class="sheet-facts">${sync.details.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
            <p>Clearing the local cache removes the library saved on this device. The one in your account stays.</p>
            ${button('clear-local-cache', 'Clear local cache', '', ' sheet-btn--quiet')}
          </details>` : '';
  if (backup.state === 'loading') return row('Backup', 'Checking…');
  if (backup.state === 'missing') return row('Backup', 'Cloud backup is unavailable right now.');
  if (backup.state === 'signedOut') return row('Backup', 'Sign in to keep a copy in the cloud.') + details;
  return `
          <div id="settingsCloudBackupCard">${row('Backup', [
    'A spare copy of your library in the cloud, in case you need to go back.',
    `<p id="cloudBackupStatusText">${esc(backup.message)}</p>`,
    `<p id="cloudBackupLastSavedText">${esc(backup.lastSaved)}</p>`,
    backup.count == null ? '' : `The copy has ${esc(backup.count)} ${Number(backup.count) === 1 ? 'book' : 'books'}.`,
  ], button('backup-cloud', 'Back up now', 'id="cloudBackupSaveBtn"'))}
          ${row('Use the copy', 'Restore puts it in place of what is on this device. Merge only adds the books missing here. You see a preview before anything changes.', buttons(button('restore-cloud', 'Restore', 'id="cloudBackupRestoreBtn"', ' sheet-btn--quiet'), button('merge-cloud', 'Merge', 'id="cloudBackupMergeBtn"', ' sheet-btn--quiet')))}
          </div>${details}`;
}

const renderFiles = ({ file }, esc, date) => [
  row('Goodreads', 'Bring your books, ratings and shelves from a Goodreads export.', button('open-goodreads-import', 'Import from Goodreads', '', ' sheet-btn--quiet')),
  row('Kindle', 'Bring your highlights and notes from the My Clippings file.', button('open-kindle-import', 'Import from Kindle', '', ' sheet-btn--quiet')),
  row('Your library as a file', ['Save everything to a file you keep, or load one back. You see a preview before anything changes.', file.last ? `Last saved ${esc(date(file.last))}` : ''], buttons(button('export-data', 'Save a file'), button('prompt-import', 'Load a file', '', ' sheet-btn--quiet'))),
  '<input id="importLibraryInput" type="file" accept="application/json,.json" aria-label="LibriQ library file" hidden data-action="import-file" />',
].join('');

const renderPrivacy = () => [
  row('Only you can see your library', 'There is no public profile, no feed and no ads.'),
  row('Where it is kept', 'On this device, so it opens without a connection, and in your account when sync or backup is on. Notes and quotes are included.'),
  row('Why there is an account', 'LibriQ requires an account. It keeps your library yours when you change devices.'),
  row('What we count', 'Page visits, without cookies, through Vercel Web Analytics. Nothing that identifies you or your books.'),
  '<p class="sheet-links"><a href="./privacy.html">Privacy Policy</a><a href="./terms.html">Terms of Service</a></p>',
].join('');

const renderAbout = () => [
  row('Put it on your home screen', 'In your browser’s menu, choose Install app or Add to Home Screen.'),
  row('Where the book details come from', '<p><a href="https://openlibrary.org" target="_blank" rel="noopener noreferrer">Open Library</a>, <a href="https://books.google.com" target="_blank" rel="noopener noreferrer">Google Books</a> and Project Gutenberg.</p>'),
  row('Talk to us', '<p><a href="mailto:support@libriq.app">support@libriq.app</a></p>'),
].join('');

const renderDanger = () => [
  '<p class="sheet-note">Neither of these can be undone. Save a file of your library first if you might want it back.</p>',
  row('Delete your library', 'Your books, notes, progress and cloud backup. Your account stays.', button('delete-library', 'Delete library', '', ' sheet-btn--danger')),
  row('Delete your account', 'Your library and your sign-in.', button('delete-account', 'Delete account', '', ' sheet-btn--danger')),
].join('');
