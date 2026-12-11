import { createHash, createHmac } from 'node:crypto';
import { env, json, safeEqual } from '../_lib.js';
import { reserveAuthAttempt } from '../_authAttempts.js';
import { OTP_RESEND_SECONDS } from '../../shared/otpPolicy.js';

const SUBJECTS = {
  recovery: 'Reset your RIGR password',
  signup: 'Confirm your RIGR email address',
  invite: 'Accept your RIGR invitation',
  magiclink: 'Sign in to RIGR',
  email: 'Your RIGR sign-in code',
  email_change: 'Confirm your RIGR email change',
  reauthentication: 'Your RIGR verification code',
};
const NOTICES = {
  password_changed_notification: 'Your RIGR password was changed.',
  email_changed_notification: 'Your RIGR email address was changed.',
  phone_changed_notification: 'Your RIGR phone number was changed.',
  identity_linked_notification: 'A sign-in method was linked to your RIGR account.',
  identity_unlinked_notification: 'A sign-in method was removed from your RIGR account.',
  mfa_factor_enrolled_notification: 'A verification method was added to your RIGR account.',
  mfa_factor_unenrolled_notification: 'A verification method was removed from your RIGR account.',
};
const emailAddress = (value) => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? value.trim().toLowerCase() : '';

function failure(status, message) {
  return json({ error: { http_code: status, message } }, status);
}

function verifiedId(req, body, secret) {
  const id = req.headers.get('webhook-id') || '';
  const timestamp = req.headers.get('webhook-timestamp') || '';
  const signature = req.headers.get('webhook-signature') || '';
  if (!/^[\w-]{1,160}$/.test(id) || !/^\d{1,12}$/.test(timestamp)
      || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return null;
  const key = Buffer.from(secret.replace(/^(?:v1,)?whsec_/, ''), 'base64');
  if (key.length < 16) return null;
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  if (!signature.split(/\s+/).some((part) => part.startsWith('v1,') && safeEqual(part.slice(3), expected))) return null;
  const hash = createHash('sha256').update(id).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

function emailMessages(user, data) {
  const current = emailAddress(user?.email);
  const action = data?.email_action_type;
  if (Object.hasOwn(NOTICES, action)) {
    return current ? [{ to: current, subject: 'RIGR account security update', textContent: `${NOTICES[action]} If you didn’t make this change, contact RIGR support.` }] : [];
  }
  if (!Object.hasOwn(SUBJECTS, action)) return [];
  const recipients = action === 'email_change'
    ? [
        ...(data.token_hash && data.token_hash_new ? [{ to: current, token: data.token, hash: data.token_hash_new }] : []),
        { to: emailAddress(user.new_email), token: data.token_new || data.token, hash: data.token_hash },
      ]
    : [{ to: current, token: data.token, hash: data.token_hash }];

  return recipients.filter(({ to }) => to).map(({ to, token, hash }) => {
    const body = [];
    if (typeof token === 'string' && token.length) body.push(`Your RIGR verification code is ${token}.`);
    if (hash && ['signup', 'invite', 'magiclink', 'email', 'email_change'].includes(action)) {
      const link = new URL('/auth/v1/verify', env('SUPABASE_URL'));
      link.searchParams.set('token', hash);
      link.searchParams.set('type', action === 'email' ? 'magiclink' : action);
      if (data.redirect_to) link.searchParams.set('redirect_to', data.redirect_to);
      body.push(link.href);
    }
    if (!body.length) throw new Error('Missing verification code or link.');
    body.push('If you didn’t request this, you can ignore this email.');
    return { to, subject: SUBJECTS[action], textContent: body.join('\n\n') };
  });
}

export async function POST(req) {
  const secret = env('SUPABASE_SEND_EMAIL_HOOK_SECRET').trim();
  const apiKey = env('BREVO_API_KEY').trim();
  const from = emailAddress(env('BREVO_AUTH_FROM_EMAIL'));
  if (!secret || !apiKey || !from) return failure(503, 'Email delivery is unavailable. Please try again later.');

  const raw = await req.text();
  if (Buffer.byteLength(raw, 'utf8') > 32768) return failure(400, 'Invalid auth email request.');
  const requestKey = verifiedId(req, raw, secret);
  if (!requestKey) return failure(403, 'Invalid auth email signature.');

  try {
    const { user, email_data: data } = JSON.parse(raw);
    const messages = emailMessages(user, data);
    if (!messages.length) return failure(400, 'Invalid auth email request.');

    const notice = Object.hasOwn(NOTICES, data.email_action_type);
    const wait = await reserveAuthAttempt(notice ? 'email_notice' : 'email_otp',
      notice ? [requestKey] : messages.map(({ to }) => to), {
        limit: null, cooldown: notice ? 0 : OTP_RESEND_SECONDS, requestKey, timeoutMs: 1500,
      });
    if (wait === -1) return failure(409, 'This email request has already been processed.');
    if (wait > 0) return failure(429, 'Please wait 30 seconds before asking again.');

    const sent = await Promise.all(messages.map(({ to, ...message }) =>
      fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'api-key': apiKey },
        signal: AbortSignal.timeout(2600),
        body: JSON.stringify({ ...message, to: [{ email: to }], sender: { email: from, name: 'RIGR' } }),
      })));
    if (sent.some((response) => !response.ok)) {
      console.error('Brevo auth email delivery failed', { statuses: sent.map((response) => response.status) });
      return failure(502, 'Could not deliver the email. Please try again later.');
    }
    return json({});
  } catch (error) {
    console.error('Auth email hook failed', { name: error.name });
    return failure(503, 'Could not send the email. Please try again later.');
  }
}
