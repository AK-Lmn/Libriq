// A render-only page for the 3D book: the real stylesheets and the real cover builder, with
// the app's own scripts, sign-in and network left out. Not a test itself (the name has no
// test- prefix); scripts/test-book3d-browser.mjs and the clip recorder both use it.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('frontend');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };

export async function startBook3dFixture() {
  const source = await fs.readFile(path.join(root, 'index.html'), 'utf8');
  const page = source
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
    .replace('class="auth-booting session-choice-active"', 'class="book3d-fixture"')
    .replace('</head>', '<style>body.book3d-fixture{display:block;min-height:100vh;background:var(--bg-base,#0b0f17);color:var(--text-body,#d6dbe6);font-family:var(--font-sans,Inter,system-ui,sans-serif)}#stage{padding:48px}</style></head>')
    .replace(/<body[^>]*>[\s\S]*<\/body>/, `<body class="book3d-fixture"><main id="stage"></main>
<script type="module">
  import { renderBook3D, bookDepthRatio, readFraction } from './js/shared/book3d.js';
  import { Utils } from './js/utils.js';
  import * as shelf from './js/features/library/libraryDesign.js';
  window.b3d = { renderBook3D, bookDepthRatio, readFraction, Utils, shelf };
  window.__b3dReady = true;
</script></body>`);
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = path.resolve(root, `.${pathname}`);
    if (file !== root && !file.startsWith(`${root}${path.sep}`)) return res.writeHead(403).end();
    try {
      const body = pathname === '/' ? page : await fs.readFile(file);
      res.writeHead(200, { 'Content-Type': pathname === '/' ? 'text/html' : (TYPES[path.extname(file)] || 'application/octet-stream') }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}
