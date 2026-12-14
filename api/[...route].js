// Single Vercel Function router for Hobby plan deployments.
// Keeping the handlers in server/routes preserves their logic while this file
// keeps the deployment under Vercel's 12-function limit.
// Files in /api run on Vercel's Node.js runtime by default.
import { randomUUID } from 'node:crypto';
import routeMap from '../server/routes/index.js';

export default async function handler(request, response) {
  const isNode = typeof response?.setHeader === 'function' && typeof response?.end === 'function';
  const result = await dispatch(request);
  if (!isNode) return result;

  response.statusCode = result.status;
  result.headers.forEach((value, key) => response.setHeader(key, value));
  response.end(Buffer.from(await result.arrayBuffer()));
}

async function dispatch(request) {
  let name = 'unknown';
  const requestId = randomUUID();
  try {
    // Vercel may provide a relative URL such as `/api/post?route=post`.
    // A fixed base is sufficient because routing only uses the pathname.
    const pathname = new URL(request.url, 'https://rigr.invalid').pathname;
    name = pathname.replace(/^\/api\//, '').replace(/\/$/, '') || 'unknown';
    const route = Object.hasOwn(routeMap, name) ? routeMap[name] : null;
    if (!route) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
    const method = request.method.toUpperCase();
    const fn = Object.hasOwn(route, method) ? route[method] : null;
    if (!fn) return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: { 'content-type': 'application/json' } });
    if (typeof request.text === 'function' && typeof request.headers?.get === 'function') {
      return await fn(request);
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers || {})) {
      if (value != null) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    }
    const init = { method, headers };
    if (!['GET', 'HEAD'].includes(method)) {
      const streamAvailable = typeof request[Symbol.asyncIterator] === 'function' && !request.readableEnded;
      // Signed webhooks must be verified against the original request bytes.
      const signed = name === 'auth-email' || name === 'whatsapp-webhook';
      const body = signed && streamAvailable ? undefined : request.body;
      if (body != null && (!signed || typeof body === 'string' || Buffer.isBuffer(body))) {
        init.body = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
      } else if (streamAvailable) {
        init.body = request;
        init.duplex = 'half';
      }
    }
    return await fn(new Request(new URL(request.url, 'https://rigr.invalid'), init));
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
