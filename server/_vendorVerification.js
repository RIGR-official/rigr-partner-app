import { isDeepStrictEqual } from 'node:util';
import { env, pushTo, whatsappTemplate } from './_lib.js';
import { kycExtractionEnabled, kycExtractionVersion } from './_kycExtraction.js';
import { getOrExtractKycDocument } from './_storedKycExtraction.js';
import { verifyRegistrationGst } from './_gstVerification.js';
import { businessNameKey, compareGstAddress, exactNameKey, matchesProprietorBankTitle } from './_vendorKycMatching.js';
import { requiredRegistrationDocuments } from '../shared/registrationDocuments.js';
import { businessKyc, checkBusinessKyc, requiresRepresentativeProof } from '../shared/vendorBusinessKyc.js';
import { normMobile, validGstin, validPan } from '../src/lib/validate.js';

const identifier = value => String(value || '').replace(/\s/g, '').toUpperCase();
const matches = (value, ...expected) => !!exactNameKey(value) && expected.some(name => exactNameKey(value) === exactNameKey(name));
const matchesBusiness = (value, ...expected) => {
  const key = businessNameKey(value);
  return !!key && expected.some(name => businessNameKey(name) === key);
};
const rules = {
  pan: { label: 'PAN card', types: ['pan'], fields: ['pan', 'holder_name'] },
  gst: { label: 'GST certificate', types: ['gst'], fields: ['gstin', 'address'] },
  cheque: { label: 'bank proof', types: ['bank'], fields: ['account_number', 'ifsc', 'holder_name'] },
  address: { label: 'address proof', types: ['rent_agreement', 'electricity_bill', 'msme'], fields: ['address'] },
};
const typeLabels = {
  pan: 'a PAN card', gst: 'a GST registration certificate', bank: 'a bank document',
  rent_agreement: 'a rent agreement', electricity_bill: 'an electricity bill', msme: 'an MSME certificate',
};
const visualReasons = {
  unreadable: 'is unreadable', missing_or_extra_page: 'has a missing, duplicate or unrelated page',
  covered_fields: 'has covered or cut-off information', visible_tampering: 'has visible signs of alteration',
  sample_document: 'is marked as a sample', unverified_digital_original: 'needs independent digital verification',
  file_too_large: 'exceeds 1 MB', unsupported_file: 'has an unsupported or unreadable file format',
};

export function registrationSnapshot(profile, documents) {
  return {
    pan: profile.pan ?? null, gstin: profile.gstin ?? null, business_name: profile.business_name ?? null,
    mobile: profile.contact_mobile ?? profile.mobile ?? null, verified_mobile: profile.mobile ?? null,
    alias_id: profile.alias_id ?? null, status: profile.status,
    ...(Object.hasOwn(profile, 'business_type') ? {
      business_type: profile.business_type, representative_name: profile.representative_name ?? null,
      representative_role: profile.representative_role ?? null,
    } : {}),
    documents: Object.fromEntries(documents.map(doc => [doc.id, { kind: doc.kind, path: doc.path }])),
  };
}

function currentExtraction(doc, extractions) {
  return extractions.find(entry => entry.document_id === doc.id && entry.source_path === doc.path)?.extracted;
}

function exposedField(doc, field) {
  return doc?.readable && !doc.uncertain_fields?.includes(field) ? doc[field]?.trim() || null : null;
}

function documentIssues(kind, doc, deferPanHolder = false) {
  const rule = rules[kind];
  const reasons = doc.visual_issues.flatMap(issue => visualReasons[issue] ? [`The ${rule.label} ${visualReasons[issue]}.`] : []);
  if (doc.readable && !rule.types.includes(doc.document_type)) {
    reasons.push(typeLabels[doc.document_type]
      ? `The ${rule.label} upload looks like ${typeLabels[doc.document_type]}.`
      : `The ${rule.label} upload is the wrong document type.`);
  } else if (kind === 'pan' && doc.readable) {
    if (!exposedField(doc, 'pan')) reasons.push('The PAN number on the PAN card is unreadable, missing or uncertain.');
    if (!deferPanHolder && !exposedField(doc, 'holder_name')) reasons.push('The holder name on the PAN card is unreadable, missing or uncertain.');
  } else if (kind === 'cheque' && doc.readable) {
    if (!exposedField(doc, 'holder_name')) reasons.push('The account holder name on the bank proof is unreadable, missing or uncertain.');
    if (!/^\d{6,34}$/.test(identifier(exposedField(doc, 'account_number')))) {
      reasons.push('The account number on the bank proof is missing, unreadable or invalid.');
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(identifier(exposedField(doc, 'ifsc')))) {
      reasons.push('The IFSC on the bank proof is missing, unreadable or invalid.');
    }
  } else if ((!doc.readable && !reasons.length) || (doc.readable && rule.fields.some(field => !exposedField(doc, field)))) {
    reasons.push(`Required details on the ${rule.label} are unreadable or missing.`);
  }
  return reasons;
}

