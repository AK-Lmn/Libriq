// The chart styles Statistics shares with js/dashboard.js. Home itself is covered by
// test-home-browser.mjs.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve('frontend');
const html = (await fs.readFile(path.join(root, 'index.html'), 'utf8'))
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
  .replace('class="auth-booting"', 'class="dashboard-design-fixture"');
// Render the production shell/component in isolation, without changing production authentication.
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const file = path.resolve(root, `.${pathname}`);
  if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = pathname === '/' ? html : await fs.readFile(file);
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
      '.html': 'text/html', '.woff2': 'font/woff2', '.png': 'image/png' }[path.extname(file)] || 'text/html';
    res.writeHead(200, { 'Content-Type': type }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();

try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(base);
    await page.evaluate(async () => {
      const { buildMonthlyChart } = await import('./js/dashboard.js');
      const charts = [buildMonthlyChart([12, 6, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]), buildMonthlyChart([300, 150, 75, 0, 0, 0, 0, 0, 0, 0, 0, 0])];
      document.getElementById('mainContent').innerHTML = `<div class="page" id="statsPage"><div class="dashboard-grid stats-layout"><div class="stats-chart-grid">${charts.map(chart => `<div class="goal-widget">${chart}</div>`).join('')}</div><aside>Summary</aside></div></div>`;
    });
    const result = await page.evaluate(() => ({
      grid: getComputedStyle(document.querySelector('.stats-layout')).display,
      columns: getComputedStyle(document.querySelector('.stats-layout')).gridTemplateColumns.split(' ').length,
      charts: [...document.querySelectorAll('.monthly-chart')].map(chart => ({
        display: getComputedStyle(chart).display,
        bars: chart.querySelectorAll('.chart-bar').length,
        first: chart.querySelector('.chart-bar').getBoundingClientRect().height,
        second: chart.querySelectorAll('.chart-bar')[1].getBoundingClientRect().height,
      })),
    }));
    assert.equal(result.grid, 'grid');
    assert.equal(result.columns, width > 1100 ? 2 : 1);
    for (const chart of result.charts) {
      assert.equal(chart.display, 'flex');
      assert.equal(chart.bars, 12);
      assert.ok(chart.first > chart.second && chart.second > 4);
    }
    console.log(`Statistics shared CSS at ${width}px: passed`);
    await page.close();
  }
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
