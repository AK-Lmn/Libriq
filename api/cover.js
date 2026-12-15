// Vercel serverless function: GET /api/cover?url=<cover image URL> (see api/_lib/coverProxy.js).
import { createCoverProxyHandler } from './_lib/coverProxy.js';

export default createCoverProxyHandler();
