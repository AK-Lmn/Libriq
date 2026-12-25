// Shared by the phone Library's browser tests: a signed-in app on a phone with a known library,
// covers drawn on the spot and a web search that answers from here.
import { startE2EServer, waitForServer, waitForAppReady, stopE2EServer, closePlaywright } from './e2e-test-utils.mjs';
import { chromium } from 'playwright';

const COLORS = ['#c4511f', '#1d6f86', '#5b2a86', '#2f6b3a', '#b08d2e', '#8c2338', '#e9e2d0', '#22262e'];
const cover = n => `https://covers.openlibrary.org/b/id/${n}-L.jpg`;
const wish = [['Babel', 'R. F. Kuang'], ['The Name of the Wind', 'Patrick Rothfuss'], ['Circe', 'Madeline Miller'], ['Dune', 'Frank Herbert'], ['Klara and the Sun', 'Kazuo Ishiguro'], ['The Midnight Library', 'Matt Haig']];
const done = [['Project Hail Mary', 'Andy Weir'], ['Normal People', 'Sally Rooney'], ['Yellowface', 'R. F. Kuang'], ['The Overstory', 'Richard Powers'], ['Educated', 'Tara Westover'], ['Station Eleven', 'Emily St. John Mandel'], ['Beloved', 'Toni Morrison'], ['Pachinko', 'Min Jin Lee']];
const year = new Date().getFullYear();
export const BOOKS = [
  { title: 'Piranesi', author: 'Susanna Clarke', status: 'reading', pageCount: 272, currentPage: 82 },
  { title: 'Tomorrow, and Tomorrow, and Tomorrow', author: 'Gabrielle Zevin', status: 'reading', pageCount: 400, currentPage: 240 },
  ...wish.map(([title, author], i) => ({ title, author, status: 'wishlist', pageCount: 220 + i * 90, isFavorite: i === 1 })),
  ...done.map(([title, author], i) => ({ title, author, status: 'finished', pageCount: 240 + i * 60, rating: 1 + (i % 5), dateFinished: `${year}-01-0${i + 1}` })),
].map((book, i) => ({ tags: [], coverUrl: cover(i), ...book }));

export async function withPhone(testName, flows) {
  const server = startE2EServer({ testName });
  let browser;
  try {
    const baseUrl = await waitForServer(server, { testName });
    browser = await chromium.launch();
    const open = async ({ width = 390, height = 844, theme = 'dark', books = BOOKS, motion = false, route = 'library', web = [] } = {}) => {
      const phone = width < 769;
      const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, reducedMotion: motion ? 'no-preference' : 'reduce', serviceWorkers: 'block' });
      // Playwright reports navigator.webdriver, which switches motion off by design.
      if (motion) await context.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      const net = { web, fail: false };
      page.on('pageerror', error => errors.push(error.message));
      await page.route(/^https:\/\/(openlibrary\.org\/search|www\.googleapis\.com\/books|gutendex\.com|archive\.org)|\/api\/(google-)?books\b/, async request => {
        if (net.fail) return request.abort();
        const isOpenLibrary = /openlibrary\.org\/search/.test(request.request().url());
        const docs = net.web.map(([title, author], i) => ({ key: `/works/OL${i + 1}W`, title, author_name: [author], cover_i: 90 + i, first_publish_year: 2018, number_of_pages_median: 300 }));
        return request.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(isOpenLibrary ? { numFound: docs.length, docs } : { items: [], results: [], response: { docs: [] } }) });
      });
      // The extra details the app asks for once it has found a book.
      await page.route('https://openlibrary.org/works/**', request => request.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(request.request().url().includes('/editions') ? { entries: [] } : { description: 'A long way home, told by the one who was left behind.' }) }));
      await page.route('https://covers.openlibrary.org/**', request => {
        const color = COLORS[Number(/id\/(\d+)-/.exec(request.request().url())?.[1]) % COLORS.length] || COLORS[0];
        request.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*', 'cache-control': 'max-age=600' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="330" height="500"><rect width="100%" height="100%" fill="${color}"/><circle cx="165" cy="170" r="90" fill="#fff8"/><rect x="50" y="330" width="230" height="40" fill="#fffc"/></svg>` });
      });
      await page.goto(`${baseUrl}/?libriq_e2e_test_mode=1`, { waitUntil: 'domcontentloaded' });
      await waitForAppReady(page, { testName });
      const ids = await page.evaluate(({ books, theme, route }) => {
        window.LibriqE2E.seedAuth('home', 'home@example.test', 'Home');
        window.LibriqE2E.enableAccountMode();
        window.LibriqSyncBeta.setEnabled(false);
        document.documentElement.dataset.theme = theme;
        const added = books.map(book => window.LibriqE2E.addBook(book).id);
        window.LibriqNavigation.goTo(route);
        return Object.fromEntries(books.map((book, i) => [book.title, added[i]]));
      }, { books, theme, route });
      await page.waitForSelector(route === 'library' ? '#libraryPage' : route === 'dashboard' ? '#dashboardPage .home-stage' : '#mainContent h1');
      await page.evaluate(() => document.fonts.ready);
      return { context, page, errors, ids, net };
    };
    await flows(open);
    console.log(`${testName}: ok`);
  } finally {
    await closePlaywright(browser, [], { testName });
    await stopE2EServer(server, { testName });
  }
}
