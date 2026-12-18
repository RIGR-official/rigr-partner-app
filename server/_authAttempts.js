import { randomUUID } from 'node:crypto';
import { hmac, json, sbAdmin } from './_lib.js';

export async function reserveAuthAttempt(scope, subjects, { limit = 2, cooldown = 0, requestKey = randomUUID(), timeoutMs } = {}) {
  const params = {
    p_scope: scope, p_keys: subjects.map((subject) => hmac(`${scope}:${subject}`)),
    p_request: requestKey, p_limit: limit, p_cooldown: cooldown,
  };
  let response;
  for (let attempt = 0; attempt < 2; attempt++) {
    const query = sbAdmin().rpc('rigr_reserve_auth_attempt', params);
    response = await (timeoutMs ? query.abortSignal(AbortSignal.timeout(timeoutMs)) : query);
    const transient = response.error && (response.status === 0 || response.status >= 500)
      && !['PGRST202', '42883', '42P01', '42501'].includes(response.error.code);
    if (!transient) break;
    // Reuse the request id: a timeout can occur after Postgres committed.
    // The SQL function returns -1 for that request instead of counting it twice.
  }
  const { data, error } = response;
  if (error || !Number.isInteger(data)) {
    const migrationMissing = ['PGRST202', '42883', '42P01'].includes(error?.code);
    console.error('Auth rate limit lookup failed', { scope, code: error?.code, status: response.status, section: migrationMissing ? 'database_migration' : 'database_connection' });
    throw Object.assign(new Error(migrationMissing
      ? 'WhatsApp registration is unavailable until the latest OTP database migration is applied. Please contact RIGR.'
      : 'Could not connect to the login request limiter. Please try again shortly.'), { status: 503 });
  }
  return data;
}

export function authRateLimited(seconds, message) {
  return json({ error: message }, 429, { 'Retry-After': String(seconds) });
}
