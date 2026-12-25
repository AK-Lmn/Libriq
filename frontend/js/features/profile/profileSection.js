// Your profile, at the top of Settings: name, email, when you joined, and an editor for the
// name and bio. settingsPage.js draws it and passes it the page once.
import { resolveAccountDisplayName } from '../../accountDisplayName.js';
import { STORAGE_KEYS } from '../../shared/storageKeys.js';

const NAME_MAX = 40;
const BIO_MAX = 200;

function parseJoinDate(val) {
  if (!val) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return new Date(val);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      const num = Number(trimmed);
      return new Date(trimmed.length === 10 ? num * 1000 : num);
    }
    const parsed = new Date(trimmed);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  if (val instanceof Date && Number.isFinite(val.getTime())) return val;
  return null;
}

export function createProfileSection({ storage, utils, actions = {}, documentRoot } = {}) {
  const doc = () => documentRoot || globalThis.document;

  function joinedOn(profile, user) {
    const installed = globalThis.localStorage?.getItem(STORAGE_KEYS.INSTALLED) ?? null;
    const known = user?.metadata?.creationTime || user?.metadata?.createdAt || profile?.createdAt || profile?.joinDate
      || (user || profile?.name !== 'Reader' ? installed : null);
    const date = parseJoinDate(known) || (user ? parseJoinDate(installed) : null);
    if (date && !profile?.createdAt) storage.saveProfile?.({ createdAt: date.toISOString(), joinDate: date.toISOString() });
    return date ? `Joined ${date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}` : '';
  }

  function render() {
    const { sanitize } = utils;
    const profile = storage.getProfile?.() || {};
    const user = actions.getCurrentUser?.() || actions.getFirebaseState?.().user;
    const name = resolveAccountDisplayName(profile, user);
    // Settings redraws when a sync or backup finishes; an open editor keeps what is typed in it.
    const editor = doc()?.querySelector?.('.profile-editor[open]');
    const typed = editor && { name: editor.querySelector('#profileName')?.value ?? '', bio: editor.querySelector('#profileBio')?.value ?? '' };
    const bio = typed ? typed.bio : profile.bio || '';
    const facts = [user?.email, joinedOn(profile, user)].filter(Boolean);
    return `
      <section class="settings-profile" data-part="profile" aria-labelledby="settingsProfileName">
        <div class="profile-identity">
          ${user?.photoURL ? `<img class="profile-avatar" src="${sanitize(user.photoURL)}" alt="" referrerpolicy="no-referrer" />` : `<div class="profile-avatar profile-avatar--fallback" aria-hidden="true">${sanitize(name.slice(0, 1).toUpperCase())}</div>`}
          <div class="profile-copy">
            <h2 id="settingsProfileName">${sanitize(name)}</h2>
            ${facts.map(fact => `<p>${sanitize(fact)}</p>`).join('')}
            ${profile.bio ? `<p class="profile-bio">${sanitize(profile.bio)}</p>` : ''}
          </div>
        </div>
        <details class="profile-editor"${typed ? ' open' : ''}>
          <summary>Edit profile</summary>
          <form id="profileForm" data-action="save-profile">
            <label class="form-label" for="profileName">Display name</label>
            <input type="text" id="profileName" name="name" class="form-input" value="${sanitize(typed ? typed.name : name)}" placeholder="Your name" maxlength="${NAME_MAX}" autocomplete="nickname" />
            <label class="form-label" for="profileBio">Bio <span>(optional)</span></label>
            <textarea id="profileBio" name="bio" class="form-input form-textarea" placeholder="A few words about your reading life" maxlength="${BIO_MAX}" rows="3" aria-describedby="profileBioCounter">${sanitize(bio)}</textarea>
            <p class="profile-counter" id="profileBioCounter">${bio.length} / ${BIO_MAX}</p>
            <button type="submit" class="btn btn-primary">Save profile</button>
          </form>
        </details>
      </section>`;
  }

  const summary = () => doc()?.querySelector?.('.profile-editor summary');

  function bind(main) {
    main.addEventListener('input', event => {
      if (event.target.id !== 'profileBio') return;
      const counter = main.querySelector('#profileBioCounter');
      if (counter) counter.textContent = `${event.target.value.length} / ${BIO_MAX}`;
    });
    main.addEventListener('keydown', event => {
      const editor = event.key === 'Escape' && event.target.closest?.('.profile-editor[open]');
      if (!editor) return;
      event.preventDefault();
      editor.open = false;
      editor.querySelector('summary')?.focus();
    });
    main.addEventListener('submit', event => {
      if (event.target.id !== 'profileForm') return;
      event.preventDefault();
      const { profileName, profileBio } = event.target.elements;
      event.target.closest('.profile-editor').open = false;
      storage.saveProfile({ name: profileName.value, bio: profileBio.value }); // redraws Settings
      utils.toast('Profile saved', 'success');
      summary()?.focus();
    });
  }

  return { render, bind };
}
