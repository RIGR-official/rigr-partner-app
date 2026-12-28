import {assertProductionDocumentAccount} from './_documentVerificationConfig.js';
// Shared helpers for the server functions. Nothing here runs in the browser.
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

export const env = (k, d = '') => process.env[k] || d;
let admin;
export function sbAdmin() {
  if (admin) return admin;
  const url = env('SUPABASE_URL').trim();
  const key = env('SUPABASE_SERVICE_ROLE_KEY').trim();
  if (!url || !key) {
    throw Object.assign(new Error('The server is missing its Supabase connection settings.'), { status: 503 });
  }
  const boundedFetch = (input, init = {}) => {
    const timeout = AbortSignal.timeout(15000);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetch(input, { ...init, signal });
  };
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: boundedFetch } });
  return admin;
}

export const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
export const fail = (status, message) => json({ error: message }, status);

export async function readJson(req, maxBytes = 20000) {
  const text = await req.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) throw Object.assign(new Error('Too large'), { status: 413 });
  try { return text ? JSON.parse(text) : {}; } catch { throw Object.assign(new Error('Bad request'), { status: 400 }); }
}

// Reject malformed tokens early. Only Supabase verification makes the
// decoded session claims eligible for authorization.
export async function verifiedCaller(req, { reportBackendErrors = false, measure = (_name, run) => run() } = {}) {
  const h = req.headers.get('authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) return null;
  let claims;
  try { claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); } catch { return null; }
  const sessionId = claims?.session_id;
  if (typeof sessionId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(sessionId)) return null;
  const { data, error } = await measure('auth_user', () => sbAdmin().auth.getUser(token));
  if (reportBackendErrors && error && (error.status !== 401 && error.status !== 403 || error.code === 'invalid_api_key')) {
    console.error('Supabase session lookup failed', { status: error.status, code: error.code });
    throw Object.assign(new Error('The server could not verify your session with Supabase.'), { status: 503 });
  }
  if (error || !data?.user) return null;
  return { user: data.user, sessionId, aal: claims.aal || 'aal1', token };
}

export async function authed(req, options = {}) {
  const { reportBackendErrors = false, measure = (_name, run) => run() } = options;
  const caller = await verifiedCaller(req, options);
  if (!caller) return null;
  const { user, sessionId, aal, token } = caller;
  const [{ data: profile, error: profileError }, { data: deadline, error: sessionError }] = await Promise.all([
    measure('auth_profile', () => sbAdmin().from('profiles').select('*').eq('id', user.id).maybeSingle()),
    measure('auth_session', () => sbAdmin().rpc('rigr_session_deadline', { p_user: user.id, p_session: sessionId })),
  ]);
  if (sessionError) {
    console.error('Supabase session deadline lookup failed', { code: sessionError.code });
    throw Object.assign(new Error('Could not check the session deadline. Apply the RIGR session migration in Supabase.'), { status: 503 });
  }
  if (!(Date.parse(deadline) > Date.now())) return null;
  if (reportBackendErrors && profileError) {
    console.error('Supabase profile lookup failed', { code: profileError.code });
    throw Object.assign(new Error('The server could not read your profile from Supabase.'), { status: 503 });
  }
  if (!profile) return null;
  await assertProductionDocumentAccount(sbAdmin(),profile);
  return { user, profile, aal, token };
}
export const isStaffRole = (ctx, roles) => !!ctx && roles.includes(ctx.profile.role) && ctx.aal === 'aal2';

export const hmac = (value) => {
  const pepper = env('OTP_PEPPER');
  if (!pepper && (env('VERCEL_ENV') === 'production' || env('NODE_ENV') === 'production')) {
    throw Object.assign(new Error('Server misconfiguration: OTP_PEPPER is required.'), { status: 500 });
  }
  return crypto.createHmac('sha256', pepper || 'dev-only-pepper').update(String(value)).digest('hex');
};
export const safeEqual = (a, b) => { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Cheap in-memory throttle per function instance (a second layer sits in the database for OTP and posts).
const hits = new Map();
export function throttle(key, limit, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) { hits.set(key, arr); return false; }
  arr.push(now); hits.set(key, arr);
  if (hits.size > 5000) hits.clear();
  return true;
}
export const ipOf = (req) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

// Vercel Cron attaches this bearer token to production invocations.
export const cronAuthorized = (req) => {
  const secret = env('CRON_SECRET');
  return !!secret && safeEqual(req.headers.get('authorization') || '', `Bearer ${secret}`);
};

export async function audit(actor_id, action, target, { timeoutMs } = {}) {
  try {
    const write = sbAdmin().from('audit_log').insert({ actor_id, action, target });
    const { error } = await (timeoutMs ? write.abortSignal(AbortSignal.timeout(timeoutMs)) : write);
    if (error) console.error('Audit write failed', { action, code: error.code });
  } catch {
    console.error('Audit write failed', { action });
  }
}

function trustedPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    const host = url.hostname;
    return url.protocol === 'https:' && !url.port && !url.username && !url.password
      && (host === 'fcm.googleapis.com' || [
        'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com',
      ].some((domain) => host === domain || host.endsWith(`.${domain}`)));
  } catch {
    return false;
  }
}

// Web push with generic wording only. Failures never break the caller.
export async function pushTo(userId, title, body, url = '/app/me', { endpoint } = {}) {
  try {
    const privateKey = env('VAPID_PRIVATE_KEY').trim();
    const browserKey = env('VITE_VAPID_PUBLIC_KEY').trim();
    const publicKey = env('VAPID_PUBLIC_KEY').trim() || browserKey;
    if (!privateKey || !publicKey || (browserKey && browserKey !== publicKey)) {
      console.warn('Web push requires matching browser and server VAPID keys.');
      return false;
    }
    const webpush = (await import('web-push')).default;
    const vapidDetails = { subject: env('VAPID_SUBJECT', 'mailto:rent@rigr.in').trim(), publicKey, privateKey };
    const subscriptions = sbAdmin().from('push_subscriptions').select('id,endpoint,keys').eq('user_id', userId);
    const { data: subs, error } = await (endpoint ? subscriptions.eq('endpoint', endpoint) : subscriptions);
    if (error) {
      console.error('Web push subscription lookup failed', { code: error.code });
      return false;
    }
    const deliveries = await Promise.all((subs || []).filter((s) => trustedPushEndpoint(s.endpoint)).map((s) => webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title, body, url, userId }), { timeout: 5000, TTL: 86400, urgency: 'high', vapidDetails }).then(() => true).catch(async (e) => {
      if (e.statusCode === 404 || e.statusCode === 410) await sbAdmin().from('push_subscriptions').delete().eq('id', s.id);
      else console.error('Web push delivery failed', { status: e.statusCode, code: e.code });
      return false;
    })));
    return deliveries.some(Boolean);
  } catch (error) {
    console.error('Web push setup failed', { name: error.name, code: error.code });
    return false;
  }
}
export async function notifyUser(userId, text, kind = 'status', refId = null, eventKey = null, { push = true, queuePush = false, messageId = null } = {}) {
  const table = sbAdmin().from('notifications');
  const record = { user_id: userId, kind, ref_id: refId, message_id: messageId, text };
  const result = eventKey
    ? await table.upsert({
      ...record,
      id: crypto.createHash('sha256').update(`rigr-notification:${userId}:${eventKey}`).digest('hex').slice(0, 32),
    }, { onConflict: 'id', ignoreDuplicates: true }).select('id')
    : await table.insert(record).select('id');
  if (result.error) {
    console.error('In-app notification insert failed', { code: result.error.code, kind });
    return false;
  }
  if (!result.data?.length) return true;
  const notificationId = result.data[0].id;
  if (queuePush) {
    const queued = await sbAdmin().from('notification_outbox').insert({
      notification_id: notificationId, user_id: userId, kind, ref_id: refId, message_id: messageId, text,
    });
    if (queued.error) console.error('Notification push queue insert failed', { code: queued.error.code, kind });
  }
  if (push) {
    const url = notificationPath(kind, refId);
    const params = new URLSearchParams({ notification: notificationId });
    if (refId) params.set('notification_ref', refId);
    if (messageId) params.set('notification_message', messageId);
    if (kind) params.set('notification_kind', kind);
    await pushTo(userId, 'RIGR', text, url + (url.includes('?') ? '&' : '?') + params.toString());
  }
  return true;
}

export function notificationPath(kind, refId) {
  if (refId && ['reply', 'mention'].includes(kind)) return `/app/community/t/${refId}`;
  if (['admin_machine', 'admin_technician', 'admin_operator', 'admin_parking'].includes(kind)) {
    const tab = { admin_machine: 'machines', admin_technician: 'tech', admin_operator: 'operator', admin_parking: 'parking' }[kind];
    return `/admin?tab=${tab}`;
  }
  if (kind?.startsWith('request_')) return '/app/parking';
  if (kind === 'status' && refId) return '/app/equipment';
  return '/app/me';
}

// Meta can echo arbitrary template parameters. Keep only diagnostic words,
// even when the returned text contains unfamiliar identifiers or credentials.
const metaWords = new Set(`
  a access account accounts action active allowed an and api app application approved are as assigned
  authentication authorization authorized available be behalf billing blocked business by can cannot
  cloud code connected could current denied disabled do does expired exist exists failed for from
  granted has have in incorrect invalid is language limit linked manage management message messages
  messaging missing name necessary no not number of on only or parameter parameters payment permission
  permissions phone please policy provided rate reached recipient registered request requested required
  restricted send sending sent service status supported template templates the this to token translation
  unable unavailable use user valid verified was whatsapp whatsapp_business_messaging whatsapp_business_management
  with you your
`.trim().split(/\s+/));

