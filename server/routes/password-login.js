import { createHmac, randomUUID } from 'node:crypto';
import { env, fail, ipOf, json, readJson, sbAdmin, throttle } from '../_lib.js';

export async function POST(req) {
  let stage = 'validate request';
  try {
    const { email: address, password } = (await readJson(req, 4096)) ?? {};
    const email = typeof address === 'string' ? address.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        typeof password !== 'string' || !password || password.length > 1024) {
      return fail(400, 'Enter your email and password.');
    }
    const { data: vendorProfile } = await sbAdmin().from('profiles').select('role').eq('email', email).maybeSingle();
    if (vendorProfile?.role === 'owner' || vendorProfile?.role === 'vendor') {
      return fail(403, 'Vendors sign in with their registered mobile number and WhatsApp OTP.');
    }
    const ip = ipOf(req);
    if (!throttle(`password-login:${ip}`, 250, 60e3)) return fail(429, 'Too many sign-in requests. Please wait and try again.');
    const key = env('SUPABASE_AUTH_SECRET_KEY').trim() || env('VITE_SUPABASE_ANON_KEY').trim();
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY').trim();
    stage = 'check server configuration';
    if (!key || !serviceKey || !env('SUPABASE_URL').trim()) {
      console.error('Password sign-in configuration missing', {
        authKey: !key, serviceRoleKey: !serviceKey, supabaseUrl: !env('SUPABASE_URL').trim(),
      });
      return fail(503, 'Password sign-in is unavailable. The server authentication settings need attention.');
    }
    const url = new URL('/auth/v1/token?grant_type=password', env('SUPABASE_URL'));
    const subject = createHmac('sha256', env('OTP_PEPPER') || serviceKey).update(`password-login:${email}`).digest('hex');
    const attempt = randomUUID();
    const reserve = (result) => sbAdmin().rpc('rigr_password_attempt', {
      p_subject: subject, p_attempt: attempt, p_result: result,
    });
    stage = 'check attempt limit';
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
    stage = 'record attempt';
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
    if (error.status === 400 || error.status === 413) return fail(error.status, 'Invalid sign-in request.');
    const detail = String(error?.message || '');
    console.error('Password sign-in could not complete', { stage, code: error.code, status: error.status, message: detail });
    if (['PGRST202', '42883', '42P01'].includes(error.code)) {
      return fail(503, 'Password sign-in is unavailable until the password sign-in migration is applied in Supabase.');
    }
    if (/function .*rigr_password_attempt|does not exist|schema cache/i.test(detail)) {
      return fail(503, 'Password sign-in is unavailable until the password sign-in migration is applied in Supabase.');
    }
    if (/fetch failed|network|econn|enotfound|timeout/i.test(detail)) {
      return fail(503, 'Could not reach Supabase from the local server. Check SUPABASE_URL and your network connection.');
    }
    return fail(503, 'Password sign-in is temporarily unavailable. Please try again.');
  }
}
