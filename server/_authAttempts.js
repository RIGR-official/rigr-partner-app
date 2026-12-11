import { randomUUID } from 'node:crypto';
import { hmac, json, sbAdmin } from './_lib.js';

export async function reserveAuthAttempt(scope, subjects, { limit = 2, cooldown = 0, requestKey = randomUUID(), timeoutMs } = {}) {
  const query = sbAdmin().rpc('rigr_reserve_auth_attempt', {
    p_scope: scope, p_keys: subjects.map((subject) => hmac(`${scope}:${subject}`)),
    p_request: requestKey, p_limit: limit, p_cooldown: cooldown,
  });
  const { data, error } = await (timeoutMs ? query.abortSignal(AbortSignal.timeout(timeoutMs)) : query);
  if (error || !Number.isInteger(data)) {
    console.error('Auth rate limit lookup failed', { scope, code: error?.code });
    throw Object.assign(new Error('Could not check the request limit. Please try again shortly.'), { status: 503 });
  }
  return data;
}

export function authRateLimited(seconds, message) {
  return json({ error: message }, 429, { 'Retry-After': String(seconds) });
}
