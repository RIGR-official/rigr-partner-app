import { checkGstApplicant, GST_APPLICANT_POLICY } from './_gstApplicant.js';
import { requiresApplicantIdentity, isApplicantDocument, APPLICANT_DECLARATION_VERSION } from '../shared/applicantIdentity.js';
import { checkApplicantDocuments } from './_applicantIdentity.js';
import { canRequestNameReview } from '../shared/registrationReview.js';
import { isDeepStrictEqual } from 'node:util';
import { env, pushTo, whatsappTemplate } from './_lib.js';
import { kycExtractionEnabled, kycExtractionVersion } from './_kycExtraction.js';
import { getOrExtractKycDocument } from './_storedKycExtraction.js';
import { verifyRegistrationGst } from './_gstVerification.js';
import { businessNameKey, matchesBankBusiness, matchesBankPerson, comparePerson, inspectBankTitle, compareGstAddress, exactNameKey, matchesProprietorBankTitle } from './_vendorKycMatching.js';
import { MAX_REGISTRATION_DOCUMENT_MB, requiredRegistrationDocuments } from '../shared/registrationDocuments.js';
import { requiresMultiPageGst, validateGstCertificate } from '../shared/gstCertificate.js';
import { isSafeStoragePath } from '../shared/storagePaths.js';
import { businessKyc, checkBusinessKyc, requiresRepresentativeProof } from '../shared/vendorBusinessKyc.js';
import { normMobile, validGstin, validPan } from '../src/lib/validate.js';

