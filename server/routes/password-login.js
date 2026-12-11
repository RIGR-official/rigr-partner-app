import { randomUUID } from 'node:crypto';
import { env, fail, hmac, ipOf, json, readJson, sbAdmin, throttle } from '../_lib.js';

export async function POST(req) {
  try {
    const { email: address, password } = (await readJson(req, 4096)) ?? {};
    const email = typeof address === 'string' ? address.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        typeof password !== 'string' || !password || password.length > 1024) {
      return fail(400, 'Enter your email and password.');
    }
    const ip = ipOf(req);
    if (!throttle(`password-login:${ip}`, 250, 60e3)) return fail(429, 'Too many sign-in requests. Please wait and try again.');
    const key = env('SUPABASE_AUTH_SECRET_KEY').trim() || env('VITE_SUPABASE_ANON_KEY').trim();
    if (!key) return fail(503, 'Password sign-in is temporarily unavailable.');
    const url = new URL('/auth/v1/token?grant_type=password', env('SUPABASE_URL'));
    const subject = hmac(`password-login:${email}`);
    const attempt = randomUUID();
    const reserve = (result) => sbAdmin().rpc('rigr_password_attempt', {
      p_subject: subject, p_attempt: attempt, p_result: result,
    });
    const { data: gate, error } = await reserve('start');
    if (error) throw error;
    const limited = (seconds) => json({
      error: 'Too many incorrect password attempts.', retry_after: seconds,
    }, 429, { 'Retry-After': String(seconds) });
    if (gate?.retry_after) return limited(gate.retry_after);
    if (!gate?.allowed) return fail(409, 'A sign-in attempt is already in progress. Please wait.');

    let result = 'cancel';
    let auth;
    let status;
    try {
      const headers = { apikey: key, 'content-type': 'application/json' };
      if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;
      if (key.startsWith('sb_secret_') && ip !== 'unknown') headers['Sb-Forwarded-For'] = ip;
      const response = await fetch(url, {
        method: 'POST', headers, signal: AbortSignal.timeout(12000), body: JSON.stringify({ email, password }),
      });
      status = response.status;
      auth = await response.json();
      if (response.ok && auth?.access_token && auth?.refresh_token) result = 'success';
      else if (auth?.error_code === 'invalid_credentials' || auth?.code === 'invalid_credentials') result = 'invalid';
    } catch {
      status = 503;
    }
    const { data: completed, error: recordError } = await reserve(result);
    if (recordError || !completed) throw recordError || new Error('Password attempt expired');
    if (result === 'invalid') {
      if (completed.retry_after) return limited(completed.retry_after);
      return json({ error: 'Email or password is not correct.', attempts_left: completed.attempts_left }, 400);
    }
    if (status === 429) return fail(429, 'Too many sign-in requests. Please wait and try again.');
    if (result !== 'success') return fail(status >= 500 ? 503 : 403, 'Could not sign in. Check your account details and try again.');
    return json({ access_token: auth.access_token, refresh_token: auth.refresh_token });
  } catch (error) {
    return fail(error.status === 400 || error.status === 413 ? error.status : 503,
      error.status === 400 || error.status === 413 ? 'Invalid sign-in request.' : 'Password sign-in is temporarily unavailable. Please try again.');
  }
}
