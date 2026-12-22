import { MAX_REGISTRATION_DOCUMENT_BYTES } from '../shared/registrationDocuments.js';
import { crossCheckDocument, documentMime, extractKycDocument, extractionHash, failedKycDocument, kycExtractionVersion } from './_kycExtraction.js';

const failure = (status, message) => Object.assign(new Error(message), { status });

export async function getOrExtractKycDocument(sb, doc, profile) {
  const owner = profile.id;
  if (!doc?.path.startsWith(owner + '/') || doc.path.includes('..')) throw failure(404, 'Document not found.');
  const { data: file, error: downloadError } = await sb.storage.from('owner-docs').download(doc.path);
  if (downloadError || !file) throw failure(503, 'Could not read the uploaded document.');
  const bytes = Buffer.from(await file.arrayBuffer());
  const hash = extractionHash(bytes);
  const model = kycExtractionVersion(doc.kind);
  const { data: cached, error: cacheError } = await sb.from('kyc_document_extractions')
    .select('extracted,content_hash,model,source_path').eq('document_id', doc.id).maybeSingle();
  if (cacheError) throw failure(503, 'Document extraction storage is not ready. Apply the KYC extraction migration.');
  let extracted = cached?.content_hash === hash && cached.model === model && cached.source_path === doc.path ? cached.extracted : null;
  if (!extracted && file.size > MAX_REGISTRATION_DOCUMENT_BYTES) extracted = failedKycDocument('file_too_large');
  if (!extracted) {
    try { documentMime(bytes); } catch { extracted = failedKycDocument('unsupported_file'); }
  }
  if (!extracted) {
    const { data: reserved, error: reserveError } = await sb.rpc('reserve_kyc_extraction', { p_owner: owner, p_document: doc.id });
    if (reserveError) throw failure(503, 'Could not check the document extraction limit.');
    if (!reserved) throw failure(429, 'Too many document checks. Please try again later.');
    extracted = await extractKycDocument(bytes, doc.kind);
  }
  const { data: current, error: changed } = await sb.from('kyc_documents')
    .select('path').eq('id', doc.id).eq('owner_id', owner).maybeSingle();
  if (changed || current?.path !== doc.path) throw failure(409, 'Your document changed. Please check the replacement document.');
  const row = {
    document_id: doc.id, owner_id: owner, source_path: doc.path, content_hash: hash,
    model, extracted, checks: crossCheckDocument(extracted, doc.kind, profile), checked_at: new Date().toISOString(),
  };
  const { error: saveError } = await sb.from('kyc_document_extractions').upsert(row, { onConflict: 'document_id' });
  if (saveError) throw failure(503, 'Could not save document extraction results.');
  return row;
}
