// Insights: the year's goal, its months, its best books, everything so far and what you did
// lately, on one page in the same bookcase as the Library. Markup only; insightsPage.js wires it.
import { Utils } from '../../utils.js';
import { LIBRIQ } from '../../data.js';
import { chartBarAttrs, chartDataTable, chartGroupAttrs } from '../../shared/chartTable.js';
import { knownCoverColor } from '../../shared/coverColor.js';
import { spineColors } from '../../shared/roomColor.js';
import { besideLastYear, howYouRead } from './howYouRead.js';
import { buildYearlyRecap, getRecapYears } from '../statistics/statisticsCalculations.js';

const MAX_SPOTS = 60; // on the goal's shelf; more than this and a phone can't show them apart
const A_FEW = 3; // finished books before one can be the most of anything
const PRESETS = [6, 12, 24, 52];

const esc = value => Utils.sanitize(value);
const number = value => Math.max(0, Math.round(Number(value) || 0)).toLocaleString('en-US');
const many = (n, word) => `${number(n)} ${word}${Number(n) === 1 ? '' : 's'}`;

export function goalSpots(finished, yearly) {
  const books = Math.min(finished, MAX_SPOTS);
  return { books, places: Math.max(0, Math.min(yearly, MAX_SPOTS) - books) };
}

function bestOf({ highestRatedBooks, longestBook, finishedCount }) {
  const best = highestRatedBooks.map(book => ({ book, why: [`Rated ${book.rating} out of 5`] }));
  if (!longestBook || finishedCount < 2) return best;
  const why = `Your longest, ${many(longestBook.pageCount, 'page')}`;
  const same = best.find(entry => entry.book === longestBook);
  if (same) same.why.push(why);
  else best.push({ book: longestBook, why: [why] });
  return best;
}

export function insightsModel({ books = [], stats, goals, streak, year, now = new Date() }) {
  const thisYear = now.getFullYear();
  const years = getRecapYears(books, thisYear);
  const shown = years.includes(year) ? year : thisYear;
  const recap = buildYearlyRecap(books, shown, { monthLabels: LIBRIQ.MONTHS });
  const yearly = Math.max(0, Number(goals?.yearly) || 0);
  const finished = recap.finishedCount;
  const due = Math.round(yearly * (now.getMonth() + 1) / 12);
  return {
    year: shown, years, thisYear, recap, stats, streak,
    month: shown === thisYear ? now.getMonth() : 11,
    goal: shown === thisYear ? { yearly, finished, left: Math.max(0, yearly - finished), behind: Math.max(0, due - finished) } : null,
    shelf: recap.finishedBooks,
    months: recap.months,
    best: bestOf(recap),
    beside: besideLastYear(books, shown, now),
    habits: howYouRead(books),
    everFinished: books.some(book => book?.status === LIBRIQ.STATUS.FINISHED),
    total: books.length,
    setAside: books.filter(book => book?.status === LIBRIQ.STATUS.DNF).length,
  };
}

const colors = book => {
  const { spine, title } = spineColors(knownCoverColor(book));
  return `--spine:${spine};--spine-ink:${title}`;
};

const edge = (name, note = '', id = '') => `
      <div class="shelf-top" aria-hidden="true"></div>
      <h2 class="shelf-edge"${id ? ` id="${id}"` : ''}><span><span class="shelf-name">${name}</span>${note ? `<span class="shelf-count">${note}</span>` : ''}</span></h2>`;

