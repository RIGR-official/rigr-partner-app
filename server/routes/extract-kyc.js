import { isSafeStoragePath } from '../../shared/storagePaths.js';
import { authed, fail, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { kycExtractionEnabled } from '../_kycExtraction.js';
import { getOrExtractKycDocument } from '../_storedKycExtraction.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!ctx || !['owner', 'vendor'].includes(ctx.profile.role)) return fail(403, 'Not allowed.');
    if (!kycExtractionEnabled()) return json({ error: 'Document reading is disabled. Please contact support. Your uploads are saved.', code: 'EXTRACTION_DISABLED' }, 503);
    if (!['draft', 'rejected'].includes(ctx.profile.status)) return fail(403, 'Document extraction is only available while registering.');
    if (!throttle(`extract-kyc:${ctx.user.id}`, 30, 3600e3)) return fail(429, 'Too many document checks. Please try again later.');
    const { documentId } = await readJson(req, 200);
    if (typeof documentId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(documentId)) return fail(400, 'Choose an uploaded document.');
    const sb = sbAdmin();
    const { data: doc, error } = await sb.from('kyc_documents').select('id,owner_id,kind,path').eq('id', documentId).eq('owner_id', ctx.user.id).maybeSingle();
    if (error) return fail(503, 'Could not load the uploaded document.');
    if (!doc || !isSafeStoragePath(doc.path, ctx.user.id)) return fail(404, 'Document not found.');
    if (['authority','declaration'].includes(doc.kind)) return json({ enabled: true, status: 'not_required' });
    const { extracted } = await getOrExtractKycDocument(sb, doc, ctx.profile);
    const replacement = !extracted.readable || extracted.visual_issues.length > 0;
    return json({ enabled: true, status: replacement ? 'needs_replacement' : 'processed' });
  } catch (error) {
    return json({ error: error.status ? error.message : 'Document extraction is temporarily unavailable.',
      code: error.code, retry_after: error.retryAfter }, error.status || 503,
      error.retryAfter ? { 'retry-after': String(error.retryAfter) } : {});
  }
}
