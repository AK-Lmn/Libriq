import { chosenGoal } from './shared/chosenGoal.js';
import { finishLine } from './shared/finishEstimate.js';
import { rememberPlace } from './shared/samePlace.js';
import { Storage } from './storage.js';
import { homeModel, renderHome } from './features/dashboard/homeView.js';
import { homeWall } from './features/dashboard/homeWall.js';
import { homeState } from './features/dashboard/homeRoom.js';

export const Dashboard = {

  render() {
    const main = document.getElementById('mainContent');
    if (!main) {
      console.error('[LibriQ] Missing #mainContent while rendering dashboard page.');
      return;
    }
    main.hidden = false;
    main.style.display = '';
    main.style.visibility = '';
    main.style.opacity = '';

    // A redraw (a sync finishing, say) keeps the focus where the reader had it.
    const active = document.activeElement;
    const findFocused = active?.closest?.('#dashboardPage') ? rememberPlace(active) : null;
    const model = homeModel(Storage.getBooks(), homeState.frontId, homeState.pulledId);
    const activity = Storage.getActivityLog?.();
    const wall = homeWall({
      total: model.total,
      stats: Storage.getStats(),
      goals: chosenGoal(Storage.getGoals(), Storage.getOnboarding?.()),
      streak: Storage.getStreak(),
      activity,
      onboarding: Storage.getOnboarding?.(),
    });
    const scrolled = main.querySelector?.('.home-spines')?.scrollLeft;
    main.innerHTML = renderHome(model, { edit: homeState.edit, notice: syncNotice(), wall, finish: finishLine(model.front, activity) });
    if (scrolled) main.querySelector('.home-spines').scrollLeft = scrolled;
    findFocused?.()?.focus({ preventScroll: true });
  },
};

// Home only mentions saving when something is wrong with it.
function syncNotice() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  return window.LibriqSyncBeta?.getState?.()?.status === 'error' ? 'sync-error' : '';
}
