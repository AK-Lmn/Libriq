import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bookcaseModel, renderBookcase } from '../frontend/js/features/library/bookcaseView.js';
import { createProfileSection } from '../frontend/js/features/profile/profileSection.js';

const utils = { sanitize: v => String(v ?? '').replaceAll('<', '&lt;'), toast() {} };

test('the menu has five places, with the shelves and quotes under the library', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  const nav = html.slice(html.indexOf('<nav class="sidebar-nav"'), html.indexOf('</nav>', html.indexOf('<nav class="sidebar-nav"')));
  const [top, sub] = [nav.replace(/<ul class="nav-sub"[\s\S]*?<\/ul>/, ''), /<ul class="nav-sub"[\s\S]*?<\/ul>/.exec(nav)[0]];
  const pages = part => [...part.matchAll(/data-page="(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(pages(top), ['dashboard', 'library', 'stats', 'recommendations', 'settings']);
  assert.deepEqual(pages(sub), ['reading', 'wishlist', 'finished', 'favorites', 'quotes']);
  for (const id of ['badge-library', 'badge-reading', 'badge-wishlist', 'badge-finished']) assert.ok(nav.includes(`id="${id}"`), id);
});

test('quotes have a drawer under the shelves, with how many are in it', () => {
  const arrangement = { by: 'status', show: 'spines', sort: 'added' };
  const book = quotes => ({ id: 'a', title: 'Dune', author: 'F', status: 'reading', quotes });
  const draw = (books, state) => renderBookcase(bookcaseModel(books, arrangement, state));
  assert.match(draw([book([{ id: 'q', text: 'Fear is the mind-killer.' }])]), /data-action="open-quotes"[\s\S]*Quotes[\s\S]*1 saved/);
  assert.match(draw([book([])]), /data-action="open-quotes"[\s\S]*None yet/);
  assert.doesNotMatch(draw([book([])], { open: 'reading' }), /open-quotes/);
});

function profile({ user, saved = [], editor = null, stored = { name: 'Reader', bio: '' } } = {}) {
  return createProfileSection({
    storage: { getProfile: () => stored, saveProfile: value => saved.push(value) },
    utils, actions: { getCurrentUser: () => user },
    documentRoot: { querySelector: selector => (selector.startsWith('.profile-editor[open]') ? editor : null) },
  });
}

test('the profile is a part of Settings: who you are, when you joined, and an editor', () => {
  const html = profile({ user: { displayName: 'Ana', email: 'ana@example.test', metadata: { creationTime: '2025-06-17T12:00:00Z' } } }).render();
  assert.match(html, /data-part="profile"/);
  assert.match(html, /<h2[^>]*>Ana<\/h2>/);
  assert.match(html, /ana@example\.test/);
  assert.match(html, /Joined June 17, 2025/);
  assert.match(html, /id="profileName"[^>]*value="Ana"[^>]*maxlength="40"/);
  assert.match(html, /id="profileBio"[^>]*maxlength="200"/);
  assert.match(html, /0 \/ 200/);
});

test('a redraw behind you keeps the editor open with what you typed', () => {
  const editor = { querySelector: selector => ({ value: selector === '#profileName' ? 'Half a na' : 'Half <a bio' }) };
  const html = profile({ user: { displayName: 'Ana' }, editor }).render();
  assert.match(html, /<details class="profile-editor" open>/);
  assert.match(html, /value="Half a na"/);
  assert.match(html, /Half &lt;a bio<\/textarea>/);
});

test('the join date is kept the first time it is known', () => {
  const saved = [];
  profile({ saved, user: { displayName: 'Ana', metadata: { creationTime: '1750161600000' } } }).render();
  assert.equal(saved.length, 1);
  assert.match(saved[0].createdAt, /^2025-06-17/);
});

test('on a phone the logo leads the top of the wall, and Discover and search follow it', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  const bar = html.slice(html.indexOf('<header class="mobile-topbar"'), html.indexOf('</header>'));
  const order = ['mobile-logo', 'data-page="recommendations"', 'id="mobileSearchBtn"'].map(part => bar.indexOf(part));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], order.join());
  assert.doesNotMatch(html, /mobileMenuBtn|sidebarOverlay/, 'no second menu behind a button');
});
