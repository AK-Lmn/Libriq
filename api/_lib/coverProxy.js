// Relays book cover images from hosts that send no CORS headers (Google Books, Internet
// Archive), so the app can draw them on a canvas and export the result. Only https URLs on
// the hosts below are fetched, every redirect hop is checked again, and only raster images
// under a size cap are passed on. Responses are cached by the CDN and marked same-origin, so
// other sites cannot embed covers through this endpoint.

export const COVER_PROXY_HOSTS = new Set(['books.google.com', 'books.googleusercontent.com', 'archive.org', 'covers.openlibrary.org']);
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_REDIRECTS = 3;

// The URL to fetch, or null when it is not a cover we relay.
export function coverProxyTarget(value, base) {
  let url;
  try { url = new URL(String(value ?? ''), base); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (!COVER_PROXY_HOSTS.has(host) && !host.endsWith('.us.archive.org')) return null; // archive.org serves files from ia*.us.archive.org
  return url;
}

function fail(res, status) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).end();
}

export function createCoverProxyHandler({ fetchImpl = globalThis.fetch, maxBytes = 2_000_000, timeoutMs = 8000 } = {}) {
  return async function coverProxy(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return fail(res, 405);
    }
    const raw = req.query?.url;
    if (typeof raw !== 'string' || !raw) return fail(res, 400);
    let parsed;
    try { parsed = new URL(raw); } catch { return fail(res, 400); }
    let target = coverProxyTarget(parsed.href);
    if (!target) return fail(res, 403);

    let upstream;
    try {
      const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
      for (let hop = 0; ; hop++) {
        upstream = await fetchImpl(target.href, { redirect: 'manual', signal, headers: { accept: 'image/*' } });
        if (upstream.status < 300 || upstream.status >= 400) break;
        const next = hop < MAX_REDIRECTS ? coverProxyTarget(upstream.headers.get('location'), target) : null;
        if (!next) return fail(res, 502);
        target = next;
      }
    } catch {
      return fail(res, 502);
    }
    if (!upstream.ok) return fail(res, 502);

    const type = String(upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!IMAGE_TYPES.has(type)) return fail(res, 415);
    if (Number(upstream.headers.get('content-length')) > maxBytes) return fail(res, 413);
    let body;
    try { body = Buffer.from(await upstream.arrayBuffer()); } catch { return fail(res, 502); }
    if (body.byteLength > maxBytes) return fail(res, 413);

    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(req.method === 'HEAD' ? undefined : body);
  };
}
