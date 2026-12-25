import { homeState, mountHome } from './homeRoom.js';

export function createDashboardPage({ dashboard, actions }) {
  if (!dashboard?.render) throw new TypeError('createDashboardPage requires a dashboard renderer.');

  return function renderDashboardPage({ root, refresh = false }) {
    if (!refresh) homeState.edit = null;
    dashboard.render();
    const container = root || document.getElementById('mainContent');
    const removeRoom = mountHome(container, actions);
    const removeEvents = initDashboardEvents(container, actions);
    return () => {
      removeEvents();
      removeRoom();
    };
  };
}

// Actions that leave Home or open something over it. What happens on Home itself is in homeRoom.js.
export function initDashboardEvents(container, actions = {}) {
  if (!container || container.dataset.dashboardEventsBound === 'true') return () => {};

  const onClick = (event) => {
    const trigger = event.target.closest?.('[data-action]');
    if (!trigger || !container.contains?.(trigger)) return;

    const { action, bookId, route } = trigger.dataset;
    const handlers = {
      'open-search': () => actions.openSearch?.(),
      'import-goodreads': () => actions.openGoodreadsImport?.(),
      'dismiss-onboarding': () => {
        actions.dismissOnboarding?.();
        container.querySelector?.('#homePanel button')?.focus({ preventScroll: true });
      },
      'navigate': () => actions.navigate?.(route),
      'show-book-details': () => actions.showBookDetails?.(bookId),
    };

    if (!handlers[action]) return;
    event.preventDefault();
    event.stopPropagation();
    handlers[action]();
  };

  container.dataset.dashboardEventsBound = 'true';
  container.addEventListener('click', onClick);
  return () => {
    container.removeEventListener?.('click', onClick);
    delete container.dataset.dashboardEventsBound;
  };
}
