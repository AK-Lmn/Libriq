// /api/cover relays book covers from hosts that send no CORS headers (Google Books, Internet
// Archive), so the shelf image can be drawn on a canvas and still be exported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { COVER_PROXY_HOSTS, coverProxyTarget, createCoverProxyHandler } from '../api/_lib/coverProxy.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

function mockRes() {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.status = code => { res.statusCode = code; return res; };
  res.setHeader = (key, value) => { res.headers[key.toLowerCase()] = value; };
  res.send = body => { res.body = body; return res; };
  res.end = body => { res.body = body; return res; };
  return res;
}

function upstream(responses) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    const { status = 200, type = 'image/jpeg', body = JPEG, location, length } = next;
    const headers = new Map(Object.entries({ 'content-type': type, ...(location ? { location } : {}), ...(length ? { 'content-length': String(length) } : {}) }));
    return { status, ok: status >= 200 && status < 300, headers: { get: key => headers.get(key.toLowerCase()) ?? null }, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
  };
  return { fetchImpl, calls };
}

const req = (url, method = 'GET') => ({ method, query: url === undefined ? {} : { url } });

test('only https covers on the allow-listed hosts are relayed', () => {
  assert.deepEqual([...COVER_PROXY_HOSTS].sort(), ['archive.org', 'books.google.com', 'books.googleusercontent.com', 'covers.openlibrary.org']);
  for (const ok of [
    'https://books.google.com/books/content?id=zyTCAlFPjgYC&printsec=frontcover&img=1&zoom=1',
    'https://archive.org/services/img/lefthandofdarkne0000ursu_l8k8',
    'https://ia800404.us.archive.org/view_archive.php?archive=x&file=y.jpg',
    'https://covers.openlibrary.org/b/id/10618463-L.jpg',
  ]) assert.ok(coverProxyTarget(ok), ok);
  for (const bad of [
    'http://books.google.com/books/content?id=x', // https only
    'https://evil.example/cover.jpg',
    'https://books.google.com.evil.example/x.jpg',
    'https://archive.org.evil.example/x.jpg',
    'https://user:pass@books.google.com/x', // no credentials
    'https://books.google.com:8443/x', // default port only
    'https://127.0.0.1/x.jpg',
    'javascript:alert(1)',
    '',
    undefined,
  ]) assert.equal(coverProxyTarget(bad), null, String(bad));
});

test('a relayed cover is cached hard, kept same-origin, and typed as an image', async () => {
  const { fetchImpl, calls } = upstream([{}]);
  const res = mockRes();
  await createCoverProxyHandler({ fetchImpl })(req('https://books.google.com/books/content?id=zyTCAlFPjgYC&img=1'), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'image/jpeg');
  assert.match(res.headers['cache-control'], /public/);
  assert.match(res.headers['cache-control'], /s-maxage=\d{6,}/, 'the CDN keeps it for days');
  assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin', 'other sites cannot embed through us');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.deepEqual(Buffer.from(res.body), JPEG);
  assert.equal(calls[0].options.redirect, 'manual', 'redirects are checked hop by hop');
});

test('redirects are followed only to allow-listed hosts, at most three times', async () => {
  let { fetchImpl, calls } = upstream([{ status: 302, location: 'https://ia800404.us.archive.org/x.jpg' }, {}]);
  let res = mockRes();
  await createCoverProxyHandler({ fetchImpl })(req('https://archive.org/services/img/abc'), res);
  assert.equal(res.statusCode, 200);
  assert.equal(calls[1].url, 'https://ia800404.us.archive.org/x.jpg');

  ({ fetchImpl } = upstream([{ status: 302, location: 'https://evil.example/x.jpg' }]));
  res = mockRes();
  await createCoverProxyHandler({ fetchImpl })(req('https://archive.org/services/img/abc'), res);
  assert.equal(res.statusCode, 502);

  ({ fetchImpl } = upstream([{ status: 302, location: '/a' }, { status: 302, location: '/b' }, { status: 302, location: '/c' }, { status: 302, location: '/d' }]));
  res = mockRes();
  await createCoverProxyHandler({ fetchImpl })(req('https://archive.org/services/img/abc'), res);
  assert.equal(res.statusCode, 502, 'too many redirects');
});

test('bad requests are refused without fetching anything', async () => {
  for (const [request, status] of [
    [req(undefined), 400],
    [req('not a url'), 400],
    [req('https://evil.example/x.jpg'), 403],
    [req('https://books.google.com/x', 'POST'), 405],
  ]) {
    const { fetchImpl, calls } = upstream([]);
    const res = mockRes();
    await createCoverProxyHandler({ fetchImpl })(request, res);
    assert.equal(res.statusCode, status, JSON.stringify(request));
    assert.equal(calls.length, 0);
    assert.equal(res.headers['cache-control'], 'no-store');
  }
});

test('only real images under the size cap are passed on', async () => {
  for (const [reply, status] of [
    [{ type: 'text/html' }, 415],
    [{ type: 'image/svg+xml' }, 415], // SVG can carry script
    [{ length: 3_000_000 }, 413],
    [{ body: Buffer.alloc(3_000_000) }, 413],
    [{ status: 404 }, 502],
    [new Error('network down'), 502],
  ]) {
    const { fetchImpl } = upstream([reply]);
    const res = mockRes();
    await createCoverProxyHandler({ fetchImpl, maxBytes: 2_000_000 })(req('https://books.google.com/books/content?id=x'), res);
    assert.equal(res.statusCode, status, JSON.stringify(reply.type || reply.length || reply.status || String(reply)));
  }
});

test('the endpoint file wires the handler, and the client list matches the server list', async () => {
  assert.match(await readFile(new URL('../api/cover.js', import.meta.url), 'utf8'), /export default createCoverProxyHandler\(/);
  const { PROXIED_COVER_HOSTS } = await import('../frontend/js/shared/shelfImage.js');
  for (const host of PROXIED_COVER_HOSTS) assert.ok(COVER_PROXY_HOSTS.has(host), `${host} is relayed by the server`);
});
