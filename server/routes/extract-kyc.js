import { authed, fail, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { crossCheckDocument, documentMime, extractKycDocument, extractionHash, failedKycDocument, kycExtractionEnabled, kycExtractionVersion } from '../_kycExtraction.js';
import { MAX_REGISTRATION_DOCUMENT_BYTES } from '../../shared/registrationDocuments.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!ctx || !['owner', 'vendor'].includes(ctx.profile.role)) return fail(403, 'Not allowed.');
    if (!kycExtractionEnabled()) return fail(503, 'Document verification is temporarily unavailable. Your uploads are saved.');
    if (!['draft', 'rejected'].includes(ctx.profile.status)) return fail(403, 'Document extraction is only available while registering.');
    if (!throttle(`extract-kyc:${ctx.user.id}`, 30, 3600e3)) return fail(429, 'Too many document checks. Please try again later.');
    const { documentId } = await readJson(req, 200);
    if (typeof documentId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(documentId)) return fail(400, 'Choose an uploaded document.');
    const sb = sbAdmin();
    const { data: doc, error } = await sb.from('kyc_documents').select('id,owner_id,kind,path').eq('id', documentId).eq('owner_id', ctx.user.id).maybeSingle();
    if (error) return fail(503, 'Could not load the uploaded document.');
    if (!doc || !doc.path.startsWith(`${ctx.user.id}/`) || doc.path.includes('..')) return fail(404, 'Document not found.');
    if (doc.kind === 'authority') return fail(400, 'RIGR staff review signing authority documents.');
    const { data: file, error: downloadError } = await sb.storage.from('owner-docs').download(doc.path);
    if (downloadError || !file) return fail(503, 'Could not read the uploaded document.');
    const bytes = Buffer.from(await file.arrayBuffer());
    const hash = extractionHash(bytes);
    const model = kycExtractionVersion();
    const { data: cached, error: cacheError } = await sb.from('kyc_document_extractions').select('extracted,content_hash,model,source_path').eq('document_id', doc.id).maybeSingle();
    if (cacheError) return fail(503, 'Document extraction storage is not ready. Apply the KYC extraction migration.');
    let extracted = cached?.content_hash === hash && cached.model === model && cached.source_path === doc.path ? cached.extracted : null;
    if (!extracted && file.size > MAX_REGISTRATION_DOCUMENT_BYTES) extracted = failedKycDocument('file_too_large');
    if (!extracted) {
      try { documentMime(bytes); } catch { extracted = failedKycDocument('unsupported_file'); }
    }
    if (!extracted) {
      const { data: reserved, error: reserveError } = await sb.rpc('reserve_kyc_extraction', { p_owner: ctx.user.id, p_document: doc.id });
      if (reserveError) return fail(503, 'Could not check the document extraction limit.');
      if (!reserved) return fail(429, 'Too many document checks. Please try again later.');
      extracted = await extractKycDocument(bytes, doc.kind);
    }
    // Do not attach results to a document replaced while extraction was running.
    const { data: current, error: changed } = await sb.from('kyc_documents').select('path').eq('id', doc.id).eq('owner_id', ctx.user.id).maybeSingle();
    if (changed || current?.path !== doc.path) return fail(409, 'Your document changed. Please check the replacement document.');
    const checks = crossCheckDocument(extracted, doc.kind, ctx.profile);
    const { error: saveError } = await sb.from('kyc_document_extractions').upsert({
      document_id: doc.id, owner_id: ctx.user.id, source_path: doc.path, content_hash: hash,
      model, extracted, checks, checked_at: new Date().toISOString(),
    }, { onConflict: 'document_id' });
    if (saveError) return fail(503, 'Could not save document extraction results.');
    return json({ enabled: true, status: 'processed' });
  } catch (error) {
    return fail(error.status || 503, error.status ? error.message : 'Document extraction is temporarily unavailable.');
  }
}