const canRecheckRejection = profile => profile.status === 'rejected' &&
  /(?:The holder name on the PAN card is unreadable, missing or uncertain|Required details on the PAN card are unreadable or missing)\./u.test(profile.reject_reason || '') &&
  profile.reject_reason.includes('The GST certificate address differs from the GST registry address.') &&
  profile.reject_reason.includes('The bank account holder name differs from the PAN holder and business names.');
const canRecheckBank = profile => profile.status === 'rejected' &&
  /(?:The bank proof has a missing or invalid account number or IFSC|The (?:account number|IFSC) on the bank proof is missing, unreadable or invalid)\./u.test(profile.reject_reason || '');

export async function checkVendorRegistration(profile, documents, extractions, { gstLookup = verifyRegistrationGst } = {}) {
  const hasGst = !!identifier(profile.gstin) || documents.some(doc => doc.kind === 'gst');
  const report = { flow: hasGst ? 'gst' : 'non_gst', checks: {} };
  const { checks } = report;
  const businessError = checkBusinessKyc(profile);
  const authorityRequired = requiresRepresentativeProof(profile.business_type, profile.representative_role);
  if (businessError || requiredRegistrationDocuments(hasGst, authorityRequired).some(kind => !documents.some(doc => doc.kind === kind))) {
    return { decision: 'incomplete', report, reason: businessError || undefined };
  }
  report.businessType = profile.business_type;
  checks.representative = authorityRequired ? 'staff_review_required' : 'proprietor_name_check';
  if (profile.status === 'rejected') {
    const recheckBank = canRecheckBank(profile);
    if (recheckBank || (canRecheckRejection(profile) && !authorityRequired)) {
      const rechecked = await checkVendorDocuments(profile, documents, extractions, report, gstLookup, authorityRequired);
      if (recheckBank && (rechecked.decision === 'manual' || rechecked.decision === 'approve') && checks.cheque_document === 'readable') {
        report.recheckedBankExtraction = true;
        return { ...rechecked, decision: 'manual' };
      }
      if (rechecked.decision === 'manual' && report.reviewReason === 'document_evidence') {
        report.recheckedRejection = true;
        return rechecked;
      }
      if (rechecked.decision === 'retry') return { decision: 'document_checks_unavailable', report };
    }
    return { decision: 'manual', report: { flow: report.flow, businessType: report.businessType, checks: {} } };
  }
  return checkVendorDocuments(profile, documents, extractions, report, gstLookup, authorityRequired);
}

