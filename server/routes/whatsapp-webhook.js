import { createHmac } from 'node:crypto';
import { env, fail, safeEqual } from '../_lib.js';
import { whatsappDiagnostic } from '../_whatsappDiagnostics.js';

const text = (body) => new Response(body, {
  headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
});

export function GET(req) {
  const token = env('WHATSAPP_WEBHOOK_VERIFY_TOKEN').trim();
  if (!token || token === 'your_generated_token') return fail(503, 'Webhook verification is not configured.');
  const params = new URL(req.url).searchParams;
  const challenge = params.get('hub.challenge');
  if (params.get('hub.mode') !== 'subscribe' || !challenge) return fail(400, 'Invalid verification request.');
  if (!safeEqual(params.get('hub.verify_token') || '', token)) return fail(403, 'Verification failed.');
  // Meta expects the exact challenge bytes, without JSON quotes or a newline.
  return text(challenge);
}

export async function POST(req) {
  const secret = env('WHATSAPP_APP_SECRET').trim();
  if (!secret || secret === 'your_meta_app_secret') return fail(503, 'Webhook signing is not configured.');
  const signature = req.headers.get('x-hub-signature-256') || '';
  if (!/^sha256=[0-9a-f]{64}$/.test(signature)) return fail(403, 'Invalid signature.');

  const raw = Buffer.from(await req.arrayBuffer());
  const expected = createHmac('sha256', secret).update(raw).digest('hex');
  if (!safeEqual(signature.slice(7), expected)) return fail(403, 'Invalid signature.');

  let event;
  try { event = JSON.parse(raw.toString('utf8')); }
  catch { return fail(400, 'Invalid webhook payload.'); }
  if (event?.object !== 'whatsapp_business_account' || !Array.isArray(event.entry)) {
    return fail(400, 'Invalid WhatsApp event.');
  }

  // Summarize delivery reports only. Never log messages, phone numbers or codes.
  const counts = { sent: 0, delivered: 0, read: 0, failed: 0 };
  const errorCodes = new Set();
  for (const entry of event.entry) {
    if (!Array.isArray(entry?.changes)) continue;
    for (const change of entry.changes) {
      if (change?.field !== 'messages' || !Array.isArray(change.value?.statuses)) continue;
      for (const report of change.value.statuses) {
        if (!Object.hasOwn(counts, report?.status)) continue;
        counts[report.status]++;
        const code = report.errors?.[0]?.code;
        if (Number.isInteger(code)) errorCodes.add(code);
      }
    }
  }
  if (Object.values(counts).some(Boolean)) {
    console.info('WhatsApp delivery reports', { ...counts, errorCodes: [...errorCodes] });
    for (const code of errorCodes) {
      console.warn('WhatsApp delivery diagnostic', { stage: 'delivery', metaCode: code, ...whatsappDiagnostic(code) });
    }
  }
  return text('OK');
}
