// Wires the Insights page: the year, the goal, books or pages, sharing the shelf and the log.
import { chosenGoal } from '../../shared/chosenGoal.js';
import { openShelfShare } from '../../shared/shelfShare.js';
import { ProductEvents } from '../../shared/productEvents.js';
import { createActivityLog } from '../activity/activityLog.js';
import { insightsModel, renderInsights } from './insightsView.js';

const YEAR_KEY = 'libriq_stats_recap_year';

export function createInsightsPage({ storage, utils, actions = {}, documentRoot, session = globalThis.sessionStorage }) {
  if (!storage || !utils) throw new TypeError('createInsightsPage requires storage and utils.');
  const doc = documentRoot || globalThis.document;
  const log = createActivityLog({ storage, utils, session });
  let state = { editing: false, measure: 'books' };
  let model = null;
  let boundMain = null;

  const find = selector => doc.getElementById('statsPage')?.querySelector(selector);

  function draw(focus) {
    const main = doc.getElementById('mainContent');
    if (!main) return;
    // What was typed into the goal outlives a redraw behind it.
    const typed = state.editing ? find('#yearlyGoalInput')?.value : undefined;
    model = insightsModel({
      books: storage.getBooks(), stats: storage.getStats(), goals: chosenGoal(storage.getGoals(), storage.getOnboarding?.()), streak: storage.getStreak(),
      year: Number.parseInt(session?.getItem?.(YEAR_KEY) || '', 10),
    });
    main.innerHTML = renderInsights(model, { ...state, activity: log.render() });
    const input = find('#yearlyGoalInput');
    if (input && typed !== undefined) { input.value = typed; markPreset(input); }
    if (focus) find(focus)?.focus();
    bind(main);
  }

  function markPreset(input) {
    input.form?.querySelectorAll('[data-goal-preset]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.goalPreset) === Number(input.value))));
  }

  function setGoal(value) {
    const input = find('#yearlyGoalInput');
    if (!input) return;
    input.value = Math.min(365, Math.max(1, value));
    markPreset(input);
  }

  function setEditing(editing) {
    state = { ...state, editing };
    draw(editing ? '#yearlyGoalInput' : '[data-action="edit-goal"]');
  }

  const clicks = {
    'edit-goal': () => setEditing(true),
    'cancel-goal': () => setEditing(false),
    'step-goal': button => setGoal((Number(find('#yearlyGoalInput')?.value) || 0) + Number(button.dataset.step)),
    'set-goal-preset': button => setGoal(Number(button.dataset.goalPreset)),
    'set-measure': button => {
      // The books stay where they are and only change thickness.
      const { measure } = button.dataset;
      state = { ...state, measure };
      button.closest('[data-part="months"]').dataset.measure = measure;
      button.parentElement.querySelectorAll('button').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    },
    'share-recap-shelf': button => openShelfShare({ books: model.recap.finishedBooks, year: model.year, pages: model.recap.pagesRead, trigger: button, doc }),
    'show-book-details': button => actions.showBookDetails?.(button.dataset.bookId),
    'show-all-activity': () => { log.showAll(); draw('#insLog'); },
    'open-search': () => actions.openSearch?.(),
  };

  function bind(main) {
    if (boundMain === main) return;
    boundMain = main;
    // #mainContent is shared with every page: only answer for this one.
    const mine = event => event.target.closest?.('#statsPage');
    main.addEventListener('click', event => {
      const button = mine(event) && event.target.closest('[data-action]');
      if (button) clicks[button.dataset.action]?.(button);
    });
    main.addEventListener('input', event => { if (mine(event) && event.target.id === 'yearlyGoalInput') markPreset(event.target); });
    main.addEventListener('change', event => {
      if (!mine(event)) return;
      const { id, value, dataset } = event.target;
      if (id === 'recapYearSelect') {
        session?.setItem?.(YEAR_KEY, value);
        state = { ...state, editing: false };
        draw('#recapYearSelect');
      } else if (dataset.log) {
        log.choose(dataset.log, value);
        draw(`[data-log="${dataset.log}"]`);
      }
    });
    main.addEventListener('submit', event => {
      if (!mine(event) || event.target.id !== 'goalsForm') return;
      event.preventDefault();
      const yearly = Number(find('#yearlyGoalInput').value);
      if (!Number.isInteger(yearly) || yearly < 1 || yearly > 365) return;
      const year = new Date().getFullYear();
      state = { ...state, editing: false };
      storage.saveGoals({ yearly, year });
      ProductEvents.track('goal_set');
      storage.updateOnboarding?.({ goalSet: true });
      utils.toast(`Goal set: ${yearly} ${yearly === 1 ? 'book' : 'books'} in ${year}`, 'success');
      draw('[data-action="edit-goal"]');
    });
  }

  // `part` is where an old page's address lands: 'goal' opens the goal, 'activity' the log.
  return function renderInsightsPage({ part, refresh } = {}) {
    if (!refresh) {
      state = { ...state, editing: part === 'goal' };
      log.reset();
      if (part === 'goal') session?.setItem?.(YEAR_KEY, String(new Date().getFullYear()));
    }
    draw();
  };
}

