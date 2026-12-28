import { authorizeDocumentEnvironment, documentVerificationConfig, documentVerificationForProfile, mockProvenance } from './_documentVerificationConfig.js';
import { isSafeStoragePath } from '../shared/storagePaths.js';
import { MAX_REGISTRATION_DOCUMENT_BYTES } from '../shared/registrationDocuments.js';
import { crossCheckDocument, documentMime, extractKycDocument, extractionHash, readPanName, failedKycDocument, kycExtractionVersion } from './_kycExtraction.js';

const failure = (status, message, code = 'EXTRACTION_STORAGE') => Object.assign(new Error(message), { status, code });

const runningExtractions = new Map();
export function getOrExtractKycDocument(sb, doc, profile) {
  const model = kycExtractionVersion(doc?.kind, profile);
  const key = JSON.stringify([profile.id, doc?.id, doc?.path, model]);
  if (runningExtractions.has(key)) return runningExtractions.get(key);
  const job = extractStoredKycDocument(sb, doc, profile, model).catch(error => {
    console.error('KYC extraction failed', { kind: doc?.kind, status: error.status, code: error.code || 'EXTRACTION_STORAGE' });
    throw error;
  }).finally(() => runningExtractions.delete(key));
  runningExtractions.set(key, job);
  return job;
}

async function extractStoredKycDocument(sb, doc, profile, model) {
  const config = documentVerificationForProfile(profile, await authorizeDocumentEnvironment(sb, profile));
  const owner = profile.id;
  if (!isSafeStoragePath(doc?.path, owner)) throw failure(404, 'Document not found.');
  const { data: file, error: downloadError } = await sb.storage.from('owner-docs').download(doc.path);
  if (downloadError || !file) throw failure(503, 'Could not read the uploaded document.');
  const bytes = Buffer.from(await file.arrayBuffer());
  const hash = extractionHash(bytes);
  const { data: cached, error: cacheError } = await sb.from('kyc_document_extractions')
    .select('extracted,content_hash,model,source_path').eq('document_id', doc.id).maybeSingle();
  if (cacheError) throw failure(503, 'Document extraction storage is not ready. Apply the KYC extraction migration.');
  let extracted = cached?.content_hash === hash && cached.model === model && cached.source_path === doc.path ? cached.extracted : null;
  if(extracted?.verification_provenance?.simulated && !documentVerificationConfig().enabled) extracted=null;
  const cache_hit = !!extracted;
  if (!extracted && file.size > MAX_REGISTRATION_DOCUMENT_BYTES) extracted = failedKycDocument('file_too_large');
  if (!extracted) {
    try { documentMime(bytes); } catch { extracted = failedKycDocument('unsupported_file'); }
  }
  if (!extracted) {
    const { data: reserved, error: reserveError } = await sb.rpc('reserve_kyc_extraction', { p_owner: owner, p_document: doc.id });
    if (reserveError) throw failure(503, 'Could not check the document extraction limit.');
    if (!reserved) throw failure(429, 'Too many document checks. Please try again later.', 'EXTRACTION_ACCOUNT_LIMIT');
    extracted = await extractKycDocument(bytes, doc.kind, profile);
  }
  if (config.enabled && !extracted.verification_provenance) {
    extracted = { ...extracted, verification_provenance: mockProvenance(config) };
  }
  const { data: current, error: changed } = await sb.from('kyc_documents')
    .select('path').eq('id', doc.id).eq('owner_id', owner).maybeSingle();
  if (changed || current?.path !== doc.path) throw failure(409, 'Your document changed. Please check the replacement document.');
  const row = {
    document_id: doc.id, owner_id: owner, source_path: doc.path, content_hash: hash,
    model, cache_hit, extracted, checks: crossCheckDocument(extracted, doc.kind, profile), checked_at: new Date().toISOString(),
  };
  const { error: saveError } = await sb.from('kyc_document_extractions').upsert(row, { onConflict: 'document_id' });
  if (saveError) throw failure(503, 'Could not save document extraction results.');
  return row;
}

// The primary extraction remains immutable during this advisory second read.
export async function advisoryPanRead(sb, owner, doc, row, read = readPanName) {
  await authorizeDocumentEnvironment(sb, {id:owner});
  if (!row?.content_hash || row.source_path !== doc?.path || !isSafeStoragePath(doc?.path, owner)) return 'unavailable';
  const key = { owner_id: owner, model: row.model, content_hash: row.content_hash };
  try {
    const { error } = await sb.from('vendor_pan_reads').insert(key);
    if (error) return error.code === '23505' ? 'already_requested' : 'unavailable';
    const { data: reserved } = await sb.rpc('reserve_kyc_extraction', { p_owner: owner, p_document: doc.id });
    if (!reserved) return 'quota_limited';
    const { data: file } = await sb.storage.from('owner-docs').download(doc.path);
    if (!file || file.size > MAX_REGISTRATION_DOCUMENT_BYTES) return 'unavailable';
    const bytes = Buffer.from(await file.arrayBuffer());
    if (extractionHash(bytes) !== row.content_hash) return 'changed';
    const holder_name = await read(bytes, { business_type: row.extracted?.verification_provenance?.businessType });
    const state = !holder_name ? 'uncertain' : holder_name === row.extracted.holder_name ? 'same' : 'different';
    const saved = await sb.from('vendor_pan_reads').update({ holder_name, state }).match(key);
    return saved.error ? 'unavailable' : state;
  } catch { return 'unavailable'; }
}
