import { authed, env, fail, json, sbAdmin } from './_lib.js';
import { validPan, validGst } from '../../src/lib/validate.js';

const SYSTEM = `You are a strict KYC verification agent for RIGR (an Indian heavy-equipment rental platform).
Check the applicant's business_name, pan, gst (optional), city, and uploaded kyc_documents list.
Respond ONLY with valid JSON: {"approved": boolean, "reason": string}.
Approve if business_name is realistic, PAN is valid, GST (if provided) is valid, and required documents (pan, and gst or bank) are uploaded.
Reject with a clear reason if any detail looks fake, gibberish, mismatched, or incomplete.`;

export default async (req) => {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!ctx) return fail(401, 'Please log in.');
    const { profile } = ctx;
    const sb = sbAdmin();
    const { data: docs } = await sb.from('kyc_documents').select('kind,path').eq('owner_id', profile.id);

    if (!profile.business_name?.trim() || !validPan(profile.pan) || (profile.gst && !validGst(profile.gst))) {
      const reason = 'Invalid business name, PAN, or GST format.';
      await sb.from('profiles').update({ status: 'rejected', reject_reason: reason }).eq('id', profile.id);
      return json({ approved: false, reason });
    }
    if (!docs || docs.length === 0) {
      const reason = 'Please upload your KYC documents.';
      await sb.from('profiles').update({ status: 'rejected', reject_reason: reason }).eq('id', profile.id);
      return json({ approved: false, reason });
    }

    let approved = true;
    let reason = '';
    const apiKey = env('ANTHROPIC_API_KEY');
    if (apiKey) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({
          model: env('ANTHROPIC_MODEL', 'claude-haiku-5-5'),
          max_tokens: 200,
          temperature: 0,
          system: SYSTEM,
          messages: [{ role: 'user', content: JSON.stringify({ business_name: profile.business_name, pan: profile.pan, gst: profile.gst, city: profile.city, docs }) }],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const raw = (data?.content || []).map((c) => c.text || '').join('').trim();
        try {
          const parsed = JSON.parse(raw);
          approved = !!parsed.approved;
          reason = String(parsed.reason || '');
        } catch { /* fallback to format check */ }
      }
    }

    if (approved) {
      await sb.from('profiles').update({ status: 'approved', role: 'vendor', reject_reason: null }).eq('id', profile.id);
      return json({ approved: true });
    }
    const rejectMsg = reason || 'KYC details could not be verified.';
    await sb.from('profiles').update({ status: 'rejected', reject_reason: rejectMsg }).eq('id', profile.id);
    return json({ approved: false, reason: rejectMsg });
  } catch (e) {
    return fail(e.status || 500, e.message || 'Verification failed.');
  }
};