async function checkVendorDocuments(profile, documents, extractions, report, gstLookup, authorityRequired) {
  const hasGst = report.flow === 'gst';
  const { checks } = report;
  const reviewed = documents.filter(doc => Object.hasOwn(rules, doc.kind)).map(doc => ({
    kind: doc.kind, extraction: currentExtraction(doc, extractions),
  }));
  const unchecked = reviewed.some(doc => !Array.isArray(doc.extraction?.visual_issues));
  if (unchecked) return { decision: 'document_checks_unavailable', report };
  const reasons = [];
  const first = kind => reviewed.find(doc => doc.kind === kind)?.extraction;
  const pan = identifier(profile.pan);
  const panDoc = first('pan');
  const gstDoc = first('gst');
  const bankDoc = first('cheque');
  const gstOnFile = gstDoc?.document_type === 'gst' ? identifier(exposedField(gstDoc, 'gstin')) : '';
  const enteredGst = identifier(profile.gstin);
  const gstin = enteredGst || gstOnFile;
  if (!validPan(pan)) reasons.push('The entered PAN is invalid.');
  if (panDoc?.document_type === 'pan' && exposedField(panDoc, 'pan') && identifier(panDoc.pan) !== pan) {
    reasons.push('The PAN on the uploaded card differs from the PAN entered.');
  }
  if (enteredGst && gstOnFile && enteredGst !== gstOnFile) reasons.push('The GSTIN on the certificate differs from the GSTIN entered.');
  if (gstin && (validGstin(gstin) || gstin.startsWith('00'))) reasons.push('The GSTIN is invalid.');
  if (gstin && validPan(pan) && gstin.slice(2, 12) !== pan) reasons.push('The GSTIN is linked to a different PAN.');

  let gst;
  let gstUnavailable = false;
  if (hasGst && gstin && !validGstin(gstin, pan) && !reasons.some(reason => reason === 'The GSTIN is invalid.')) {
    try {
      gst = await gstLookup({ ...profile, gstin }, { includeBusiness: true });
      checks.gst = gst.status;
    } catch (error) {
      if (error.status === 400) reasons.push(error.message.replace(/ Please check.*$| Check.*$/i, ''));
      else gstUnavailable = true;
    }
  }
  const panHolder = panDoc?.document_type === 'pan' ? exposedField(panDoc, 'holder_name') : null;
  const bankHolder = bankDoc?.document_type === 'bank' ? exposedField(bankDoc, 'holder_name') : null;
  const proprietor = profile.business_type === 'proprietor';
  const matchesPanName = proprietor ? matches : matchesBusiness;
  const matchesBankPan = matchesBusiness(bankHolder, panHolder);
  const deferPanHolder = !authorityRequired && gst?.status === 'active' && panDoc?.document_type === 'pan' &&
    identifier(exposedField(panDoc, 'pan')) === pan && panDoc.uncertain_fields.includes('holder_name') &&
    matches(panDoc.holder_name, profile.representative_name) && matches(profile.representative_name, gst.legalName);
  for (const { kind, extraction } of reviewed) {
    const issues = documentIssues(kind, extraction, deferPanHolder);
    checks[`${kind}_document`] = issues.length ? 'failed' : kind === 'pan' && deferPanHolder ? 'staff_review_required' : 'readable';
    reasons.push(...issues);
  }
  const compositeBankTitle = proprietor && matchesProprietorBankTitle(
    bankHolder, panHolder || (deferPanHolder ? gst.legalName : null), profile.business_name, gst?.tradeName,
  );
  if (compositeBankTitle) checks.bank_holder = 'sole_proprietor_title';
  if (!authorityRequired && panHolder && !matches(profile.representative_name, panHolder)) {
    reasons.push('The applicant name differs from the proprietor’s PAN name.');
  }
  if (!proprietor && bankHolder && !matchesBankPan) {
    reasons.push(`The bank account holder differs from the holder of the ${businessKyc[profile.business_type].panLabel}.`);
  }
  if (gst) {
    if (!matchesBusiness(profile.business_name, gst.legalName, gst.tradeName)) reasons.push('The business name differs from the GST legal and trade names.');
    if (panHolder && !matchesPanName(panHolder, gst.legalName)) reasons.push('The PAN holder name differs from the GST legal name.');
    const certificateAddress = exposedField(gstDoc, 'address');
    if (certificateAddress && gst.address) {
      const address = compareGstAddress(certificateAddress, gst.address);
      if (address === 'mismatch') reasons.push('The GST certificate address differs from the GST registry address.');
      if (address === 'registry_less_detailed') checks.gst_address = 'staff_review_required';
    }
    if (!gst.address && !reasons.length) return { decision: 'retry', report };
  }
  if (bankHolder && !matchesBankPan && !compositeBankTitle && !matchesBusiness(bankHolder, profile.business_name, gst?.legalName, gst?.tradeName)) {
    reasons.push('The bank account holder name differs from the PAN holder and business names.');
  }
  if (!hasGst && bankHolder && matchesBusiness(bankHolder, profile.business_name) && !matchesBankPan &&
      !reviewed.some(({ kind, extraction }) => kind === 'address' &&
        matches(exposedField(extraction, 'holder_name'), panHolder) && matchesBusiness(exposedField(extraction, 'business_name'), bankHolder))) {
    reasons.push('The documents do not link the PAN holder to the business bank account.');
  }
  for (const { kind, extraction } of reviewed) {
    if (kind !== 'address' || !extraction?.readable || !rules.address.types.includes(extraction.document_type)) continue;
    const holder = exposedField(extraction, 'holder_name');
    const business = exposedField(extraction, 'business_name');
    if (![holder, business].some(value => matchesPanName(value, panHolder) || matchesBusiness(value, profile.business_name, bankHolder, gst?.legalName, gst?.tradeName))) {
      reasons.push('The address proof does not identify the PAN holder or business.');
    }
  }
  if (reasons.length) return { decision: 'reject', reasons: [...new Set(reasons)], report };
  if (gstUnavailable) return { decision: 'retry', report };
  if (hasGst && !gst) return { decision: 'document_checks_unavailable', report };
  if (deferPanHolder || checks.gst_address === 'staff_review_required') {
    report.reviewReason = 'document_evidence';
    return { decision: 'manual', gstin: gstin || null, report };
  }
  if (authorityRequired || !hasGst) return { decision: 'manual', gstin: gstin || null, report };
  return { decision: 'approve', gstin: gstin || null, report };
}