const identifier = value => String(value || '').replace(/\s/g, '').toUpperCase();
const matches = (value, ...expected) => !!exactNameKey(value) && expected.some(name => exactNameKey(value) === exactNameKey(name));
const matchesBusiness = (value, ...expected) => {
  const key = businessNameKey(value);
  return !!key && expected.some(name => businessNameKey(name) === key);
};
const rules = {
  personal_id: {label:'applicant’s PAN or masked Aadhaar'},
  pan: { label: 'PAN card', types: ['pan'], fields: ['pan', 'holder_name'] },
  gst: { label: 'GST certificate', types: ['gst'], fields: ['gstin'] },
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
  sample_document: 'is marked as a sample',
  file_too_large: `exceeds ${MAX_REGISTRATION_DOCUMENT_MB} MB`, unsupported_file: 'has an unsupported or unreadable file format',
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
  const extracted = extractions.find(entry => entry.document_id === doc.id && entry.source_path === doc.path)?.extracted;
  // Cached extraction rows may still contain the retired digital-verification flag.
  return Array.isArray(extracted?.visual_issues)
    ? { ...extracted, visual_issues: extracted.visual_issues.filter(issue => issue !== 'unverified_digital_original') }
    : extracted;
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
    if (!deferPanHolder && !exactNameKey(exposedField(doc, 'holder_name'))) reasons.push('The holder name on the PAN card is unreadable, missing or uncertain.');
  } else if (kind === 'cheque' && doc.readable) {
    if (!exactNameKey(exposedField(doc, 'holder_name'))) reasons.push('The account holder name on the bank proof is unreadable, missing or uncertain.');
    if (!doc.uncertain_fields?.includes('account_number') && !/^\d{6,34}$/.test(identifier(exposedField(doc, 'account_number')))) {
      reasons.push('The account number on the bank proof is missing, unreadable or invalid.');
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(identifier(exposedField(doc, 'ifsc')))) {
      reasons.push('We couldn’t confidently read the IFSC. Upload a clearer bank proof showing it.');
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

export async function checkVendorRegistration(profile, documents, extractions, { gstLookup = verifyRegistrationGst, identityDeclaration = false } = {}) {
  const hasGst = !!identifier(profile.gstin) || documents.some(doc => doc.kind === 'gst');
  const report = { schemaVersion: 2, policyVersion: 'automatic-all-business-v1', flow: hasGst ? 'gst' : 'non_gst',
    checks: {}, comparisons: {}, reasonCodes: [], evidence: {} };
  if (!['draft', 'rejected'].includes(profile.status)) return { decision: profile.status, report };
  for (const doc of documents) {
    if (!Object.hasOwn(rules, doc.kind)) continue;
    if (report.evidence[doc.kind]) return { decision: 'incomplete', reason: 'Replace duplicate uploads with one file per document type.', report };
    const row = extractions.find(x => x.document_id === doc.id && x.source_path === doc.path);
    report.evidence[doc.kind] = { version: row?.model ?? null, available: !!row?.extracted,
      cache: row?.cache_hit ?? null, reads: row?.read_count ?? null };
  }
  const { checks } = report;
  const businessError = checkBusinessKyc(profile);
  const authorityRequired = requiresRepresentativeProof(profile.business_type, profile.representative_role);
  if (!profile.business_name?.trim() || !exactNameKey(profile.representative_name) || businessError || requiredRegistrationDocuments(hasGst, authorityRequired, profile.business_type).some(kind => !documents.some(doc => doc.kind === kind))) {
    return { decision: 'incomplete', report, reason: businessError || undefined };
  }
  const applicant = checkApplicantDocuments(profile,documents,extractions,identityDeclaration);
  if(profile.status==='rejected' && ['reject','document_checks_unavailable'].includes(applicant.decision))return {decision:'manual',report:{...report,checks:{...report.checks,...applicant.checks},reviewReason:'resubmission',reasonCodes:['RESUBMISSION','APPLICANT_IDENTITY_REVIEW']}};
  if(applicant.decision!=='pass')return {decision:applicant.decision,reason:applicant.reason,reasons:applicant.reasons,report:{...report,checks:{...report.checks,...applicant.checks},reasonCodes:applicant.decision==='reject'?['APPLICANT_IDENTITY_CORRECTION']:[]}};
  Object.assign(checks,applicant.checks);
  report.applicantIdentityPolicy = requiresApplicantIdentity(profile.business_type) ? APPLICANT_DECLARATION_VERSION : null;
  report.businessType = profile.business_type;
  const principalProprietor = profile.business_type === 'proprietor' && profile.representative_role === 'principal';
  checks.representative = principalProprietor ? 'proprietor_name_check' : 'self_declared';
  if (profile.status === 'rejected') {
    if(hasGst&&requiresApplicantIdentity(profile.business_type)){
      const certificate=documents.find(d=>d.kind==='gst'),personal=documents.find(d=>d.kind==='personal_id');
      recordGstApplicant(report,checkGstApplicant(profile,certificate&&currentExtraction(certificate,extractions),personal&&currentExtraction(personal,extractions)));
    }
    const recheckBank = canRecheckBank(profile) && profile.rejection_source !== 'admin';
    if (recheckBank || (canRecheckRejection(profile) && profile.rejection_source !== 'admin' && principalProprietor)) {
      const rechecked = await checkVendorDocuments(profile, documents, extractions, report, gstLookup, authorityRequired);
      if (recheckBank && (rechecked.decision === 'manual' || rechecked.decision === 'approve') && ['readable', 'staff_review_required'].includes(checks.cheque_document)) {
        report.recheckedBankExtraction = true;
        return { ...rechecked, decision: 'manual' };
      }
      if (rechecked.decision === 'manual' && report.reviewReason === 'document_evidence') {
        report.recheckedRejection = true;
        return rechecked;
      }
      // Changed applications remain eligible for staff review during outages.
    }
    report.reviewReason = 'resubmission';
    report.reasonCodes.push('RESUBMISSION');
    for (const [kind, entry] of Object.entries(report.evidence)) {
      if (!entry.available) checks[kind + '_document'] = 'staff_review_required';
    }
    const certificate = documents.find(doc => doc.kind === 'gst');
    const extracted = certificate && currentExtraction(certificate, extractions);
    const derived = extracted?.document_type === 'gst' ? identifier(exposedField(extracted, 'gstin')) : '';
    const gstin = !identifier(profile.gstin) && derived && !validGstin(derived, profile.pan) && !derived.startsWith('00') ? derived : null;
    return { decision: 'manual', report, gstin };
  }
  return checkVendorDocuments(profile, documents, extractions, report, gstLookup, authorityRequired);
}

function recordGstApplicant(report,link){
 report.gstApplicantPolicy=GST_APPLICANT_POLICY;
 report.checks.gst_applicant_role=link.status;
 if(link.matched){report.checks.representative='gst_listed_role';report.comparisons.applicant_gst_name=link.nameMatch;report.gstApplicant={page:link.page,designation:link.designation};}
}

async function checkVendorDocuments(profile, documents, extractions, report, gstLookup, authorityRequired) {
  const hasGst = report.flow === 'gst';
  const principalProprietor = profile.business_type === 'proprietor' && profile.representative_role === 'principal';
  const { checks } = report;
  const reviewed = documents.filter(doc => Object.hasOwn(rules, doc.kind) && !isApplicantDocument(doc.kind) && !(hasGst && doc.kind === 'address')).map(doc => ({
    kind: doc.kind, extraction: currentExtraction(doc, extractions),
  }));
  const unchecked = reviewed.filter(doc => !Array.isArray(doc.extraction?.visual_issues));
  if (unchecked.length) return { decision: 'document_checks_unavailable', report,
    reason: 'Document checks are temporarily unavailable for ' + unchecked.map(doc => rules[doc.kind].label).join(', ') +
      '. No completed extraction is saved for the current upload. Retry the document check. Your uploads are saved.' };
  const reasons = [];
  const first = kind => reviewed.find(doc => doc.kind === kind)?.extraction;
  const pan = identifier(profile.pan);
  const panDoc = first('pan');
  const gstDoc = first('gst');
  const bankDoc = first('cheque');
  const authorityDoc = first('authority');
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

  // Local evidence must pass before even consulting the GST cache/provider.
  if (hasGst) {
    checks.gst = 'not_requested';
    checks.gst_address = 'not_required';
    for (const { kind, extraction } of reviewed) {
      const issues = documentIssues(kind, extraction);
      checks[kind + '_document'] = issues.length ? 'failed' : 'readable';
      reasons.push(...issues);
      if (kind === 'cheque' && extraction.uncertain_fields?.includes('account_number')) {
        checks.cheque_document = 'failed';
        report.reasonCodes.push('BANK_ACCOUNT_UNCERTAIN');
        reasons.push('The account number remains uncertain after rereading. Upload a clearer bank proof with all digits visible.');
      }
    }
    if(!reasons.length&&requiresApplicantIdentity(profile.business_type)){
      const personal=documents.find(d=>d.kind==='personal_id');
      const link=checkGstApplicant(profile,gstDoc,personal&&currentExtraction(personal,extractions));
      recordGstApplicant(report,link);
      if(!link.matched){reasons.push(link.reason);report.reasonCodes.push(link.code);}
    }
    if (!reasons.length) {
      const localPan = exposedField(panDoc, 'holder_name');
      const localBank = exposedField(bankDoc, 'holder_name');
      const certificateLegal = exposedField(gstDoc, 'holder_name');
      const certificateTrade = exposedField(gstDoc, 'business_name');
      const proprietor = profile.business_type === 'proprietor';
      const matchesLocalPan = proprietor ? matches : matchesBusiness;
      if (principalProprietor && localPan && !matches(profile.representative_name, localPan)) {
        report.comparisons.applicant_pan = comparePerson(profile.representative_name, localPan);
        report.reasonCodes.push('APPLICANT_MISMATCH');
        reasons.push('The applicant name differs from the proprietor’s PAN name.');
      }
      if (!proprietor && localBank && localPan && !matchesBankBusiness(localBank, localPan)) {
        reasons.push('The bank account holder differs from the holder of the ' + businessKyc[profile.business_type].panLabel + '.');
      }
      if (certificateLegal && localPan && !matchesLocalPan(certificateLegal, localPan)) {
        report.reasonCodes.push('CERTIFICATE_NAME_CONFLICT');
        reasons.push('The PAN holder name differs from the GST certificate legal name. Check the PAN and GST details.');
      }
      if (proprietor && localBank && !matchesBankPerson(localBank, localPan) &&
          !matchesBankBusiness(localBank, profile.business_name, certificateLegal, certificateTrade) &&
          !matchesProprietorBankTitle(localBank, localPan, profile.business_name, certificateTrade)) {
        const localTitle = inspectBankTitle(localBank, localPan, profile.business_name, certificateTrade);
        report.reasonCodes.push(localTitle.composite && localTitle.business !== 'exact' ? 'BANK_BUSINESS_MISMATCH' : 'BANK_PERSON_MISMATCH');
        reasons.push('The bank account holder name differs from the PAN holder and business names.');
      }
      if (certificateLegal && certificateTrade && !matchesBusiness(profile.business_name, certificateLegal, certificateTrade)) {
        reasons.push('The business name differs from the GST certificate legal and trade names.');
      }
    }
    if (reasons.length) {
      checks.document_precheck = 'failed';
      if (!report.reasonCodes.length || reviewed.some(({ kind }) => checks[kind + '_document'] === 'failed')) report.reasonCodes.push('DOCUMENT_CORRECTION');
      return { decision: 'reject', reasons: [...new Set(reasons)], report };
    }
    checks.document_precheck = 'passed';
  }
  let gst;
  let gstUnavailable = false;
  if (hasGst && gstin && !validGstin(gstin, pan) && !reasons.some(reason => reason === 'The GSTIN is invalid.')) {
    try {
      checks.gst = 'requested';
      gst = await gstLookup({ ...profile, gstin }, { includeBusiness: true });
      if (gst?.status !== 'active' || typeof gst.legalName !== 'string' || !exactNameKey(gst.legalName)) {
        gst = null;
        checks.gst = 'unavailable';
        gstUnavailable = true;
      } else { checks.gst = gst.status; if (gst.lookupSource) checks.gst_lookup = gst.lookupSource; }
    } catch (error) {
      checks.gst = error.status === 400 ? 'rejected' : 'unavailable';
      if (error.status === 400) reasons.push(error.message.replace(/ Please check.*$| Check.*$/i, ''));
      else gstUnavailable = true;
    }
  }
  const panHolder = panDoc?.document_type === 'pan' && exactNameKey(panDoc.holder_name) ? exposedField(panDoc, 'holder_name') : null;
  const bankHolder = bankDoc?.document_type === 'bank' && exactNameKey(bankDoc.holder_name) ? exposedField(bankDoc, 'holder_name') : null;
  const proprietor = profile.business_type === 'proprietor';
  const matchesPanName = proprietor ? matches : matchesBusiness;
  const matchesBankPan = proprietor ? matchesBankPerson(bankHolder, panHolder) : matchesBankBusiness(bankHolder, panHolder);
  const applicant = profile.representative_name;
  const legal = gst?.legalName;
  const names = report.comparisons;
  const review = code => { if (!report.reasonCodes.includes(code)) report.reasonCodes.push(code); };
  const variation = result => !['missing', 'different', 'exact'].includes(result);
  const linked = principalProprietor && gst?.status === 'active' && !!gstOnFile && gstOnFile === gstin &&
    validPan(pan) && gstin.slice(2, 12) === pan && panDoc?.document_type === 'pan' &&
    identifier(exposedField(panDoc, 'pan')) === pan && matchesBusiness(profile.business_name, legal, gst.tradeName);
  const bank = inspectBankTitle(bankHolder, legal, profile.business_name, gst?.tradeName);
  const bankSupportsRegistry = bank.composite ? bank.business === 'exact' && bank.person === 'exact'
    : bank.person === 'exact' || bank.business === 'exact';
  const bankSupportsPan = matchesBankPan || matchesBankBusiness(bankHolder, profile.business_name, gst?.tradeName) ||
    matchesProprietorBankTitle(bankHolder, panHolder, profile.business_name, gst?.tradeName);
  if (principalProprietor) {
    names.applicant_pan = comparePerson(applicant, panHolder);
    names.applicant_registry = comparePerson(applicant, legal);
    names.pan_registry = comparePerson(panHolder, legal);
    names.bank_business = bank.business;
    names.bank_person_registry = bank.person;
    names.bank_person_pan = inspectBankTitle(bankHolder, panHolder, profile.business_name, gst?.tradeName).person;
  }
  const uncertain = panDoc?.uncertain_fields?.includes('holder_name');
  const agreement = linked && names.applicant_registry === 'exact';
  const corroborated = agreement && bankSupportsRegistry;
  const deferPanHolder = corroborated && !panHolder && !panDoc.visual_issues.length;
  const conflict = corroborated && (deferPanHolder || (panHolder && names.pan_registry !== 'exact'));
  const registryConflict = linked && names.applicant_pan === 'exact' && names.pan_registry !== 'exact' && bankSupportsPan;
  const applicantVariant = linked && names.pan_registry === 'exact' && variation(names.applicant_pan) && bankSupportsRegistry;
  const bankVariant = linked && !matchesBankBusiness(bankHolder, profile.business_name, gst?.tradeName, legal) && names.applicant_pan === 'exact' && names.pan_registry === 'exact' &&
    ((!bank.composite && variation(bank.person)) || (bank.composite && bank.business === 'exact' &&
      (variation(bank.person) || (bank.ambiguous && bank.person === 'exact'))));
  // A failed bank check is independent when the PAN conflicts with an agreeing applicant and registry.
  const disputed = agreement && panHolder && names.pan_registry !== 'exact';
  if (disputed || conflict) review('PAN_NAME_CONFLICT');
  if (conflict && bank.composite) names.bank_person_pan = 'dependent_conflict';
  if (registryConflict) review('REGISTRY_NAME_CONFLICT');
  if (applicantVariant) review('APPLICANT_NAME_VARIATION');
  if (bankVariant) review('BANK_TITLE_AMBIGUOUS');
  const certificateName = exposedField(gstDoc, 'holder_name');
  if (gst && certificateName && !matchesPanName(certificateName, legal)) review('CERTIFICATE_NAME_CONFLICT');
  for (const { kind, extraction } of reviewed) {
    const issues = documentIssues(kind, extraction, deferPanHolder);
    if (kind === 'cheque' && extraction.document_type === 'bank' && extraction.readable &&
        extraction.uncertain_fields?.includes('account_number')) review('BANK_ACCOUNT_UNCERTAIN');
    checks[`${kind}_document`] = issues.length ? 'failed' : kind === 'pan' && deferPanHolder ? 'staff_review_required' : 'readable';
    if (kind === 'cheque' && !issues.length && extraction.uncertain_fields?.includes('account_number')) {
      checks.cheque_document = 'staff_review_required';
    }
    reasons.push(...issues);
  }
  if (authorityRequired) {
    const bases = {
      company: ['board_resolution', 'authorization_letter'],
      partnership: ['partnership_deed', 'authorization_letter'],
      llp: ['llp_agreement', 'authorization_letter'],
      proprietor: ['authorization_letter'],
    };
    const expiry = authorityDoc?.valid_until;
    const date = expiry ? new Date(expiry + 'T23:59:59.999Z') : null;
    const granted = authorityDoc?.document_type === 'authorization' && authorityDoc.readable &&
      !authorityDoc.visual_issues?.length && authorityDoc.authority_granted === true &&
      bases[profile.business_type]?.includes(authorityDoc.authority_basis) &&
      authorityDoc.authorized_representatives?.some(name => matches(name, profile.representative_name)) &&
      matchesBusiness(exposedField(authorityDoc, 'business_name'), profile.business_name, panHolder, gst?.legalName, gst?.tradeName) &&
      (!expiry || (Number.isFinite(date?.getTime()) && date.toISOString().slice(0,10) === expiry && date.getTime() >= Date.now()));
    checks.representative = granted ? 'authority_confirmed' : 'failed';
    if (!granted) {
      review('AUTHORITY_NOT_CONFIRMED');
      reasons.push('The signing authority proof must name the applicant, identify this business and show valid authority to act. Provide a complete, executed and unexpired document.');
    }
  }
  if (gstUnavailable && !reasons.length) { review('SERVICE_UNAVAILABLE'); return { decision: 'retry', report }; }
  const compositeBankTitle = proprietor && matchesProprietorBankTitle(
    bankHolder, panHolder || (deferPanHolder ? gst.legalName : null), profile.business_name, gst?.tradeName,
  );
  if (compositeBankTitle) checks.bank_holder = 'sole_proprietor_title';
  if (conflict || registryConflict || applicantVariant || bankVariant) checks.name_evidence = 'staff_review_required';
  if (principalProprietor && panHolder && !disputed && !applicantVariant && !matches(applicant, panHolder)) {
    review('APPLICANT_MISMATCH');
    reasons.push('The applicant name differs from the proprietor’s PAN name.');
  }
  if (!proprietor && bankHolder && panHolder && !matchesBankPan) {
    reasons.push(`The bank account holder differs from the holder of the ${businessKyc[profile.business_type].panLabel}.`);
  }
  if (gst) {
    if (!matchesBusiness(profile.business_name, gst.legalName, gst.tradeName)) reasons.push('The business name differs from the GST legal and trade names.');
    if (panHolder && !disputed && !registryConflict && !matchesPanName(panHolder, legal)) {
      review('REGISTRY_MISMATCH');
      reasons.push('The PAN holder name differs from the GST legal name.');
    }
    checks.gst_address = 'not_required';
  }
  const unlinkedBank = !matchesBankPan && !compositeBankTitle &&
    !matchesBankBusiness(bankHolder, profile.business_name, gst?.legalName, gst?.tradeName);
  if (proprietor && bankHolder && !conflict && !bankVariant && !gstUnavailable &&
      (disputed || (unlinkedBank && (panHolder || !bank.composite)))) {
    review(bank.composite && bank.business !== 'exact' ? 'BANK_BUSINESS_MISMATCH' : 'BANK_PERSON_MISMATCH');
    reasons.push('The bank account holder name differs from the PAN holder and business names.');
  }
  if (!hasGst && bankHolder && matchesBankBusiness(bankHolder, profile.business_name) && !matchesBankPan &&
      !reviewed.some(({ kind, extraction }) => kind === 'address' &&
        matches(exposedField(extraction, 'holder_name'), panHolder) && matchesBankBusiness(bankHolder, exposedField(extraction, 'business_name')))) {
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
  if (reasons.length) {
    if (!panHolder && !deferPanHolder) review(uncertain ? 'PAN_UNCERTAIN' : 'PAN_MISSING');
    if (!report.reasonCodes.length || Object.values(checks).includes('failed') || conflict) review('DOCUMENT_CORRECTION');
    return { decision: 'reject', reasons: [...new Set(reasons)], report };
  }
  if (gstUnavailable) return { decision: 'retry', report };
  if (hasGst && !gst) return { decision: 'document_checks_unavailable', report };
  if (!hasGst) {
    const proof = first('address');
    const proofAddress = exposedField(proof, 'address');
    const bankAddress = exposedField(bankDoc, 'address');
    if (proofAddress && bankAddress) {
      checks.address_cross_document = compareGstAddress(proofAddress, bankAddress) === 'match'
        ? 'consistent' : 'staff_review_required';
    } else checks.address_cross_document = 'single_document';
  }
  if (checks.address_cross_document === 'staff_review_required') review('ADDRESS_UNRESOLVED');
  if (report.reasonCodes.length) {
    const messages = {
      PAN_NAME_CONFLICT: 'The PAN holder name could not be confidently reconciled with the applicant and business documents. Check the details or upload a clearer PAN card.',
      REGISTRY_NAME_CONFLICT: 'The PAN holder name differs from the GST legal name. Check the PAN and GST details.',
      CERTIFICATE_NAME_CONFLICT: 'The GST certificate name differs from the registry name. Provide a matching certificate.',
      APPLICANT_NAME_VARIATION: 'The applicant name differs from the PAN holder name. Enter the full name printed on the PAN.',
      BANK_TITLE_AMBIGUOUS: 'The bank account title could not be matched confidently to the owner and business. Provide clearer bank proof.',
      BANK_ACCOUNT_UNCERTAIN: 'The account number remains uncertain after rereading. Upload a clearer bank proof with all digits visible.',
      ADDRESS_UNRESOLVED: 'The addresses on the business proof and bank proof could not be reconciled. Provide documents with a clear link to the same location.',
    };
    return { decision: 'reject', report, reasons: [...new Set(report.reasonCodes.map(code => messages[code] ||
      'The document details could not be confirmed. Review the details and upload clear supporting proof.'))] };
  }
  report.automaticDecision = true;
  return { decision: 'approve', gstin: gstin || null, report };
}

const runningGstLookups = new Map();
export async function cachedGstLookup(sb, profile, options = { includeBusiness: true }) {
  const gstin = identifier(profile.gstin), pan = identifier(profile.pan);
  const key = JSON.stringify([profile.id, pan, gstin]);
  if (runningGstLookups.has(key)) return { ...await runningGstLookups.get(key), lookupSource: 'shared' };
  const job = (async () => {
    const { data, error } = await sb.from('vendor_gst_prechecks').select('result').eq('owner_id', profile.id)
      .eq('gstin', gstin).eq('pan', pan).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (error) throw Object.assign(new Error('Could not load the saved GST check. Please retry.'), { status: 503 });
    if (data?.result?.status === 'active' && typeof data.result.legalName === 'string' && exactNameKey(data.result.legalName))
      return { ...data.result, lookupSource: 'cache' };
    const result = await verifyRegistrationGst(profile, { ...options, includeBusiness: true });
    const { error: saveError } = await sb.from('vendor_gst_prechecks').upsert({ owner_id: profile.id, gstin, pan, result,
      expires_at: new Date(Date.now() + 24 * 60 * 60_000).toISOString() });
    if (saveError) throw Object.assign(new Error('Could not save the GST check. Please retry.'), { status: 503 });
    return { ...result, lookupSource: 'provider' };
  })().finally(() => runningGstLookups.delete(key));
  runningGstLookups.set(key, job);
  return job;
}

export async function submitVendorVerification(sb, profile, retryJob, requestNameReview = false) {
  if (!['draft', 'rejected'].includes(profile.status)) return { mode: profile.status };
  const { data: documents, error: docsError } = await sb.from('kyc_documents').select('id,kind,path').eq('owner_id', profile.id).order('created_at').order('id');
  if (docsError) throw Object.assign(new Error('Could not load verification documents. Please try again.'), { status: 503 });
  let identityDeclaration=false;
  if(requiresApplicantIdentity(profile.business_type)){
    const status=await sb.rpc('registration_identity_status',{p_owner:profile.id});
    if(status.error)throw Object.assign(new Error('Personal identity verification storage is not ready. Apply the applicant identity migration.'),{status:503,code:'IDENTITY_STORAGE'});
    identityDeclaration=status.data===true;
  }
  const snapshot = registrationSnapshot(profile, documents);
  if (retryJob && !isDeepStrictEqual(snapshot, retryJob.snapshot)) return { mode: 'changed' };
  const gstCertificate = requiresMultiPageGst(profile.business_type) && documents.find(doc => doc.kind === 'gst');
  if (gstCertificate) {
    if (!isSafeStoragePath(gstCertificate.path, profile.id)) {
      throw Object.assign(new Error('Could not open the saved GST certificate.'), { status: 400, code: 'GST_CERTIFICATE_PAGES' });
    }
    const { data: file, error } = await sb.storage.from('owner-docs').download(gstCertificate.path);
    if (error || !file) throw Object.assign(new Error('Could not open the saved GST certificate.'), { status: 503 });
    try {
      await validateGstCertificate(file);
    } catch (error) {
      throw Object.assign(error, { status: 400, code: 'GST_CERTIFICATE_PAGES' });
    }
  }
  let extractions = [];
  const recheckRejected = profile.rejection_source !== 'admin' && (canRecheckRejection(profile) || canRecheckBank(profile));
  if (documents.length) {
    const versions = new Map(documents.filter(doc => Object.hasOwn(rules, doc.kind))
      .map(doc => [doc.id, kycExtractionVersion(doc.kind)]));
    const { data, error } = versions.size
      ? await sb.from('kyc_document_extractions').select('document_id,source_path,extracted,model,content_hash,cache_hit,read_count')
        .eq('owner_id', profile.id)
      : { data: [] };
    if (error && profile.status === 'draft') throw Object.assign(new Error('Could not load document checks. Please try again.'), { status: 503 });
    extractions = (data || []).filter(row => versions.get(row.document_id) === row.model);
    const required = new Set(requiredRegistrationDocuments(!!identifier(profile.gstin) || documents.some(doc => doc.kind === 'gst'),false,profile.business_type));
    const documentRefresh = documents.filter(doc => required.has(doc.kind) && Object.hasOwn(rules, doc.kind) && !currentExtraction(doc, extractions) &&
      ((profile.status === 'draft' && (doc.kind === 'cheque' || isApplicantDocument(doc.kind) || (doc.kind==='gst'&&requiresApplicantIdentity(profile.business_type)) || (data || []).some(row => row.document_id === doc.id && row.source_path === doc.path))) ||
        (doc.kind === 'cheque' && recheckRejected)));
    for (const doc of documentRefresh) {
      try {
        if (!kycExtractionEnabled()) throw Object.assign(new Error('Document reading is disabled. Please contact support.'), { status: 503, code: 'EXTRACTION_DISABLED' });
        extractions.push(await getOrExtractKycDocument(sb, doc, profile));
      } catch (error) {
        if (profile.status !== 'rejected') throw Object.assign(new Error(rules[doc.kind].label[0].toUpperCase() + rules[doc.kind].label.slice(1) + ': ' + (error.status ? error.message : 'Document reading failed. Please retry.')), {
          status: error.status || 503, code: error.code || 'DOCUMENT_EXTRACTION_FAILED',
          documentKind: doc.kind, retryAfter: error.retryAfter,
        });
      }
    }
  }
  const verification = await checkVendorRegistration(profile, documents, extractions, { identityDeclaration, gstLookup: (...args) => cachedGstLookup(sb, ...args) });
  if (['incomplete', 'document_checks_unavailable'].includes(verification.decision)) return { mode: verification.decision, reason: verification.reason };
  const { report } = verification;
  if (requestNameReview && canRequestNameReview(profile) && env('KYC_NAME_RECOVERY', 'true') === 'true') {
    report.requestNameReview = true;
  }
  const { data: result, error } = await sb.rpc('decide_vendor_registration', {
    p_owner: profile.id, p_snapshot: snapshot, p_decision: verification.decision, p_report: verification.report,
    p_reasons: verification.reasons || [], p_gstin: verification.gstin ?? null,
  });
  if (error || !result) throw Object.assign(new Error('Could not submit your application. Please try again.'), { status: 503, code: error?.code });
  // Full diagnostics remain in access-controlled review/extraction records. Log
  // their reference rather than duplicating identity or bank data in stdout.
  console.info('vendor_verification_saved', { ownerId: profile.id, mode: result.mode,
    diagnosticsTable: 'vendor_review_attempts', extractionTable: 'kyc_document_extractions' });
  if (result.mode === 'rejected' && result.notification_id) {
    const template = env('WHATSAPP_REGISTRATION_CORRECTION_TEMPLATE').trim();
    const mobile = normMobile(profile.mobile);
    await Promise.allSettled([
      pushTo(profile.id, 'RIGR registration', 'Your registration was rejected. Open RIGR for the decision.', '/register'),
      ...(template && mobile ? [whatsappTemplate(mobile, template, [result.reason], { lang: env('WHATSAPP_REGISTRATION_CORRECTION_LANG', 'en') })] : []),
    ]);
  }
  return { ...result, nameReview: result.mode === 'manual' && report.reasonCodes.includes('PAN_NAME_CONFLICT') };
}

// Only a pending case held solely for an address omission can be reconsidered.
// All current evidence is revalidated. Staff decisions and other pending reasons stay final.
export async function recheckPendingAddress(sb, profile) {
  if (profile.status !== 'pending' || !['owner', 'vendor'].includes(profile.role)) return profile;
  try {
    const { data: attempt, error } = await sb.from('vendor_review_attempts').select('id,verification_report')
      .eq('owner_id', profile.id).order('submitted_at', { ascending: false }).limit(1).maybeSingle();
    const prior = attempt?.verification_report;
    if (error || prior?.outcome !== 'manual' || prior.staffDecision ||
        prior.reasonCodes?.length !== 1 || prior.reasonCodes[0] !== 'ADDRESS_REVIEW') return profile;
    const { data: documents, error: docsError } = await sb.from('kyc_documents').select('id,kind,path').eq('owner_id', profile.id);
    const { data: rows, error: rowsError } = await sb.from('kyc_document_extractions')
      .select('document_id,source_path,extracted,model').eq('owner_id', profile.id);
    if (docsError || rowsError) return profile;
    const extractions = rows.filter(row => documents.some(doc => doc.id === row.document_id &&
      doc.path === row.source_path && row.model === kycExtractionVersion(doc.kind)));
    const result = await checkVendorRegistration({ ...profile, status: 'draft' }, documents, extractions, { gstLookup: (...args) => cachedGstLookup(sb, ...args) });
    if (result.decision !== 'approve' || result.report.checks.gst_address !== 'not_required') return profile;
    const decided = await sb.rpc('decide_vendor_registration', {
      p_owner: profile.id, p_snapshot: registrationSnapshot(profile, documents), p_decision: 'approve',
      p_report: { ...result.report, recheckedAddressAttempt: attempt.id }, p_reasons: [], p_gstin: result.gstin,
    });
    if (decided.error || decided.data?.mode !== 'approved') return profile;
    return { ...profile, status: 'approved', role: 'vendor' };
  } catch { return profile; }
}
