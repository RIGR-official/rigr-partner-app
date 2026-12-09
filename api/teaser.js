// The only data a logged-out visitor can ever receive: real enquiry counts, and only for categories above 12.
import { sbAdmin } from '../server/_lib.js';

export async function GET() {
  let enquiries = [];
  try {
    const sb = sbAdmin();
    const { data: latest } = await sb.from('enquiry_weekly').select('week_start').order('week_start', { ascending: false }).limit(1);
    if (latest?.[0]) {
      const { data } = await sb.from('enquiry_weekly').select('category, total').eq('week_start', latest[0].week_start).gt('total', 12).order('total', { ascending: false }).limit(6);
      enquiries = data || [];
    }
  } catch { /* show the "missing out" box instead */ }
  return new Response(JSON.stringify({ enquiries }), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=60, s-maxage=300' } });
}