async function cachedGstLookup(sb, profile, options) {
  const gstin = identifier(profile.gstin);
  const pan = identifier(profile.pan);
  const { data } = await sb.from('vendor_gst_prechecks').select('result').eq('owner_id', profile.id)
    .eq('gstin', gstin).eq('pan', pan).gt('expires_at', new Date().toISOString()).maybeSingle();
  if (data?.result?.status === 'active') return data.result;
  const result = await verifyRegistrationGst(profile, options);
  await sb.from('vendor_gst_prechecks').upsert({ owner_id: profile.id, gstin, pan, result,
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
  return result;
}

export async function prepareVendorGst(sb, profile) {
  if (profile.status !== 'draft') return;
  let gstin = identifier(profile.gstin);
  if (!gstin) {
    const { data: doc } = await sb.from('kyc_documents').select('id,kind,path').eq('owner_id', profile.id).eq('kind', 'gst').maybeSingle();
    if (!doc) return;
    const { data: extraction } = await sb.from('kyc_document_extractions').select('extracted')
      .eq('document_id', doc.id).eq('source_path', doc.path).eq('model', kycExtractionVersion()).maybeSingle();
    if (extraction?.extracted?.document_type === 'gst') gstin = identifier(exposedField(extraction.extracted, 'gstin'));
  }
  if (gstin && !validGstin(gstin, profile.pan)) await cachedGstLookup(sb, { ...profile, gstin }, { includeBusiness: true });
}

export async function submitVendorVerification(sb, profile, retryJob) {
  if (!['draft', 'rejected'].includes(profile.status)) return { mode: profile.status };
  const { data: documents, error: docsError } = await sb.from('kyc_documents').select('id,kind,path').eq('owner_id', profile.id).order('created_at').order('id');
  if (docsError) throw Object.assign(new Error('Could not load verification documents. Please try again.'), { status: 503 });
  const snapshot = registrationSnapshot(profile, documents);
  if (retryJob && !isDeepStrictEqual(snapshot, retryJob.snapshot)) return { mode: 'changed' };
  let extractions = [];
  const recheckRejected = canRecheckRejection(profile) || canRecheckBank(profile);
  if (profile.status === 'draft' || recheckRejected) {
    const versions = new Map(documents.filter(doc => Object.hasOwn(rules, doc.kind))
      .map(doc => [doc.id, kycExtractionVersion(doc.kind)]));
    const { data, error } = versions.size
      ? await sb.from('kyc_document_extractions').select('document_id,source_path,extracted,model')
        .eq('owner_id', profile.id).in('model', [...new Set(versions.values())])
      : { data: [] };
    if (error) throw Object.assign(new Error('Could not load document checks. Please try again.'), { status: 503 });
    extractions = data.filter(row => versions.get(row.document_id) === row.model);
    const bankRefresh = documents.filter(doc => doc.kind === 'cheque' && !currentExtraction(doc, extractions) &&
      (recheckRejected || currentExtraction(doc, data)));
    for (const doc of bankRefresh) {
      if (!kycExtractionEnabled()) return { mode: 'document_checks_unavailable' };
      extractions.push(await getOrExtractKycDocument(sb, doc, profile));
    }
  }
  const verification = await checkVendorRegistration(profile, documents, extractions, { gstLookup: (...args) => cachedGstLookup(sb, ...args) });
  if (['incomplete', 'document_checks_unavailable'].includes(verification.decision)) return { mode: verification.decision, reason: verification.reason };
  const { data: result, error } = await sb.rpc('decide_vendor_registration', {
    p_owner: profile.id, p_snapshot: snapshot, p_decision: verification.decision, p_report: verification.report,
    p_reasons: verification.reasons || [], p_gstin: verification.gstin ?? null,
  });
  if (error || !result) throw Object.assign(new Error('Could not submit your application. Please try again.'), { status: 503, code: error?.code });
  if (result.mode === 'rejected' && result.notification_id) {
    const template = env('WHATSAPP_REGISTRATION_CORRECTION_TEMPLATE').trim();
    const mobile = normMobile(profile.mobile);
    await Promise.allSettled([
      pushTo(profile.id, 'RIGR registration', 'Your registration was rejected. Open RIGR for the decision.', '/register'),
      ...(template && mobile ? [whatsappTemplate(mobile, template, [result.reason], { lang: env('WHATSAPP_REGISTRATION_CORRECTION_LANG', 'en') })] : []),
    ]);
  }
  return result;
}
