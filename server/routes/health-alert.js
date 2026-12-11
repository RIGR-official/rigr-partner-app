// Daily check (9:00 IST). If anything is amber or red, RIGR's admin is told on WhatsApp so nothing runs out unnoticed.
// Needs ADMIN_ALERT_MOBILE and an approved template WHATSAPP_ALERT_TEMPLATE with one text variable. Skipped until configured.
import { claimRun, cronAuthorized, env, sbAdmin, whatsappTemplate } from '../_lib.js';
import { evaluateHealth } from '../../shared/health.js';

export async function GET(req) {
  if (!cronAuthorized(req)) return new Response('forbidden', { status: 403 });
  if (!(await claimRun('health-alert', 20))) return new Response('already ran recently');
  const sb = sbAdmin();
  const month = new Date().toISOString().slice(0, 7);
  const count = async (q) => (await q).count || 0;
  const head = { count: 'exact', head: true };
  const [free, taken, pending, owners, held1, held2, flagged, parkingOld] = await Promise.all([
    count(sb.from('alias_pool').select('*', head).eq('status', 'free')), count(sb.from('alias_pool').select('*', head).eq('status', 'taken')),
    sb.from('profiles').select('created_at').eq('status', 'pending').order('created_at').limit(500),
    count(sb.from('profiles').select('*', head).in('role', ['owner', 'vendor'])),
    count(sb.from('threads').select('*', head).eq('status', 'held')), count(sb.from('messages').select('*', head).eq('status', 'held')),
    count(sb.from('equipment_photos').select('*', head).eq('flagged', true)),
    count(sb.from('parking_requests').select('*', head).eq('status', 'requested').lt('created_at', new Date(Date.now() - 2 * 86400e3).toISOString())),
    sb.from('rigr_auth_attempts').delete().lt('attempted_at', new Date(Date.now() - 2 * 3600e3).toISOString()),
    sb.from('rigr_password_attempts').delete()
      .lt('updated_at', new Date(Date.now() - 86400e3).toISOString())
      .or(`active_until.is.null,active_until.lt.${new Date().toISOString()}`),
  ]);
  const { data: tech } = await sb.from('technician_requests').select('id').eq('status', 'requested').lt('created_at', new Date(Date.now() - 4 * 3600e3).toISOString());
  const { data: usage } = await sb.from('usage_counter').select('calls').eq('month', month).maybeSingle();
  const { data: sizes } = await sb.rpc('storage_and_db_bytes').catch(() => ({ data: null }));
  const { data: set } = await sb.from('limits').select('*');
  const oldest = pending.data?.[0] ? (Date.now() - new Date(pending.data[0].created_at)) / 3600e3 : 0;
  const alerts = evaluateHealth({
    names_free: free, names_taken: taken, storage_bytes: sizes?.storage_bytes || 0, db_bytes: sizes?.db_bytes || 0, owners_total: owners,
    owners_pending: pending.data?.length || 0, oldest_pending_hours: oldest, tech_overdue: tech?.length || 0, ai_calls: usage?.calls || 0,
    held_items: held1 + held2, flagged_photos: flagged, parking_old: parkingOld,
  }, Object.fromEntries((set || []).map((r) => [r.key, Number(r.value)])));
  if (!alerts.length) return new Response('all clear');
  if (!env('ADMIN_ALERT_MOBILE') || !env('WHATSAPP_ALERT_TEMPLATE')) return new Response(`alerts: ${alerts.length} (no alert number configured)`);
  const text = alerts.slice(0, 4).map((a) => a.title).join('; ');
  await whatsappTemplate(env('ADMIN_ALERT_MOBILE'), env('WHATSAPP_ALERT_TEMPLATE'), [text]).catch(() => {});
  return new Response(`alerted: ${alerts.length}`);
}
