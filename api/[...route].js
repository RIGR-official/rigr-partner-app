// Single Vercel Function router for Hobby plan deployments.
// Keeping the handlers in server/routes preserves their logic while this file
// keeps the deployment under Vercel's 12-function limit.
// Files in /api run on Vercel's Node.js runtime by default.
import { randomUUID } from 'node:crypto';
import routeMap from '../server/routes/index.js';

export default async function handler(request) {
  let name = 'unknown';
  const requestId = randomUUID();
  try {
    // Vercel may provide a relative URL such as `/api/post?route=post`.
    // A fixed base is sufficient because routing only uses the pathname.
    const pathname = new URL(request.url, 'https://rigr.invalid').pathname;
    name = pathname.replace(/^\/api\//, '').replace(/\/$/, '') || 'unknown';
    const route = routeMap[name];
    if (!route) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
    const method = request.method.toUpperCase();
    const fn = route[method];
    if (!fn) return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: { 'content-type': 'application/json' } });
    return await fn(request);
  } catch (error) {
    console.error('Vercel API router failed', {
      requestId,
      route: name,
      method: request.method,
      name: error?.name,
      message: error?.message,
      code: error?.code,
      status: error?.status,
    });
    return new Response(JSON.stringify({
      error: `The ${name || 'API'} function failed. Check Vercel Function Logs.`,
      requestId,
    }), { status: 500, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }
}
