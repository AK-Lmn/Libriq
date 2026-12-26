// The wall between Home's two shelves: how your reading is going, written straight on it.
// A new account sees its first steps there instead. Pure functions, like homeView.js.
import { Utils } from '../../utils.js';

const esc = value => Utils.sanitize(value);
const count = value => Math.max(0, Math.floor(Number(value) || 0));

// Only what someone did with a book; backups and refreshed metadata stay in the list on Insights.
const LATELY = {
  progress_updated: (title, payload) => (payload.currentPage ? `Page ${count(payload.currentPage)} of ${title}` : `Read ${title}`),
  book_finished: title => `Finished ${title}`,
  book_added: title => `Added ${title}`,
  manual_book_added: title => `Added ${title}`,
  rating_updated: (title, payload) => (payload.rating ? `Rated ${title} ${payload.rating}/5` : `Rated ${title}`),
  favorite_added: title => `Added ${title} to favorites`,
  note_saved: title => `Wrote a note on ${title}`,
  quote_saved: title => `Saved a quote from ${title}`,
};

function latelyFrom(activity) {
  const items = [];
  const when = event => new Date(event.timestamp || event.createdAt || 0).getTime() || 0;
  let last = null;
  for (const event of [...(activity || [])].sort((a, b) => when(b) - when(a))) {
    if (!LATELY[event?.type] || !event.bookTitle) continue;
    // Five page updates in one evening are one line.
    if (last?.type === event.type && last.bookTitle === event.bookTitle) continue;
    last = event;
    items.push({ text: LATELY[event.type](event.bookTitle, event.payload || {}), when: Utils.timeAgo(event.timestamp || event.createdAt) });
    if (items.length === 3) break;
  }
  return items;
}

export function homeWall({ total = 0, stats, goals, streak, activity, onboarding } = {}) {
  const started = count(stats?.reading) + count(stats?.finished) > 0;
  const steps = [
    total > 0 && !started
      ? { text: 'Start a book you’ve saved', route: 'wishlist', done: false }
      : { text: 'Add what you’re reading', action: 'open-search', done: total > 0 },
    { text: 'Set a goal for the year', route: 'goals', done: Boolean(onboarding?.goalSet) },
    { text: 'Bring in Goodreads or Kindle', route: 'settings', done: Boolean(onboarding?.imported) },
  ];
  if (!onboarding?.dismissed && total < 3 && steps.some(step => !step.done)) return { kind: 'steps', steps };
  if (!total) return null;
  const genres = (stats?.readGenres || []).map(([name]) => name).filter(Boolean).slice(0, 3);
  return {
    kind: 'facts',
    goal: { finished: count(stats?.finishedThisYear), yearly: count(goals?.yearly) },
    streak: { current: count(streak?.current), longest: count(streak?.longest) },
    genres,
    lately: latelyFrom(activity),
  };
}

const days = n => `${n} ${n === 1 ? 'day' : 'days'}`;

function fact(name, route, label, body) {
  return `<div class="home-fact home-fact--${name}">
      <h2 class="home-fact-label"><button type="button" data-action="navigate" data-route="${route}">${label}</button></h2>
      ${body}
    </div>`;
}

const value = text => `<p class="home-fact-value">${text}</p>`;
const note = text => `<p class="home-fact-note">${text}</p>`;

function renderFacts({ goal, streak, genres, lately }) {
  const left = goal.yearly - goal.finished;
  const pct = goal.yearly ? Math.min(100, Math.round((goal.finished / goal.yearly) * 100)) : 0;
  return `<section class="home-wall home-facts" aria-label="Your reading">
    ${fact('goal', 'goals', 'Reading goal', goal.yearly
    ? `${value(`${goal.finished} of ${goal.yearly}`)}
      <div class="home-progress" role="progressbar" aria-label="Reading goal" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
      ${note(left > 0 ? `${left} to go this year` : 'You reached it')}`
    : `${value('Not set')}${note('Pick how many books to read this year')}`)}
    ${fact('streak', 'stats', 'Reading streak', streak.current
    ? value(days(streak.current)) + (streak.longest > streak.current ? note(`Longest: ${days(streak.longest)}`) : note('Your longest so far'))
    : value('None yet') + note('Update your page today to start one'))}
    ${genres.length ? fact('genres', 'stats', 'You read most', value(esc(genres[0])) + (genres.length > 1 ? note(`Then ${genres.slice(1).map(esc).join(' and ')}`) : '')) : ''}
    ${lately.length ? fact('lately', 'activity', 'Lately', `<ul class="home-lately">${lately.map(item => `<li><span>${esc(item.text)}</span> <span>${esc(item.when)}</span></li>`).join('')}</ul>`) : ''}
  </section>`;
}

function renderSteps({ steps }) {
  return `<section class="home-wall home-steps" aria-labelledby="homeStepsTitle">
    <div class="home-shelf-head">
      <h2 class="home-shelf-title" id="homeStepsTitle">Getting started</h2>
      <button class="home-link home-link--plain" type="button" data-action="dismiss-onboarding" aria-label="Hide getting started">Hide</button>
    </div>
    <ol>${steps.map((step, i) => `<li class="home-step-item" data-done="${step.done}">
      <button type="button" data-action="${step.action || 'navigate'}"${step.route ? ` data-route="${step.route}"` : ''}>
        <span class="home-step-mark" aria-hidden="true">${step.done ? '<span class="home-icon home-icon--done"></span>' : i + 1}</span>
        <span>${step.text}${step.done ? '<span class="sr-only"> (done)</span>' : ''}</span>
      </button></li>`).join('')}</ol>
  </section>`;
}

export function renderWall(wall) {
  if (!wall) return '';
  return wall.kind === 'steps' ? renderSteps(wall) : renderFacts(wall);
}
