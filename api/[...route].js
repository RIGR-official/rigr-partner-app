// Single Vercel Function router for Hobby plan deployments.
// Keeping the handlers in server/routes preserves their logic while this file
// keeps the deployment under Vercel's 12-function limit.
import routeMap from '../server/routes/index.js';

export default async function handler(request) {
  const pathname = new URL(request.url).pathname;
  const name = pathname.replace(/^\/api\//, '').replace(/\/$/, '');
  const route = routeMap[name];
  if (!route) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
  const method = request.method.toUpperCase();
  const fn = route[method];
  if (!fn) return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: { 'content-type': 'application/json' } });
  return fn(request);
}