export function renderSelect(attrs, options, chosen) {
  return `<span class="ins-pick"><select class="ins-select" ${attrs}>${options.map(([value, text]) => `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select><span class="home-icon home-icon--chevron" aria-hidden="true"></span></span>`;
}

function renderHead({ year, years, recap }) {
  return `
    <header class="shelf-head ins-head">
      <div class="shelf-heading"><h1 class="shelf-title">Insights</h1></div>
      ${recap.finishedCount ? '<button class="shelf-arrange recap-share" type="button" data-action="share-recap-shelf">Share<span class="ins-wide">&nbsp;your shelf</span></button>' : ''}
      ${renderSelect('id="recapYearSelect" aria-label="Year"', years.map(option => [option, option]), year)}
    </header>`;
}

function renderGoalForm({ yearly }, year) {
  return `
      <form id="goalsForm" class="ins-goal-form">
        <label for="yearlyGoalInput">Books to read in ${year}</label>
        <div class="ins-stepper">
          <button class="home-step" type="button" data-action="step-goal" data-step="-1" aria-label="One book fewer"><span class="home-icon home-icon--minus" aria-hidden="true"></span></button>
          <input type="number" id="yearlyGoalInput" name="yearly" value="${yearly || 12}" min="1" max="365" step="1" required inputmode="numeric" />
          <button class="home-step" type="button" data-action="step-goal" data-step="1" aria-label="One book more"><span class="home-icon home-icon--plus" aria-hidden="true"></span></button>
        </div>
        <div class="ins-presets" role="group" aria-label="Common goals">${PRESETS.map(n => `<button type="button" data-action="set-goal-preset" data-goal-preset="${n}" aria-pressed="${n === yearly}">${n}</button>`).join('')}</div>
        <div class="ins-form-end"><button class="home-btn" type="submit">Save goal</button><button class="home-link" type="button" data-action="cancel-goal">Cancel</button></div>
      </form>`;
}

function renderGoal({ goal, year, shelf, recap, beside }, editing) {
  const finished = shelf.length;
  const set = goal && goal.yearly > 0;
  const spots = goalSpots(finished, set ? goal.yearly : 0);
  const pace = !set ? '' : !goal.left ? 'You reached your goal.' : !finished ? 'The first book you finish stands here.' : goal.behind ? `${many(goal.behind, 'book')} behind your pace.` : 'You’re right on track.';
  const percent = set ? Math.min(100, Math.round(finished / goal.yearly * 100)) : 0;
  const spines = shelf.slice(-MAX_SPOTS).map((book, i) => {
    const pages = Number(book.pageCount) || 300;
    return `<li class="ins-spine" style="${colors(book)};--grow:${Math.round(Math.min(620, Math.max(200, pages)))};--tall:${82 + (pages * 7 + String(book.title).length * 5) % 19}%;--i:${i}"><span>${esc(book.title)}</span></li>`;
  }).join('');
  return `
    <section class="shelf ins-goal" data-part="goal" aria-labelledby="insGoal">
      <div class="ins-goal-wall">
        <div class="ins-goal-words">
          <p class="ins-big">${set ? `${finished} of ${many(goal.yearly, 'book')}` : `${many(finished, 'book')} in ${year}`}</p>
          ${set ? `<div class="sr-only" role="progressbar" aria-label="Yearly reading goal" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"></div><p class="ins-soft">${pace}</p>` : ''}
          ${beside ? `<p class="ins-soft">${beside}</p>` : ''}
          ${recap.missingFinishDates ? `<p class="ins-soft">${many(recap.missingFinishDates, 'book')} ${recap.missingFinishDates === 1 ? 'has' : 'have'} no finish date, so the month is a guess.</p>` : ''}
          ${goal && !editing ? `<button class="home-link" type="button" data-action="edit-goal">${set ? 'Change goal' : 'Set a goal'}</button>` : ''}
          ${goal && editing ? renderGoalForm(goal, year) : ''}
        </div>
        <ul class="ins-row" aria-hidden="true">${spines}${'<li class="ins-place"></li>'.repeat(spots.places)}</ul>
      </div>
      ${edge(set ? `Your goal for ${year}` : `Finished in ${year}`, set ? (goal.left ? `${number(goal.left)} to go` : 'Done') : '', 'insGoal')}
    </section>`;
}

function renderMonths({ months, month, year, recap }, measure) {
  const most = { books: Math.max(5, ...months.map(m => m.books.length)), pages: Math.max(1, ...months.map(m => m.pages)) };
  const columns = months.map(({ books, pages }, i) => {
    const label = `${many(books.length, 'book')}, ${many(pages, 'page')} in ${LIBRIQ.MONTHS[i]}`;
    return `
          <div class="ins-month" data-tooltip="${label}" ${chartBarAttrs(label, i === month)}>
            ${books.length ? `<span class="ins-tally" data-of="books">${books.length}</span><span class="ins-tally" data-of="pages">${number(pages)}</span>` : ''}
            ${[...books].reverse().map(book => `<span class="ins-lying" style="${colors(book)};--books:${(1 / most.books).toFixed(4)};--pages:${((Number(book.pageCount) || 0) / most.pages).toFixed(4)}"><span>${esc(book.title)}</span></span>`).join('')}
          </div>`;
  }).join('');
  return `
    <section class="shelf ins-months" data-part="months" data-measure="${measure}" aria-labelledby="insMonths">
      <header class="ins-section-head">
        <h2 class="ins-title" id="insMonths">Month by month</h2>
        <div class="ins-measure" role="group" aria-label="Show">${[['books', 'Books'], ['pages', 'Pages']].map(([value, text]) => `<button type="button" data-action="set-measure" data-measure="${value}" aria-pressed="${measure === value}">${text}</button>`).join('')}</div>
      </header>
      <div class="ins-chart">
        ${recap.finishedCount ? '' : `<p class="ins-none">Finish a book and it lands on its month. <button class="home-link" type="button" data-action="open-search">Find a book</button></p>`}
        <div class="monthly-chart ins-stacks" ${chartGroupAttrs(`Books and pages per month, ${year}`)}>${columns}</div>
      </div>
      ${chartDataTable({ caption: `Books finished per month, ${year}`, valueHeader: 'Books', months: LIBRIQ.MONTHS, values: months.map(m => m.books.length) })}
      ${chartDataTable({ caption: `Pages read per month, ${year}`, valueHeader: 'Pages', months: LIBRIQ.MONTHS, values: months.map(m => m.pages), format: number })}
      <div class="shelf-top" aria-hidden="true"></div>
      <div class="shelf-edge ins-names" aria-hidden="true">${LIBRIQ.MONTHS.map((name, i) => `<span class="shelf-mark"${i === month ? ' data-now="true"' : ''}>${name[0]}<i>${name.slice(1)}</i></span>`).join('')}</div>
    </section>`;
}

const fact = (label, value, note = '') => `<div class="ins-fact"><dt>${label}</dt><dd>${value}${note ? `<small>${note}</small>` : ''}</dd></div>`;
const days = n => many(n, 'day');

function renderFacts({ recap, streak }) {
  const { finishedCount, topBucket } = recap;
  const busiest = Math.max(...recap.monthCounts);
  return `
    <dl class="ins-facts">
      ${finishedCount ? `
      ${fact('Pages read', number(recap.pagesRead), finishedCount > 1 ? `${number(recap.pagesRead / finishedCount)} a book` : '')}
      ${fact('Average rating', recap.avgRating || 'None yet', recap.ratedCount ? `${many(recap.ratedCount, 'book')} rated` : 'Rate a book in its details')}
      ${finishedCount >= A_FEW ? fact('Busiest month', recap.activeMonthLabel, many(busiest, 'book')) : ''}
      ${topBucket && finishedCount >= A_FEW ? fact('You read most', esc(topBucket.name), `${topBucket.count} of ${many(finishedCount, 'book')}`) : ''}` : ''}
      ${fact('Reading streak', streak?.current ? days(streak.current) : 'None yet', streak?.longest ? `Longest: ${days(streak.longest)}` : 'Update your page today to start one')}
    </dl>`;
}

function renderBest({ best, year }) {
  if (!best.length) return '';
  return `
    <section class="shelf shelf--covers ins-best" data-part="best" aria-labelledby="insBest">
      <ul class="home-spines shelf-row">${best.map(({ book, why }) => `
        <li><button class="shelf-book" type="button" data-action="show-book-details" data-book-id="${esc(book.id)}" aria-label="Details for ${esc(book.title)}">${Utils.buildCover(book, 'cover-md', { threeD: true })}</button>
          <div class="ins-beside"><p>${esc(book.title)}</p><p>${esc(book.author || 'Unknown author')}</p>${why.map(line => `<p>${line}</p>`).join('')}</div></li>`).join('')}</ul>
      ${edge(`The best of ${year}`, '', 'insBest')}
    </section>`;
}

// Each on its own slip of paper, with the numbers it comes from.
function renderHabits({ habits, everFinished }) {
  if (!everFinished && !habits.length) return '';
  const row = ({ name, value, shown, books }, most) => `<div><dt>${esc(name)}<small>${many(books, 'book')}</small></dt><dd>${shown}</dd><i aria-hidden="true" style="width:${Math.max(2, Math.round(value / most * 100))}%"></i></div>`;
  return `
    <section class="ins-habits" data-part="habits" aria-labelledby="insHabits">
      <h2 class="ins-title" id="insHabits">How you read</h2>
      ${habits.length ? `<p class="ins-soft">From every book in your library, not only this year’s.</p><ul data-count="${habits.length}">${habits.map(({ key, says, note, rows, most }) => `
        <li class="sheet" data-habit="${key}"><h3>${esc(says)}</h3>${rows.length ? `<dl>${rows.map(entry => row(entry, most)).join('')}</dl>` : ''}${note ? `<p>${esc(note)}</p>` : ''}</li>`).join('')}</ul>`
    : '<p class="ins-soft">Finish and rate a few more books, and this tells you what you like best and how long a book takes you.</p>'}
    </section>`;
}

function renderAllTime({ stats, streak, total, setAside }) {
  const rows = [
    ['Books in your library', number(total)], ['Reading now', number(stats.reading)], ['Want to read', number(stats.wishlist)],
    ['Finished', number(stats.finished)], ['Set aside', number(setAside)], ['Favorites', number(stats.favorites)],
    ['Pages read', number(stats.totalPages)], ['Average rating', stats.avgRating || 'None yet'], ['Longest streak', days(streak?.longest || 0)],
  ];
  const top = Math.max(1, ...stats.topGenres.map(([, count]) => count));
  return `
    <section class="ins-all" data-part="all" aria-labelledby="insAll">
      <h2 class="ins-title" id="insAll">Since you started</h2>
      <div class="ins-columns">
        <dl class="ins-list">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
        <div class="ins-genres">
          <h3>Genres in your library</h3>
          ${stats.topGenres.length ? `<ul>${stats.topGenres.map(([name, count]) => `<li><span>${esc(name)}</span><span>${many(count, 'book')}</span><i aria-hidden="true" style="width:${Math.round(count / top * 100)}%"></i></li>`).join('')}</ul>` : '<p class="ins-soft">Add books with genres and your mix shows here.</p>'}
        </div>
      </div>
    </section>`;
}

export function renderInsights(model, { editing = false, measure = 'books', activity = '' } = {}) {
  return `
    <div class="page bookcase insights" id="statsPage">
      ${renderHead(model)}
      ${renderGoal(model, editing)}
      ${renderMonths(model, measure)}
      ${renderFacts(model)}
      ${renderBest(model)}
      ${renderHabits(model)}
      ${renderAllTime(model)}
      ${activity}
    </div>`;
}
