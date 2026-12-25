import { LIBRIQ } from './data.js';
import { Storage } from './storage.js';
import { Utils } from './utils.js';
import { homeModel, renderHome } from './features/dashboard/homeView.js';
import { homeWall } from './features/dashboard/homeWall.js';
import { homeState } from './features/dashboard/homeRoom.js';
import { chartDataTable, chartGroupAttrs, chartBarAttrs } from './shared/chartTable.js';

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
    const focused = focusedOnHome();
    const model = homeModel(Storage.getBooks(), homeState.frontId, homeState.pulledId);
    const wall = homeWall({
      total: model.total,
      stats: Storage.getStats(),
      goals: Storage.getGoals(),
      streak: Storage.getStreak(),
      activity: Storage.getActivityLog?.(),
      onboarding: Storage.getOnboarding?.(),
    });
    const scrolled = main.querySelector?.('.home-spines')?.scrollLeft;
    main.innerHTML = renderHome(model, { edit: homeState.edit, notice: syncNotice(), wall });
    if (scrolled) main.querySelector('.home-spines').scrollLeft = scrolled;
    if (focused) main.querySelector?.(focused)?.focus({ preventScroll: true });
  },
};

function focusedOnHome() {
  const el = document.activeElement;
  if (!el?.closest?.('#dashboardPage')) return null;
  if (el.id) return `#${el.id}`;
  const { action, bookId } = el.dataset;
  if (!action) return null;
  return `[data-action="${action}"]${bookId ? `[data-book-id="${CSS.escape(bookId)}"]` : ''}`;
}

// Home only mentions saving when something is wrong with it.
function syncNotice() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  return window.LibriqSyncBeta?.getState?.()?.status === 'error' ? 'sync-error' : '';
}

export function buildMonthlyChart(monthlyData) {
  const max = Math.max(...monthlyData, 1);
  const currentMonth = new Date().getMonth();

  return `
    <div class="monthly-chart" ${chartGroupAttrs(`Books finished per month, ${new Date().getFullYear()}`)}>
      ${LIBRIQ.MONTHS.map((m, i) => {
        const val = monthlyData[i];
        const pct = Math.round((val / max) * 100);
        const isCurrent = i === currentMonth;
        const tip = `${val} book${val !== 1 ? 's' : ''} in ${m}`;
        return `
          <div class="chart-bar-wrap" data-tooltip="${tip}" ${chartBarAttrs(tip, isCurrent)}>
            <div class="chart-bar ${isCurrent ? 'current' : ''}"
                 style="height: ${Math.max(pct, 0)}%"></div>
            <div class="chart-bar-label">${m}</div>
          </div>`;
      }).join('')}
    </div>
    ${chartDataTable({ caption: `Books finished per month, ${new Date().getFullYear()}`, valueHeader: 'Books', months: LIBRIQ.MONTHS, values: monthlyData })}`;
}

// `tone` ('accent' or 'neutral') lets a caller draw one series in the palette,
// with the leader in the accent. Without it each genre keeps its own colour, as
// the Statistics page shows them.
export function buildGenreRow(genre, count, total, { tone } = {}) {
  const pct = Math.round((count / total) * 100);
  const fillStyle = tone ? `width:${pct}%` : `width:${pct}%; background: ${Utils.genreColor(genre)}`;
  return `
    <div class="genre-row"${tone ? ` data-tone="${tone}"` : ''}>
      <div class="genre-info">
        <span class="genre-name">${Utils.sanitize(genre)}</span>
        <span class="genre-count">${count}</span>
      </div>
      <div class="progress-bar" aria-hidden="true">
        <div class="progress-fill" style="${fillStyle}"></div>
      </div>
    </div>`;
}
