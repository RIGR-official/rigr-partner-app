// Weekly WhatsApp digest (Monday, 9:30 IST) for owners who opted in. Needs an approved template; skipped until configured.
import { claimRun, env, sbAdmin, whatsappTemplate } from './_lib.js';

export const config = { schedule: '0 4 * * 1' };

export default async (req) => {
  const secret = env('CRON_SECRET');
  if (!secret && env('CONTEXT') === 'production') return new Response('forbidden', { status: 403 });
  if (secret && req?.headers?.get('x-cron-secret') !== secret) return new Response('forbidden', { status: 403 });
  if (!(await claimRun('digest', 150))) return new Response('already ran recently');
  const template = env('WHATSAPP_DIGEST_TEMPLATE');
  if (!template || !env('WHATSAPP_TOKEN')) return new Response('digest not configured');
  const sb = sbAdmin();
  const since = new Date(Date.now() - 7 * 86400e3).toISOString();
  const { count: posts } = await sb.from('threads').select('*', { count: 'exact', head: true }).eq('status', 'ok').gte('created_at', since);
  const { count: fixes } = await sb.from('messages').select('*', { count: 'exact', head: true }).eq('solved', true).gte('created_at', since);
  const { data: owners } = await sb.from('profiles').select('mobile').in('role', ['owner', 'vendor']).eq('status', 'approved').eq('digest_opt_in', true).not('mobile', 'is', null).limit(500);
  let sent = 0;
  for (const o of owners || []) { try { await whatsappTemplate(o.mobile, template, [posts || 0, fixes || 0]); sent++; } catch { /* continue */ } }
  return new Response(`sent ${sent}`);
};