function metaDiagnostic(value, secrets) {
  if (typeof value !== 'string') return null;
  let text = value.slice(0, 1024).replace(/^\(#\d+\)\s*/, '');
  for (const secret of secrets) {
    if (secret) text = text.replaceAll(secret, ' [redacted] ');
  }
  return text.trim().split(/\s+/).map((word) => {
    const key = word.replace(/[.,:]$/, '').toLowerCase();
    return metaWords.has(key) ? word : '[redacted]';
  }).join(' ').replace(/\[redacted\](?: \[redacted\])+/g, '[redacted]').slice(0, 400) || null;
}

export async function whatsappTemplate(to, template, params, { button = false, lang = 'en' } = {}) {
  const token = env('WHATSAPP_TOKEN').trim();
  const phoneNumberId = env('WHATSAPP_PHONE_NUMBER_ID').trim();
  if (!token || !phoneNumberId) {
    throw Object.assign(new Error('Server misconfiguration: WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required.'), { status: 500 });
  }
  if (!template?.trim()) {
    throw Object.assign(new Error('Server misconfiguration: WHATSAPP_OTP_TEMPLATE is required.'), { status: 500 });
  }
  const apiVersion = env('WHATSAPP_API_VERSION', 'v27.0').trim().replace(/^v?/, 'v');
  const res = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to, type: 'template',
      template: { name: template.trim(), language: { code: lang.trim() }, components: [
        { type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p) })) },
        ...(button ? [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(params[0]) }] }] : []),
      ] },
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const error = body?.error;
    const metaCode = Number.isInteger(error?.code) ? error.code : null;
    const metaSubcode = Number(error?.error_subcode) || null;
    const secrets = [token, String(to), ...params.map(String)];
    const trace = error?.fbtrace_id;
    console.error('WhatsApp API rejected message', {
      status: res.status, metaCode, metaSubcode,
      traceId: typeof trace === 'string' && /^[\w-]{1,128}$/.test(trace)
        && !secrets.some((s) => s && trace.includes(s)) ? trace : null,
      metaType: ['OAuthException', 'GraphMethodException', 'FacebookApiException'].includes(error?.type)
        ? error.type : null,
      metaMessage: metaDiagnostic(error?.message, secrets),
      metaDetails: metaDiagnostic(error?.error_data?.details, secrets),
    });
    throw Object.assign(new Error(`WhatsApp API rejected the message (${res.status}).`), {
      status: 502, metaCode, metaSubcode,
    });
  }
}

export async function twilioSms(to, body) {
  const accountSid = env('TWILIO_ACCOUNT_SID').trim();
  const authToken = env('TWILIO_AUTH_TOKEN').trim();
  const from = env('TWILIO_FROM_NUMBER').trim();
  const messagingServiceSid = env('TWILIO_MESSAGING_SERVICE_SID').trim();
  if (!accountSid || !authToken || (!from && !messagingServiceSid)) {
    throw Object.assign(new Error('Server misconfiguration: Twilio SMS settings are required.'), { status: 500 });
  }
  const form = new URLSearchParams({ To: `+${String(to).replace(/^\+/, '')}`, Body: body });
  if (messagingServiceSid) form.set('MessagingServiceSid', messagingServiceSid);
  else form.set('From', from);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: { authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    console.error('Twilio SMS rejected message', { status: res.status, code: data?.code, moreInfo: data?.more_info });
    throw Object.assign(new Error(`Twilio SMS rejected the message (${res.status}).`), { status: 502, providerCode: data?.code });
  }
}

export async function brevoSms(to, body) {
  const apiKey = env('BREVO_API_KEY').trim();
  const sender = env('BREVO_SMS_SENDER').trim();
  if (!apiKey || !sender) {
    throw Object.assign(new Error('Server misconfiguration: Brevo SMS settings are required.'), { status: 500 });
  }
  const res = await fetch('https://api.brevo.com/v3/transactionalSMS/send', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { accept: 'application/json', 'api-key': apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ sender, recipient: String(to).replace(/^\+/, ''), content: body, type: 'transactional', tag: 'rigr-otp' }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    console.error('Brevo SMS rejected message', { status: res.status, code: data?.code });
    throw Object.assign(new Error(`Brevo SMS rejected the message (${res.status}).`), { status: 502, providerCode: data?.code });
  }
}

// Scheduled jobs must not be repeatable by anyone who finds their address: each may run only once per interval.
export async function claimRun(name, minHours) {
  const sb = sbAdmin();
  await sb.from('job_runs').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true });
  const cutoff = new Date(Date.now() - minHours * 3600e3).toISOString();
  const { data } = await sb.from('job_runs').update({ last_run: new Date().toISOString() }).eq('name', name).lt('last_run', cutoff).select('name');
  return !!data?.length;
}
