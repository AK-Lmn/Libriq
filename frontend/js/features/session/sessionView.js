// Draws the signed-out page: the room before it is yours. Three books stand on the shelf, the
// one you pick comes forward, and the form keeps it. sessionPage.js listens.
import { MIN_PASSWORD_LENGTH } from '../../shared/passwordPolicy.js';
import { renderResult } from '../addBook/addBookView.js';
import { ringOffset } from '../dashboard/homeView.js';

// The first stands in front, the second to its right, the last to its left.
export const SHOWCASE = Object.freeze([
  { title: 'Circe', author: 'Madeline Miller' },
  { title: 'Dune', author: 'Frank Herbert' },
  { title: 'Project Hail Mary', author: 'Andy Weir' },
]);
const LONG_TITLE = 48;
const APP_URL = 'https://libriq.app';

const key = book => `${book?.title || ''}|${book?.author || ''}`.toLowerCase();

export function authCopy(mode, picked = null) {
  if (mode === 'reset') return { title: 'Reset your password', copy: 'We’ll email you a link.', submit: 'Sign in' };
  const signup = mode === 'signup';
  const submit = signup ? 'Create account' : 'Sign in';
  if (picked?.title) {
    return {
      title: `Keep ${picked.title.length > LONG_TITLE ? 'this book' : picked.title} on your shelf`,
      copy: `${signup ? 'Make an account' : 'Sign in'} and it’s there when you open LibriQ.`,
      submit,
    };
  }
  return signup
    ? { title: 'A shelf for every book you read', copy: 'Make an account to keep yours on your phone and your computer.', submit }
    : { title: 'Welcome back', copy: 'Your books are where you left them.', submit };
}

// A book already on the shelf comes forward. Any other takes the front one's place.
export function bringForward(ring, front, book) {
  const at = ring.findIndex(other => key(other) === key(book));
  if (at >= 0) return { ring, front: at };
  return { ring: ring.map((other, i) => (i === front ? book : other)), front };
}

export function renderStageBooks(ring, front, picked, utils) {
  const esc = utils.sanitize;
  return ring.map((book, i) => {
    const offset = ringOffset(i, front, ring.length);
    const name = book.author ? `${book.title} by ${book.author}` : book.title;
    return `<button class="home-book" type="button" data-place="${offset ? 'side' : 'front'}" data-index="${i}" style="--o:${offset}" aria-label="${esc(name)}" aria-pressed="${picked && !offset}">${utils.buildCover(book, 'cover-xl', { threeD: true })}</button>`;
  }).join('');
}

export const shelfLabel = picked => (picked ? 'Want to read' : 'Pick your next book');

export function renderFound(books, utils) {
  return books.map((book, i) => `
    <li class="search-result-item" data-index="${i}">
      ${renderResult(book, { utils, button: `<button class="add-quiet session-demo-save-btn" type="button" aria-label="Pick ${utils.sanitize(book.title)}">Pick</button>` })}
    </li>`).join('');
}

const field = (id, label, attrs, note = '') => `
  <div class="session-field">
    <label for="${id}">${label}</label>
    <input id="${id}" ${attrs}>${note}
  </div>`;

const renderNotice = () => `
  <div class="session-inapp">
    <p>Google sign in doesn’t work inside this app. Use your email here, or open LibriQ in your browser.</p>
    <a class="home-link session-inapp-link" href="${APP_URL}" target="_blank" rel="noopener noreferrer">Open in Safari / Chrome</a>
  </div>`;

const renderForm = inAppBrowser => `
  ${inAppBrowser ? renderNotice() : `
  <div id="sessionGoogle">
    <button class="home-btn" id="googleSignInBtn" type="button">Continue with Google</button>
    <p class="session-or">or use your email</p>
  </div>`}
  <form class="session-form" id="emailAuthForm" aria-labelledby="sessionAuthTitle" novalidate>
    <p class="session-message" id="sessionAuthError" role="alert" hidden></p>
    <p class="session-message" id="sessionAuthStatus" role="status" hidden></p>
    <div id="sessionResetMode" hidden>
      <div class="session-paper">${field('sessionResetEmailInput', 'Email', 'type="email" autocomplete="email"')}</div>
      <button class="home-btn" id="sessionResetSubmit" type="button"><span>Email me a link</span></button>
      <button class="home-link" id="sessionResetBackBtn" type="button">Back to sign in</button>
    </div>
    <div id="sessionSigninMode">
      <div class="session-paper">
        ${field('sessionEmailInput', 'Email', 'type="email" autocomplete="email" required')}
        ${field('sessionPasswordInput', 'Password', 'type="password" autocomplete="current-password" required', `
        <p class="session-field-help" id="sessionPasswordHelp" hidden>At least ${MIN_PASSWORD_LENGTH} characters.</p>`)}
      </div>
      <button class="${inAppBrowser ? 'home-btn' : 'add-quiet'} session-submit" id="emailAuthSubmit" type="submit"><span>Sign in</span></button>
      <button class="home-link" id="forgotPasswordLink" type="button">Forgot your password?</button>
    </div>
  </form>`;

const renderAccount = name => `
  <button class="home-btn" id="googleContinueBtn" type="button">Continue as ${name}</button>
  <button class="home-link" id="switchAccountBtn" type="button">Use another account</button>`;

