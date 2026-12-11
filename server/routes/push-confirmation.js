import { authed, fail, json, pushTo, readJson, throttle } from '../_lib.js';

export async function POST(req) {
  try {
    const ctx = await authed(req);
    if (!ctx) return fail(401, 'Please log in.');
    if (ctx.profile.status !== 'approved') return fail(403, 'Your account is not active yet.');
    if (!throttle(`push-confirmation:${ctx.user.id}`, 3, 60000)) return fail(429, 'Please wait before requesting another confirmation.');
    const { endpoint } = (await readJson(req, 4096)) ?? {};
    if (typeof endpoint !== 'string' || !endpoint.trim()) return fail(400, 'A registered device is required.');

    const accepted = await pushTo(ctx.user.id, 'RIGR', 'Phone notifications are turned on for this device.', '/app/me', { endpoint });
    return json({ accepted });
  } catch (error) {
    return fail(error.status || 503, 'Could not send the confirmation notification.');
  }
}
