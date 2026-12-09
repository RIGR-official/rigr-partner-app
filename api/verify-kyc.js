import { audit, authed, env, fail, json, sbAdmin, throttle } from '../server/_lib.js';
import { validGstin, validPan } from '../src/lib/validate.js';

const SYSTEM = `You are a strict KYC verification agent for RIGR (an Indian heavy-equipment rental platform).
Open and inspect the applicant's business_name, pan, gstin, city, AND the actual uploaded document images/PDFs.
Respond ONLY with valid JSON: {"approved": boolean, "reason": string}.
Strictly REJECT if ANY document is:
1. Blurred, out of focus, or low resolution.
2. Has details that are not clearly visible or unreadable.
3. Has any words/numbers hidden, erased, torn, cropped, covered, or tampered with.
4. Blank, unrelated, mismatched with the applicant's business_name/PAN/GSTIN, or fake.
Approve ONLY if all documents are sharp, completely legible, intact, and match the applicant details.`;

function detectMime(buf) {
  if (buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return 'application/pdf';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!ctx) return fail(401, 'Please log in.');
    const { profile } = ctx;
    if (!throttle(`kyc:${profile.id}`, 5, 3600e3)) return fail(429, 'Too many verification attempts. Try again later.');

    const sb = sbAdmin();
    // If previously rejected by AI, route 2nd+ submission directly to manual admin review
    const { count: prevRejects } = await sb
      .from('audit_log')
      .select('*', { count: 'exact', head: true })
      .eq('actor_id', profile.id)
      .eq('action', 'ai_reject_kyc');
    if (profile.status === 'rejected' || (prevRejects || 0) >= 1) {
      await sb.from('profiles').update({ status: 'pending', reject_reason: null }).eq('id', profile.id);
      return json({ approved: false, pending: true, reason: 'Queued for manual admin review.' });
    }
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
      if (!mime || buf.length < 10240 || buf.length > 1048576) {
        const reason = `Invalid ${d.kind} file (must be 10 KB–1 MB JPG, PNG, WebP, or PDF).`;
        await sb.from('profiles').update({ status: 'rejected', reject_reason: reason }).eq('id', profile.id);
        return json({ approved: false, reason });
      }
      docBlocks.push({ type: 'text', text: `Document kind: ${d.kind}` });
      if (mime === 'application/pdf') {
        docBlocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } });
      } else {
        docBlocks.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${buf.toString('base64')}` } });
      }
    }

    // Verify GSTIN via external GST API if provided
    const gstKey = env('GST_API_KEY');
    if (profile.gstin && gstKey) {
      try {
        const gRes = await fetch(`https://sheet.gstincheck.co.in/check/${encodeURIComponent(gstKey)}/${encodeURIComponent(profile.gstin)}`, {
          signal: AbortSignal.timeout(10000),
        });
        if (gRes.ok) {
          const gData = await gRes.json();
          if (gData && gData.flag === false) {
            const gstReason = 'GSTIN verification failed: invalid or inactive GST number.';
            await sb.from('profiles').update({ status: 'rejected', reject_reason: gstReason }).eq('id', profile.id);
            return json({ approved: false, reason: gstReason });
          }
        }
      } catch { /* if GST API times out, continue to AI/manual review */ }
    }

    // Fail closed: never auto-approve if AI verification is unconfigured or errors
    const apiKey = env('OPENAI_API_KEY');
    if (!apiKey) {
      await sb.from('profiles').update({ status: 'pending', reject_reason: null }).eq('id', profile.id);
      return json({ approved: false, pending: true, reason: 'Queued for manual review.' });
    }

    let approved = false;
    let reason = '';
    let evaluated = false;
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: env('OPENAI_MODEL', 'gpt-4o-mini'),
          max_tokens: 200,
          temperature: 0,
          messages: [
            { role: 'system', content: SYSTEM },
            {
              role: 'user',
              content: [
                { type: 'text', text: JSON.stringify({ business_name: profile.business_name, pan: profile.pan, gstin: profile.gstin || null, city: profile.city }) },
                ...docBlocks,
              ],
            },
          ],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const raw = (data?.choices?.[0]?.message?.content || '').trim();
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
}