const FACTS = [
  ['Bring your books', 'Import your Goodreads library and Kindle highlights. You see a preview before anything is saved.'],
  ['Only you can see it', 'No ads, no feed, no public profile.'],
  ['Phone and computer', 'Your books stay in step, and open without internet too.'],
];

// The public pages. Search engines index this screen once the app has drawn it, so it has to
// say what LibriQ is and link to them, like the static copy in index.html.
const GUIDES = [
  ['./goodreads-import.html', 'Import from Goodreads'],
  ['./kindle-highlights.html', 'Bring in Kindle highlights'],
  ['./reading-goals-tracker.html', 'Reading goals and streaks'],
  ['./goodreads-alternative.html', 'LibriQ or Goodreads?'],
  ['./private-reading-tracker.html', 'What stays private'],
];

const DIALOG = `
  <div class="session-fallback-modal" id="sessionFallbackModal" role="dialog" aria-modal="true" aria-labelledby="sessionFallbackTitle" aria-describedby="sessionFallbackCopy" hidden>
    <div class="session-fallback-card">
      <button class="session-fallback-close" id="sessionFallbackClose" type="button" aria-label="Back to sign in" data-dialog-initial-focus><span class="home-icon home-icon--close" aria-hidden="true"></span></button>
      <h2 id="sessionFallbackTitle"></h2>
      <p id="sessionFallbackCopy"></p>
      <button class="home-btn" id="authRetryBtn" type="button">Try again</button>
      <button class="home-link" id="fallbackOfflineBtn" type="button">Continue offline</button>
    </div>
  </div>`;

// What stands in the form's place: the form itself, an account that is already signed in,
// a note that accounts can't be reached, or nothing while we check.
export function renderSession({ form, accountName = '', unavailable = false, inAppBrowser = false, ring, front, picked, utils }) {
  const words = accountName ? { title: 'Welcome back', copy: 'You’re signed in on this device.' }
    : unavailable ? { title: 'Sign in isn’t working right now', copy: 'LibriQ can’t reach the account service. Try again in a moment.' }
      : form ? { title: '', copy: '' }
        : { title: 'One moment', copy: 'Checking whether you’re signed in.' };
  return `
    <div class="session-page">
      <div class="session-room">
        <header class="session-top">
          <a class="session-name" href="./">LibriQ</a>
          ${form ? '<button class="home-link" id="sessionModeSwitch" type="button"></button>' : ''}
        </header>
        <div class="session-now">
          <div class="home-stage" id="sessionStage" role="group" aria-labelledby="sessionShelfName">${renderStageBooks(ring, front, picked, utils)}</div>
          <div class="session-shelf"><div><span id="sessionShelfName">${shelfLabel(picked)}</span><button class="home-link" id="sessionFindLink" type="button">Find another</button></div></div>
        </div>
        <section class="session-door" aria-labelledby="sessionAuthTitle">
          <div class="session-heading" aria-live="polite">
            <h1 id="sessionAuthTitle" tabindex="-1">${words.title}</h1>
            <p id="sessionAuthCopy">${words.copy}</p>
          </div>
          ${accountName ? renderAccount(utils.sanitize(accountName)) : unavailable ? '<button class="home-btn" id="sessionServiceRetryBtn" type="button">Try again</button>' : form ? renderForm(inAppBrowser) : ''}
          <p class="session-legal">By continuing you agree to the <a href="./terms.html">Terms</a> and the <a href="./privacy.html">Privacy Policy</a>.</p>
        </section>
        <div class="session-more">
          <section class="session-finds" id="sessionFinds" aria-labelledby="sessionFindsTitle">
            <h2 id="sessionFindsTitle">Find a book</h2>
            <div class="search-input-wrap">
              <span class="home-icon home-icon--search" aria-hidden="true"></span>
              <input class="search-input" id="sessionDemoInput" type="text" enterkeyhint="search" aria-label="Title, author, or ISBN" placeholder="Title, author, or ISBN" autocomplete="off">
              <button class="add-clear" id="sessionDemoClear" type="button" aria-label="Clear search" hidden><span class="home-icon home-icon--close" aria-hidden="true"></span></button>
            </div>
            <p class="session-find-status" id="sessionDemoStatus" role="status"></p>
            <ul class="add-results" id="sessionDemoResults" hidden></ul>
          </section>
          <div class="session-facts">${FACTS.map(([title, text]) => `<section><h2>${title}</h2><p>${text}</p></section>`).join('')}</div>
          <nav class="session-guides" aria-labelledby="sessionGuidesTitle">
            <h2 id="sessionGuidesTitle">More about this private reading tracker</h2>
            <ul>${GUIDES.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('')}</ul>
          </nav>
        </div>
      </div>
      ${DIALOG}
    </div>`;
}

// index.html ships this same markup, so the first paint is the finished screen.
export function renderBoot(utils, status = 'Opening LibriQ') {
  return `
    <div class="session-page session-page--boot">
      <section class="session-boot" aria-labelledby="sessionBootTitle" aria-busy="true">
        <p class="session-top"><span class="session-name">LibriQ</span></p>
        <div class="session-now">
          <div class="home-stage" aria-hidden="true"><i class="boot-mark"></i><div class="home-book" data-place="front" style="--o:0">${utils.buildCover(SHOWCASE[0], 'cover-xl', { threeD: true })}</div></div>
          <div class="session-shelf"><div><span id="sessionBootTitle" role="status">${status}</span></div></div>
        </div>
      </section>
    </div>`;
}
