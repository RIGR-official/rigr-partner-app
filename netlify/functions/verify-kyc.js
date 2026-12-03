import { audit, authed, env, fail, json, sbAdmin, throttle } from './_lib.js';
import { validGstin, validPan } from '../../src/lib/validate.js';

const SYSTEM = `You are a strict KYC verification agent for RIGR (an Indian heavy-equipment rental platform).
Inspect the applicant's business_name, pan, gstin, city, AND the actual uploaded document images/PDFs.
Respond ONLY with valid JSON: {"approved": boolean, "reason": string}.
Approve ONLY if business_name, PAN, GSTIN (if provided), and all uploaded KYC documents appear genuine, legible, and consistent with the applicant details.
Reject with a clear reason if any document is blank, unrelated, unreadable, tampered, mismatched, or fake.`;

function detectMime(buf) {
  if (buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return 'application/pdf';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export default async (req) => {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!ctx) return fail(401, 'Please log in.');
    const { profile } = ctx;
    if (!throttle(`kyc:${profile.id}`, 5, 3600e3)) return fail(429, 'Too many verification attempts. Try again later.');

    const sb = sbAdmin();
    const gstErr = profile.gstin ? validGstin(profile.gstin, profile.pan) : '';
    if (!profile.business_name?.trim() || !validPan(profile.pan) || gstErr) {
      const reason = gstErr || 'Invalid business name, PAN, or GSTIN format.';
      await sb.from('profiles').update({ status: 'rejected', reject_reason: reason }).eq('id', profile.id);
      return json({ approved: false, reason });
    }

    const { data: docs } = await sb.from('kyc_documents').select('kind,path').eq('owner_id', profile.id);
    if (!docs || docs.length === 0 || !docs.some((d) => d.kind === 'pan')) {
      const reason = 'Please upload your PAN and required KYC documents.';
      await sb.from('profiles').update({ status: 'rejected', reject_reason: reason }).eq('id', profile.id);
      return json({ approved: false, reason });
    }

    // Download and verify magic bytes + size of every uploaded document
    const docBlocks = [];
    for (const d of docs.slice(0, 6)) {
      if (typeof d.path !== 'string' || !d.path.startsWith(`${profile.id}/`) || d.path.includes('..')) {
        const reason = 'Invalid document path.';
        await sb.from('profiles').update({ status: 'rejected', reject_reason: reason }).eq('id', profile.id);
        return json({ approved: false, reason });
      }
      const { data: file, error: dlErr } = await sb.storage.from('owner-docs').download(d.path);
      if (dlErr || !file) {
        const reason = `Could not read uploaded ${d.kind} document.`;
        await sb.from('profiles').update({ status: 'rejected', reject_reason: reason }).eq('id', profile.id);
        return json({ approved: false, reason });
      }
      const buf = Buffer.from(await file.arrayBuffer());
      const mime = detectMime(buf);
      if (!mime || buf.length < 1024 || buf.length > 4.5e6) {
        const reason = `Invalid or corrupt ${d.kind} file. Upload a clear JPG, PNG, WebP, or PDF.`;
        await sb.from('profiles').update({ status: 'rejected', reject_reason: reason }).eq('id', profile.id);
        return json({ approved: false, reason });
      }
      docBlocks.push({ type: 'text', text: `Document kind: ${d.kind}` });
      if (mime === 'application/pdf') {
        docBlocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } });
      } else {
        docBlocks.push({ type: 'image', source: { type: 'base64', media_type: mime, data: buf.toString('base64') } });
      }
    }

    // Fail closed: never auto-approve if AI verification is unconfigured or errors
    const apiKey = env('ANTHROPIC_API_KEY');
    if (!apiKey) {
      await sb.from('profiles').update({ status: 'pending', reject_reason: null }).eq('id', profile.id);
      return json({ approved: false, pending: true, reason: 'Queued for manual review.' });
    }

    let approved = false;
    let reason = '';
    let evaluated = false;
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({
          model: env('ANTHROPIC_MODEL', 'claude-haiku-5-5'),
          max_tokens: 200,
          temperature: 0,
          system: SYSTEM,
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: JSON.stringify({ business_name: profile.business_name, pan: profile.pan, gstin: profile.gstin || null, city: profile.city }) },
              ...docBlocks,
            ],
          }],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const raw = (data?.content || []).map((c) => c.text || '').join('').trim();
        const match = /\{[\s\S]*?\}/.exec(raw);
        if (match) {
          const parsed = JSON.parse(match[0]);
          if (typeof parsed.approved === 'boolean') {
            approved = parsed.approved;
            reason = String(parsed.reason || '');
            evaluated = true;
          }
        }
      }
    } catch { /* fall through: fail closed to pending manual review */ }

    if (!evaluated) {
      await sb.from('profiles').update({ status: 'pending', reject_reason: null }).eq('id', profile.id);
      return json({ approved: false, pending: true, reason: 'Verification timed out. Queued for manual review.' });
    }

    if (approved) {
      await sb.from('profiles').update({ status: 'approved', role: 'vendor', reject_reason: null }).eq('id', profile.id);
      await audit(profile.id, 'ai_approve_kyc', profile.id);
      return json({ approved: true });
    }

    const rejectMsg = reason || 'KYC documents or details could not be verified.';
    await sb.from('profiles').update({ status: 'rejected', reject_reason: rejectMsg }).eq('id', profile.id);
    await audit(profile.id, 'ai_reject_kyc', profile.id);
    return json({ approved: false, reason: rejectMsg });
  } catch (e) {
    return fail(e.status || 500, e.message || 'Verification failed.');
  }
};
