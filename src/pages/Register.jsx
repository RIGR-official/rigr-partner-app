import { requiresApplicantIdentity, applicantDeclarationContext, APPLICANT_DECLARATION_VERSION } from '../../shared/applicantIdentity.js';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { DEMO } from '../lib/config.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { useRegistrationValidation, RegistrationFieldError, focusRegistrationField } from '../lib/registrationValidation.jsx';
import { normMobile, validGstin, validPan } from '../lib/validate.js';
import { useOtpCooldown } from '../lib/useOtpCooldown.js';
import { t, useLang } from '../lib/i18n.js';
import { BackBtn, Brand } from '../components/ui.jsx';
import RegistrationDocuments from '../components/RegistrationDocuments.jsx';
import EquipmentFilter from '../components/EquipmentFilter.jsx';
import { INDIAN_STATES } from '../../shared/indianStates.js';
import { prepareRegistrationCameraPhoto } from '../lib/registrationCameraPhoto.js';
import { GST_CERTIFICATE_MIN_PAGES, GST_CERTIFICATE_PAGE_ERROR, requiresMultiPageGst, validateGstCertificate } from '../../shared/gstCertificate.js';
import FeatureIcon from '../components/FeatureIcon.jsx';
import RegistrationReview from '../components/RegistrationReview.jsx';
import RigrExcavatorLoader from '../components/RigrExcavatorLoader.jsx';
import RegistrationCorrections from '../components/RegistrationCorrections.jsx';
import { readAddressProofType, saveAddressProofType } from '../lib/registrationAddressType.js';
import { createRegistrationDocumentUpload, MAX_REGISTRATION_DOCUMENT_BYTES, MAX_REGISTRATION_DOCUMENT_MB, requiredRegistrationDocuments } from '../../shared/registrationDocuments.js';
import { businessKyc, checkRegistrationApplicant, requiresRepresentativeProof } from '../../shared/vendorBusinessKyc.js';

import { canRequestNameReview, registrationNotice, registrationCorrectionItems } from '../../shared/registrationReview.js';

const DOCS = [
  ['pan', 'PAN card copy'], ['gst', 'GST registration certificate'], ['cheque', 'Cancelled cheque or bank proof'], ['address', 'Business address proof'],
];
const ALIAS_DISPLAY_LIMIT = 9;
const ALIAS_VISIBLE_BATCH = 3;

function serviceAreaFields({ service_area_scope, service_area_states }) {
  return {
    service_area_scope,
    service_area_states: service_area_scope === 'states' ? service_area_states : [],
  };
}

function BusinessKycFields({ values, update, updateServiceAreaStates, prefix, validation }) {
  const type = businessKyc[values.business_type];
  const selectBusinessType = event => {
    update('business_type')(event);
    update('representative_role')({
      target: { value: Object.hasOwn(businessKyc, event.target.value) ? 'principal' : '' },
    });
  };
  return <>
    <div><label htmlFor={`${prefix}-business-type`}>Business type <span className="required-mark" aria-hidden="true">*</span></label>
      <select id={`${prefix}-business-type`} {...validation?.input('business_type')} value={values.business_type} onChange={selectBusinessType} required>
        <option value="">Select business type</option>
        {Object.entries(businessKyc).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
      </select>
        {validation && <RegistrationFieldError validation={validation} name="business_type" />}
    </div>
    {type && <div><label htmlFor={`${prefix}-representative-role`}>Your role in the business <span className="required-mark" aria-hidden="true">*</span></label>
      <select id={`${prefix}-representative-role`} {...validation?.input('representative_role')} value={values.representative_role} onChange={update('representative_role')} required>
        <option value="">Select your role</option>
        <option value="principal">{type.role}</option>
      </select>
      {validation && <RegistrationFieldError validation={validation} name="representative_role" />}
    </div>}
    <div className="registration-service-area">
      <label htmlFor={validation.id('service_area_scope')}>{t('Where do you operate?')} <span className="required-mark" aria-hidden="true">*</span></label>
      <select id={validation.id('service_area_scope')} {...validation.input('service_area_scope')} value={values.service_area_scope} onChange={update('service_area_scope')}>
        <option value="" disabled>{t('Select service area')}</option>
        <option value="india">{t('Across India')}</option>
        <option value="states">{t('Selected states and union territories')}</option>
      </select>
      <RegistrationFieldError validation={validation} name="service_area_scope" />
      {values.service_area_scope === 'states' && <div className="registration-service-area-picker">
        <EquipmentFilter id={validation.id('service_area_states')} label="States and union territories" title="Select states and union territories"
          searchLabel="Search states" emptyLabel="No matching states or union territories." options={INDIAN_STATES}
          value={values.service_area_states} onChange={updateServiceAreaStates} multiple
          errorId={validation.errors.service_area_states ? validation.id('service_area_states') + '-error' : undefined} />
        <RegistrationFieldError validation={validation} name="service_area_states" />
      </div>}
    </div>
    {type && <div><label htmlFor={`${prefix}-representative-name`}>Applicant’s full name <span className="required-mark" aria-hidden="true">*</span></label>
        <input id={`${prefix}-representative-name`} {...validation?.input('representative_name')} autoComplete="name" maxLength={150} value={values.representative_name} onChange={update('representative_name')} required />
        {validation && <RegistrationFieldError validation={validation} name="representative_name" />}
        <p className="hint">{values.business_type === 'proprietor' && values.representative_role === 'principal'
          ? 'Enter your full name as printed on your PAN card.'
          : 'Enter your own name.'}</p>
      </div>}
  </>;
}

async function updateProfileChecked(id, patch) {
  const rows = await db.from('profiles').update(patch, { eq: { id } });
  if (!rows?.some((row) => row.id === id)) throw new Error('Your account was not updated in the database. Please try again.');
  return rows.find((row) => row.id === id);
}

async function persistSignupProfile(id, email, registration = {}) {
  const values = {
    mobile: registration.mobile || null,
    business_name: registration.business_name || '',
    pan: registration.pan || '',
    gstin: registration.gstin || '',
    email: email.toLowerCase(),
  };
  const [existing] = await db.from('profiles').select({ eq: { id } });
  const rows = existing
    ? await db.from('profiles').update(values, { eq: { id } })
    : await db.from('profiles').insert({ id, ...values, role: 'owner', status: 'draft', digest_opt_in: true });
  if (!rows?.some((row) => row.id === id)) throw new Error('Your registration details were not saved to your vendor profile. Please try again.');
}

export default function Register() {
  useLang();
  const { session, profile, alias, loading, refresh } = useAuth();
  const [registrationInProgress, setRegistrationInProgress] = useState(false);
  const [submittingApplication, setSubmittingApplication] = useState(false);
  const [completedBusinessProfile, setCompletedBusinessProfile] = useState(null);
  const nav = useNavigate();
  useEffect(() => {
    const onBack = () => { if (profile?.status === 'draft') db.auth.signOut(); };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [profile?.status]);
  if (loading && !registrationInProgress && !submittingApplication) return <div className="wrap" role="status">Checking your session...</div>;
  // Keep the form mounted while OTP creates a session and its details are
  // saved. Auth events must not discard the user's form during that step.
  if (!session || registrationInProgress) return <RegistrationStart
    refresh={refresh}
    onFinishing={(active) => { if (active) setRegistrationInProgress(true); }}
    onComplete={(savedProfile) => { setCompletedBusinessProfile(savedProfile); setRegistrationInProgress(false); }}
  />;
  if (!submittingApplication && (profile?.status === 'pending' || profile?.status === 'suspended')) return <Navigate to="/app/status" replace />;
  if (!submittingApplication && profile?.status === 'approved') {
    return <Navigate to="/app/equipment" replace />;
  }
  return <LocalVendorRegistration initialSession={session} initialProfile={profile?.status === 'rejected' ? profile : completedBusinessProfile || profile} initialAlias={alias} initialStep={completedBusinessProfile ? 2 : 1} nav={nav} onSubmitting={setSubmittingApplication} />;
}

function EmailVendorRegistrationStart({ refresh }) {
  const [details, setDetails] = useState({ business_name: '', mobile: '', email: '', password: '', confirm: '' });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setDetails((current) => ({ ...current, [key]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    const email = details.email.trim().toLowerCase();
    const mobile = normMobile(details.mobile);
    if (!details.business_name.trim()) return setError('Enter your business name.');
    if (!mobile) return setError('Enter a valid 10-digit Indian mobile number.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Enter a valid email address.');
    if (details.password.length < 8) return setError('Use at least 8 characters for your password.');
    if (details.password !== details.confirm) return setError('Passwords do not match.');
    if (!consent) return setError('Please agree to the privacy policy and usage terms.');
    setBusy(true);
    try {
      await db.auth.vendorSignUp(email, details.password, {
        business_name: details.business_name.trim(), contact_mobile: mobile, mobile, consent,
      });
      await refresh();
    } catch (err) {
      setError(err.message || 'Could not create your vendor account.');
    } finally { setBusy(false); }
  };
  return <div className="auth-page"><header className="topbar"><Brand /></header><main className="auth-main"><div className="register-start-flow">
    <RegistrationStepper current={1} />
    <form className="auth-card stack register-start-card" onSubmit={submit} noValidate>
      <h1>Vendor registration</h1>
      <div><label htmlFor="register-business-name">Business name</label><input id="register-business-name" autoComplete="organization" value={details.business_name} onChange={set('business_name')} required /></div>
      <div><label htmlFor="register-mobile">Mobile number</label><div className="auth-phone-wrap"><span className="auth-cc">+91</span><input id="register-mobile" type="tel" inputMode="numeric" autoComplete="tel" value={details.mobile} onChange={set('mobile')} required /></div><p className="hint">Used for business contact. Sign in with your email and password.</p></div>
      <div><label htmlFor="register-email">Email address</label><input id="register-email" type="email" autoComplete="email" value={details.email} onChange={set('email')} required /></div>
      <div><label htmlFor="register-password">Password</label><input id="register-password" type="password" autoComplete="new-password" minLength={8} value={details.password} onChange={set('password')} required /></div>
      <div><label htmlFor="register-confirm">Confirm password</label><input id="register-confirm" type="password" autoComplete="new-password" minLength={8} value={details.confirm} onChange={set('confirm')} required /></div>
      <label className="reg-check-box"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span className="reg-check-visual" aria-hidden="true" /><span>I agree to the <Link to="/privacy" target="_blank">Privacy policy</Link> and <Link to="/terms" target="_blank">Usage terms</Link>, and to RIGR keeping my business details and documents to verify my business.</span></label>
      {error && <div className="field-error" role="alert">{error}</div>}
      <button className="btn primary block" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      <BackBtn to="/login" label="Back to login" />
    </form>
  </div></main></div>;
}

function LocalVendorRegistration({ initialSession, initialProfile, initialAlias, initialStep = 1, nav, onSubmitting }) {
  const [step, setStep] = useState(initialStep);
  const [f, setF] = useState(() => ({
    business_name: initialProfile?.business_name || '', pan: initialProfile?.pan || '', gstin: initialProfile?.gstin || '',
    business_type: initialProfile?.business_type || '', representative_name: initialProfile?.representative_name || '',
    service_area_scope: initialProfile?.service_area_scope || '', service_area_states: initialProfile?.service_area_states || [],
    representative_role: initialProfile?.representative_role === 'principal' ? 'principal' : '',
    mobile: normMobile(initialProfile?.contact_mobile || initialProfile?.mobile)?.slice(2) || '',
    email: initialProfile?.email || '',
    digest_opt_in: initialProfile?.digest_opt_in !== false, consent: false,
  }));
  const [savedDocuments, setSavedDocuments] = useState([]);
  const addressOwnerId = initialSession?.user?.id;
  const validation = useRegistrationValidation(f, 'local-reg', {consentRequired:!initialProfile,consent:f.consent});
  const [documentErrors,setDocumentErrors]=useState([]);
  const [identityAccepted,setIdentityAccepted]=useState(false);
  const [identityError,setIdentityError]=useState(false);
  const identityBinding=JSON.stringify({type:f.business_type,role:f.representative_role,name:f.representative_name,business:f.business_name,pan:f.pan,gstin:f.gstin,docs:savedDocuments.filter(d=>!['authority','declaration'].includes(d.kind)).map(d=>[d.id,d.path]).sort()});
  useEffect(()=>{setIdentityAccepted(false);},[identityBinding]);
  const [aliasRequired,setAliasRequired]=useState(false);
  const [addressProofType, setAddressProofType] = useState(() => readAddressProofType(addressOwnerId));
  useEffect(() => { setAddressProofType(readAddressProofType(addressOwnerId)); }, [addressOwnerId]);
  const changeAddressProofType = value => { saveAddressProofType(addressOwnerId, value); setAddressProofType(value); };
  const [wantsGstCertificate, setWantsGstCertificate] = useState(null);
  const [gstError, setGstError] = useState('');
  const [uploading, setUploading] = useState({});
  const uploadsInProgress = useRef(new Set());
  const checkedGstPaths = useRef(new Set());
  const extractionJobs = useRef(new Map());
  const { refresh: refreshProfile } = useAuth();
  const [checks, setChecks] = useState({});
  const [retry, setRetry] = useState(null);
  const [decision, setDecision] = useState(null);
  const [busy, setBusy] = useState(false);
  const current = decision || initialProfile;
  const correction = current?.status === 'rejected';
  const requestNameReview = canRequestNameReview(current);
  const notice = registrationNotice(current, retry, !!decision);
  const correctionSummaryRef = useRef(null);
  const genericErrorRef = useRef(null);
  const [attentionVersion, setAttentionVersion] = useState(0);
  const [fixTarget, setFixTarget] = useState(null);
  const [highlightedDocument,setHighlightedDocument]=useState(null);
  useEffect(() => {
    if (!attentionVersion || busy) return;
    const frame = requestAnimationFrame(() => {
      const element = genericErrorRef.current || correctionSummaryRef.current;
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [attentionVersion, busy]);
  useEffect(() => {
    if (!fixTarget) return;
    const frame = requestAnimationFrame(() => {
      const row = fixTarget.document && document.querySelector('[data-document-kind="' + fixTarget.document + '"]');
      const disclosure = row?.closest('details'); if (disclosure) disclosure.open = true;
      const element = fixTarget.control ? document.getElementById(fixTarget.control) : fixTarget.field ? document.getElementById('local-reg-' + fixTarget.field) : row?.querySelector('select:not(:disabled), button.registration-upload-action:not(:disabled)') || document.querySelector('.registration-final-review button') || document.querySelector('.reg-card h1');
      if (element?.matches('h1,h2')) element.tabIndex = -1;
      element?.focus({ preventScroll: true });
      (row || element)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
    });
    const timer=setTimeout(()=>setHighlightedDocument(null),2400);
    return () => {cancelAnimationFrame(frame);clearTimeout(timer);};
  }, [fixTarget]);
  const openCorrection = item => { setHighlightedDocument(item.document||null); setStep(item.step); setFixTarget({ ...item }); };
  const ownerId = initialSession?.user?.id;
  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    db.from('kyc_documents').select({ eq: { owner_id: ownerId }, order: ['created_at', false] })
      .then(docs => {
        if (!active) return;
        setSavedDocuments(docs);
        if (docs.some(doc => doc.kind === 'address') && !docs.some(doc => doc.kind === 'gst')) {
          setWantsGstCertificate(current => current ?? false);
        }
      })
      .catch(() => { if (active) setError('Could not load your saved documents. Refresh before replacing them.'); });
    return () => { active = false; };
  }, [ownerId]);
  useEffect(() => {
    if (!ownerId || correction || db.mode === 'demo') return;
    let active = true;
    const poll = async () => {
      try {
        const [job] = await db.from('vendor_verification_retries').select({ columns: 'owner_id,attempts', eq: { owner_id: ownerId } });
        if (active && retry && !job) await refreshProfile?.(false);
        if (active) setRetry(job || null);
      } catch { /* Existing status remains visible while offline. */ }
    };
    void poll();
    const timer = retry && retry.attempts < 4 ? setInterval(poll, 30000) : null;
    return () => { active = false; clearInterval(timer); };
  }, [ownerId, correction, retry?.attempts, refreshProfile]);
  const [alias, setAlias] = useState(initialAlias || '');
  const [aliasVisibleCount, setAliasVisibleCount] = useState(ALIAS_VISIBLE_BATCH);
  const [aliasOffers, setAliasOffers] = useState([]);
  const [aliasLoading, setAliasLoading] = useState(false);
  const [confirmedAlias, setConfirmedAlias] = useState(initialProfile?.alias_id ? initialAlias || '' : '');
  const loadAliases = async () => {
    setAliasLoading(true);
    setAliasOffers([]);
    try {
      const offers = await db.rpc('offer_aliases');
      setAliasOffers(offers || []);
      setAlias((current) => offers?.some((item) => item.alias === current) ? current : '');
      const confirmed = offers?.find((item) => item.status === 'taken');
      if (confirmed) { setConfirmedAlias(confirmed.alias); setAlias(confirmed.alias); }
      return offers || [];
    } catch (err) {
      setError(err.message || 'Could not load available usernames. Please retry.');
      return null;
    }
    finally { setAliasLoading(false); }
  };
  useEffect(() => {
    if (step === 3 && !confirmedAlias) void loadAliases();
  }, [step, confirmedAlias]); // eslint-disable-line react-hooks/exhaustive-deps
  const confirmAlias = async () => {
    if (confirmedAlias) { setStep(4); return; }
    if (busy || aliasLoading) return;
    if (!alias) {setAliasRequired(true);requestAnimationFrame(()=>{const group=document.querySelector('.registration-username-grid');group?.focus();group?.scrollIntoView({block:'center'});});return;}
    const offer = aliasOffers.find((item) => item.alias === alias && item.status === 'held');
    if (!offer) return;
    setBusy(true); setError('');
    try {
      let name = offer.alias;
      if (db.mode === 'demo') await db.rpc('choose_alias', { pick: offer.id });
      else name = await db.rpc('confirm_registration_alias', { p_offer: offer.id });
      setAlias(name);
      setConfirmedAlias(name);
      setStep(4);
    } catch (err) {
      if (err.code === 'PGRST202') {
        setError('Username confirmation is temporarily unavailable. Please try again shortly.');
        return;
      }
      if (err.code === 'PT409') {
        const refreshed = await loadAliases();
        if (refreshed?.some((item) => item.status === 'taken')) { setStep(4); return; }
        if (refreshed) {
          setAlias('');

          setError('Your username offers were refreshed. Choose a name from the updated list.');
        }
        return;
      }
      setError(err.message || 'Could not reserve your username. Please retry.');
    } finally { setBusy(false); }
  };

  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const setField = key => event => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setF(current => ({ ...current, [key]: value }));
  };
  const saveDetails = () => updateProfileChecked(ownerId, {
    business_name: f.business_name.trim(), pan: f.pan.trim().toUpperCase(), gstin: f.gstin.replace(/\s/g, '').toUpperCase(),
    business_type: f.business_type, representative_name: f.representative_name.trim(), representative_role: f.representative_role,
    ...serviceAreaFields(f),
    email: f.email.trim().toLowerCase() || null, mobile: normMobile(f.mobile), contact_mobile: normMobile(f.mobile), digest_opt_in: f.digest_opt_in,
  });
  const startExtraction = doc => {
    if (['authority','declaration'].includes(doc.kind)) return Promise.resolve({ ok: true, skipped: true });
    if (extractionJobs.current.has(doc.path)) return extractionJobs.current.get(doc.path);
    const mark = state => setChecks(previous => ({ ...previous, [doc.path]: state }));
    mark('Processing…');
    const job = db.callFn('extract-kyc', { documentId: doc.id }).then(result => {
      mark(result.status === 'needs_replacement' ? 'Needs replacement' : result.status === 'saved' ? 'Saved' : 'Ready for verification');
      return { ok: true };
    }).catch(error => {
      mark(error.message || 'Document reading failed. Please retry.');
      return { ok: false, error };
    });
    extractionJobs.current.set(doc.path, job);
    return job;
  };
  const uploadDocuments = async (kind, selected, fromCamera, { combineGstPhotos = false } = {}) => {
    if (!ownerId || uploadsInProgress.current.has(kind)) return;
    const multiPageGst = kind === 'gst' && requiresMultiPageGst(f.business_type);
    if (multiPageGst) setGstError('');
    uploadsInProgress.current.add(kind);
    setUploading(current => ({ ...current, [kind]: true }));
    try {
      if (multiPageGst && combineGstPhotos) {
        if (selected.length !== GST_CERTIFICATE_MIN_PAGES) throw new Error(GST_CERTIFICATE_PAGE_ERROR);
        const { combineGstCertificatePhotos } = await import('../lib/gstCertificatePhotos.js');
        selected = [await combineGstCertificatePhotos(selected, MAX_REGISTRATION_DOCUMENT_BYTES)];
      }
      if (multiPageGst && selected.length !== 1) throw new Error(GST_CERTIFICATE_PAGE_ERROR);
      const existing = await db.from('kyc_documents').select({ eq: { owner_id: ownerId, kind }, order: ['created_at', false] });
      for (const [index, original] of selected.entries()) {
        const file = fromCamera ? await prepareRegistrationCameraPhoto(original, MAX_REGISTRATION_DOCUMENT_BYTES) : original;
        if (!file.size || file.size > MAX_REGISTRATION_DOCUMENT_BYTES) {
          throw new Error(`File size must be between 1 byte and ${MAX_REGISTRATION_DOCUMENT_MB} MB.`);
        }
        if (multiPageGst) await validateGstCertificate(file);
        const upload = await createRegistrationDocumentUpload(ownerId, kind, file);
        const path = await db.upload('owner-docs', upload.path, file, { upsert: false, minimumBytes: 1, contentType: upload.contentType });
        const record = { owner_id: ownerId, kind, path, original_name: file.name };
        const [saved] = existing[index]
          ? await db.from('kyc_documents').update(record, { eq: { id: existing[index].id, owner_id: ownerId } })
          : await db.from('kyc_documents').insert(record);
        if (!saved?.id) throw new Error('Could not save the document upload.');
        if (multiPageGst) checkedGstPaths.current.add(saved.path || path);
        setSavedDocuments(current => [...current.filter(doc => doc.id !== saved.id), saved]);
        void startExtraction(saved);
      }
      const obsolete = existing.slice(selected.length);
      await Promise.all(obsolete.map(doc => db.from('kyc_documents').delete({ eq: { id: doc.id, owner_id: ownerId } })));
      if (obsolete.length) setSavedDocuments(current => current.filter(doc => !obsolete.some(old => old.id === doc.id)));
      return true;
    } catch (err) {
      const message = t(err.message || 'Could not save the document upload.');
      if (multiPageGst) setGstError(message);
      else setError(message);
    }
    finally {
      uploadsInProgress.current.delete(kind);
      setUploading(current => ({ ...current, [kind]: false }));
    }
  };
  const removeGstCertificate = async () => {
    if (uploadsInProgress.current.has('gst')) return;
    uploadsInProgress.current.add('gst');
    setUploading(current => ({ ...current, gst: true }));
    try {
      await db.from('kyc_documents').delete({ eq: { owner_id: ownerId, kind: 'gst' } });
      setSavedDocuments(current => current.filter(doc => doc.kind !== 'gst'));
      setGstError('');
      setWantsGstCertificate(false);
    } catch (err) { setError(err.message || 'Could not remove the GST certificate.'); }
    finally {
      uploadsInProgress.current.delete('gst');
      setUploading(current => ({ ...current, gst: false }));
    }
  };
  const nextFromBusiness = async (event) => {
    event.preventDefault();
    setError('');
    if (!validation.validate()) return;
    if (!validPan(f.pan.trim())) return setError('Enter a valid PAN.');
    if (f.gstin.trim()) {
      const gstError = validGstin(f.gstin, f.pan);
      if (gstError) return setError(gstError);
    }
    const businessError = checkRegistrationApplicant(f);
    if (businessError) return setError(businessError);
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return setError('Enter a valid email address or leave it blank.');
    if (!initialProfile && !f.consent) return setError('Please agree to the privacy policy and usage terms.');
    if (!normMobile(f.mobile)) return setError('Enter a valid 10-digit Indian mobile number.');
    if (busy) return;
    setBusy(true);
    try {
      await saveDetails();
      setGstError('');
      setStep(2);
    } catch (err) { setError(err.message || 'Could not save your business details.'); }
    finally { setBusy(false); }
  };
  const submitApplication = async () => {
    if (busy || uploadsInProgress.current.size) return;
    if (!validation.validate()) { setStep(1); return; }
    const missing = requiredRegistrationDocuments(hasGst, authorityRequired, f.business_type).filter(kind=>!hasFile(kind));
    if(missing.length){setDocumentErrors(missing);setStep(2);requestAnimationFrame(()=>focusMissingDocument(missing[0]));return;}
    if(requiresApplicantIdentity(f.business_type)&&!identityAccepted){setIdentityError(true);setStep(2);requestAnimationFrame(()=>focusRegistrationField('registration-identity-consent'));return;}
    if (!confirmedAlias && !initialProfile?.alias_id) { setError('Confirm your community username before submitting.'); setStep(3); return; }
    setBusy(true); setError(''); onSubmitting(true); setProgress('Saving your application…');
    let deadlineTimer;
    const deadline = new Promise((_, reject) => {
      deadlineTimer = setTimeout(() => reject(new Error('Verification timed out. Your application may still be processing. Check your registration status before trying again.')), 120000);
    });
    const waitFor = operation => Promise.race([operation, deadline]);
    let focusSummary = true;
    try {
      await waitFor(saveDetails());
      if(requiresApplicantIdentity(f.business_type)){const accepted=await waitFor(db.rpc('accept_registration_identity_declaration',{p_version:APPLICANT_DECLARATION_VERSION,p_expected_context:applicantDeclarationContext(f,savedDocuments)}));if(accepted!==true)throw new Error('Could not save your self-declaration. Please retry.');}
      if (!correction) {
        setProgress('Checking your documents…');
        const documents = await waitFor(db.from('kyc_documents').select({ eq: { owner_id: ownerId } }));
        for (let index = 0; index < documents.length; index += 2) {
          const group = documents.slice(index, index + 2);
          const results = await waitFor(Promise.all(group.map(startExtraction)));
          for (const [i, result] of results.entries()) {
            if (result?.ok === false && (group[i].kind !== 'cheque' || result.error.status === 429)) {
              extractionJobs.current.delete(group[i].path);
              const label = [...DOCS, ['authority','Signing authority proof'],['personal_id','Personal ID']].find(([kind]) => kind === group[i].kind)?.[1] || 'Document';
              throw new Error(label + ': ' + result.error.message);
            }
          }
        }
      }
      setProgress(correction ? 'Sending your application to staff…' : 'Checking your registration…');
      const result = await waitFor(db.callFn('verify-kyc', requestNameReview ? { requestNameReview: true } : {}));
      setRetry(result.exhausted ? { attempts: 4 } : result.retry ? { attempts: 0 } : null);
      if (result.approved || result.pending) {
        nav('/registration-submitted', { replace: true, state: { approved: !!result.approved, pending: !!result.pending, nameReview: result.nameReview } });
      } else if (result.rejected) {
        setDecision({ ...f, status: 'rejected', rejection_source: 'ai', reject_reason: result.reason, reviewed_at: new Date().toISOString() });
      } else if (!result.retry && !result.exhausted) {
        setError('Could not check your registration. Please try again.');
      }
    } catch (err) {
      const message = err.message || 'Could not submit your application. Please try again.';
      if (err.code === 'GST_CERTIFICATE_PAGES' || message === GST_CERTIFICATE_PAGE_ERROR) {
        focusSummary = false;
        setGstError(t(message));
        setStep(2);
        requestAnimationFrame(() => focusMissingDocument('gst'));
      } else {
        setError(message);
        if (/community name.*available|username.*available/i.test(message)) setStep(3);
      }
    } finally { clearTimeout(deadlineTimer); setBusy(false); setProgress(''); onSubmitting(false); if (focusSummary) setAttentionVersion(value => value + 1); }
  };
  const matchingAliases = (confirmedAlias ? [confirmedAlias] : aliasOffers.map((item) => item.alias))
    .slice(0, ALIAS_DISPLAY_LIMIT);
  const visibleAliases = matchingAliases.slice(0, aliasVisibleCount);
  const hasFile = kind => savedDocuments.some(doc => doc.kind === kind);
  const hasGst = Boolean(f.gstin.trim() || hasFile('gst') || (wantsGstCertificate ?? true));
  const toggleGst = () => {
    setError('');
    if (f.gstin.trim()) { setError('To continue without GST, clear the GSTIN in Business details.'); return; }
    if (hasFile('gst')) { setError('To continue without GST, remove the uploaded GST certificate.'); return; }
    setGstError('');
    setWantsGstCertificate(!hasGst);
  };
  const businessType = businessKyc[f.business_type];
  const authorityRequired = requiresRepresentativeProof(f.business_type, f.representative_role);
  const requiredDocsReady = requiredRegistrationDocuments(hasGst, authorityRequired, f.business_type).every(hasFile) && !Object.values(uploading).some(Boolean);
  const focusMissingDocument = kind => {const row=document.querySelector('[data-document-kind="'+kind+'"]');const control=row?.querySelector('select:not(:disabled),button.registration-upload-action:not(:disabled)');control?.focus({preventScroll:true});row?.scrollIntoView({block:'center'});};
  const nextFromDocuments = async () => {
    if (busy || uploadsInProgress.current.size) return;
    const missing = requiredRegistrationDocuments(hasGst, authorityRequired, f.business_type).filter(kind => !hasFile(kind));
    setDocumentErrors(missing);
    if (missing.length) { requestAnimationFrame(() => focusMissingDocument(missing[0])); return; }
    const certificate = hasGst && requiresMultiPageGst(f.business_type) && savedDocuments.find(doc => doc.kind === 'gst');
    if (certificate && !checkedGstPaths.current.has(certificate.path)) {
      setBusy(true);
      setError('');
      try {
        const url = await db.url('owner-docs', certificate.path);
        if (!url) throw new Error('Could not open the saved GST certificate.');
        const response = await fetch(url);
        if (!response.ok) throw new Error('Could not open the saved GST certificate.');
        await validateGstCertificate(await response.blob());
        checkedGstPaths.current.add(certificate.path);
      } catch (error) {
        setGstError(t(error.message));
        requestAnimationFrame(() => focusMissingDocument('gst'));
        return;
      } finally { setBusy(false); }
    }
    setGstError('');
    if (requiresApplicantIdentity(f.business_type) && !identityAccepted) {
      setIdentityError(true);
      requestAnimationFrame(() => focusRegistrationField('registration-identity-consent'));
      return;
    }
    setError('');
    setStep(3);
  };
  return (
    <div className="reg-page">
      <RigrExcavatorLoader visible={!!progress} message={progress || 'Getting everything ready...'} fullScreen />
      <header className="topbar" inert={!!progress}><Brand /></header>
      <main className="wrap nobar stack" inert={!!progress}>
        {step > 1 && <nav className="registration-back-nav" aria-label="Registration navigation"><BackBtn disabled={busy || Object.values(uploading).some(Boolean)} onClick={() => setStep(step - 1)} /></nav>}
        <RegistrationStepper current={step} />
        {notice && !busy && <>{correction ? <RegistrationCorrections ref={correctionSummaryRef} title={notice.title} items={registrationCorrectionItems(current)} onFix={openCorrection} attention={attentionVersion > 0} /> : <div ref={correctionSummaryRef} tabIndex={-1} className="alert-warn registration-feedback-target" role="status"><strong>{notice.title}</strong><p>{notice.text}</p></div>}</>}
        {error && <div ref={genericErrorRef} tabIndex={-1} className="alert-error registration-feedback-target" role="alert">{error}</div>}
        {step === 1 && <form className="reg-card stack page-slide" onSubmit={nextFromBusiness} noValidate>
          <h1 className="feature-heading"><FeatureIcon name="business" compact />Business and account details</h1>
          <div><label htmlFor="local-reg-business">Business name <span className="required-mark" aria-hidden="true">*</span></label><input id="local-reg-business" autoComplete="organization" value={f.business_name} onChange={setField('business_name')} {...validation.input('business_name')} /><RegistrationFieldError validation={validation} name="business_name" /></div>
          <BusinessKycFields values={f} update={setField} prefix="local-reg" validation={validation}
            updateServiceAreaStates={states => setF(current => ({ ...current, service_area_states: states }))} />
          <div className="grid2"><div><label htmlFor="local-reg-pan">{businessType?.panLabel || 'PAN'} <span className="required-mark" aria-hidden="true">*</span></label><input id="local-reg-pan" autoCapitalize="characters" maxLength={10} value={f.pan} onChange={setField('pan')} {...validation.input('pan')} /><RegistrationFieldError validation={validation} name="pan" /></div><div><label htmlFor="local-reg-gstin">GSTIN <span className="muted small">(optional)</span></label><input id="local-reg-gstin" autoCapitalize="characters" maxLength={15} value={f.gstin} onChange={setField('gstin')} {...validation.input('gstin')} /><RegistrationFieldError validation={validation} name="gstin" /></div></div>
          <div className="registration-contact-field"><label htmlFor="local-reg-mobile">Mobile number <span className="required-mark">*</span></label><div className="auth-phone-wrap"><span className="auth-cc">+91</span><input {...validation.input('mobile')} id="local-reg-mobile" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98XXXXXXXX" value={f.mobile} onChange={setField('mobile')} required /></div><RegistrationFieldError validation={validation} name="mobile" /></div>
          <div className="registration-contact-field"><label htmlFor="local-reg-email">Email address <span className="muted small">(optional)</span></label><input id="local-reg-email" type="email" autoComplete="email" value={f.email} onChange={setField('email')} {...validation.input('email')} /><RegistrationFieldError validation={validation} name="email" /></div>
          <label className="reg-check-box"><input type="checkbox" checked={f.digest_opt_in} onChange={setField('digest_opt_in')} /><span className="reg-check-visual" aria-hidden="true" /><span>Weekly WhatsApp update</span></label>
          {!initialProfile && <label className="reg-check-box" style={{ alignItems: 'flex-start' }}><input id="local-reg-consent" {...validation.input('consent')} type="checkbox" checked={f.consent} onChange={setField('consent')} /><span className="reg-check-visual" aria-hidden="true" /><span>I agree to the <Link to="/privacy" target="_blank">Privacy policy</Link> and <Link to="/terms" target="_blank">Usage terms</Link>, and to RIGR keeping my business details and documents to verify my business.<span className="required-mark" aria-hidden="true"> *</span></span></label>}{!initialProfile && <RegistrationFieldError validation={validation} name="consent" />}
          <button className="btn primary block" disabled={busy || (!initialProfile && !f.consent)}>Next Page</button>
        </form>}
        {step === 2 && (
          <section className="reg-card stack page-slide">
            <h1 className="feature-heading"><FeatureIcon name="ownership" compact />Business Documents</h1>
            <RegistrationDocuments highlightedKind={highlightedDocument} businessType={f.business_type} identityAccepted={identityAccepted} onIdentityAcceptedChange={setIdentityAccepted} identityError={identityError} missingKinds={documentErrors.filter(kind=>!hasFile(kind))} addressType={addressProofType} onAddressTypeChange={changeAddressProofType} checks={checks} savedDocuments={savedDocuments} hasGst={hasGst} onToggleGst={toggleGst} gstError={gstError}
              onError={setError} onGstError={setGstError}
              authorityProof={authorityRequired ? businessType?.proof : undefined}
              onRemoveGst={!f.gstin.trim() ? removeGstCertificate : undefined}
              onChoose={uploadDocuments} uploading={uploading} maximumBytes={MAX_REGISTRATION_DOCUMENT_BYTES} />
            <p className="small muted">RIGR uses automated checks to read your documents. See the <Link to="/privacy" target="_blank">Privacy policy</Link>.</p>
            <div className="row"><button className="btn primary grow" disabled={busy || Object.values(uploading).some(Boolean)} onClick={nextFromDocuments}>Next Page</button></div>
          </section>
        )}
        {step === 3 && <section className="reg-card stack page-slide registration-username-step">
          <h1 className="feature-heading" aria-label="Choose your community username"><FeatureIcon name="person" compact /><span>Choose your community username <span className="required-mark" aria-hidden="true">*</span></span></h1>
          {confirmedAlias ? <div className="alert-ok" role="status">@{confirmedAlias} is confirmed for your account.</div> : <>
            <p className="muted">Reserved for 24 hours. Your confirmed username cannot be changed.</p>
            {aliasLoading ? <p role="status">Loading usernames...</p> : <div className="alias-list registration-username-grid" role="radiogroup" aria-required="true" tabIndex={-1} aria-invalid={aliasRequired && !alias ? 'true' : undefined} aria-describedby={aliasRequired && !alias ? 'registration-username-error' : undefined} aria-label="Community usernames">{visibleAliases.map((item) => <button key={item} type="button" disabled={busy} role="radio" aria-checked={alias === item} className={`alias-opt ${alias === item ? 'sel' : ''}`} onClick={() => { setAlias(item); setAliasRequired(false); setError(''); }}><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="10" cy="10" r="8" />{alias === item && <path d="m6 10 3 3 5-6" />}</svg><span className="registration-username-value" data-no-translate>@{item}</span></button>)}</div>}
            {aliasRequired && !alias && <p id="registration-username-error" className="registration-field-error" role="alert">Choose one username.</p>}
            {!aliasLoading && matchingAliases.length > visibleAliases.length && <button type="button" className="btn small registration-show-usernames" disabled={busy} onClick={() => setAliasVisibleCount(count => Math.min(ALIAS_DISPLAY_LIMIT, count + ALIAS_VISIBLE_BATCH))}>Show more</button>}
            {!aliasLoading && !visibleAliases.length && <p role="status">{'No usernames are available right now. Please retry shortly.'}</p>}
          </>}
          <div className="row"><button type="button" className="btn primary grow" disabled={busy || aliasLoading || (!confirmedAlias && !aliasOffers.length)} onClick={confirmAlias}>{busy ? 'Confirming…' : confirmedAlias ? 'Continue' : 'Confirm Username'}</button></div>
        </section>}
        {step === 4 && <RegistrationReview values={f} username={alias} documents={savedDocuments} hasGst={hasGst} authorityRequired={authorityRequired} busy={busy} progress={progress} correction={correction} canSubmit={true}
          submitLabel={busy ? 'Checking application…' : requestNameReview ? 'Request staff review' : correction ? 'Resubmit for review' : retry ? 'Retry verification' : 'Submit application'}
          onEdit={() => setStep(1)} onDocuments={() => setStep(2)} onSubmit={submitApplication} />}
      </main>
    </div>
  );
}

function ProvisionEmailSignup({ session, refresh }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const provision = async () => {
    setBusy(true); setError('');
    try {
      const user = session.user;
      const registration = user.user_metadata.rigr_registration || {};
      await persistSignupProfile(user.id, user.email || '', { ...registration, mobile: null });
      await refresh();
    } catch (err) { setError(err.message || 'Could not create your vendor profile.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { provision(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="auth-page"><header className="topbar"><Brand /></header><main className="auth-main"><div className="auth-card stack">
    <h1>Finishing registration</h1>
    {busy ? <p role="status">Finishing registration...</p> : error ? <><div className="field-error" role="alert">{error}</div><button className="btn primary block" onClick={provision}>Try again</button></> : <p className="muted">Your account is ready. Loading the remaining registration steps…</p>}
  </div></main></div>;
}

function RegistrationStart({ refresh, onFinishing, onComplete }) {
  const [details, setDetails] = useState({ business_name: '', pan: '', gstin: '', mobile: '', email: '',
    business_type: '', representative_name: '', representative_role: '', service_area_scope: '', service_area_states: [] });
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [verifiedId, setVerifiedId] = useState('');
  const [wait, startCooldown] = useOtpCooldown();
  const [busy, setBusy] = useState(false);
  const [finishingRegistration, setFinishingRegistration] = useState(false);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const validation = useRegistrationValidation(details, 'register', {consentRequired:true,consent,requireVerification:true,verified:!!verifiedId,sent,code});
  const send = async (event) => {
    event?.preventDefault();
    if (busy || wait > 0) return;
    const number = normMobile(details.mobile);
    if (!number) { validation.mark('mobile','Enter a valid 10-digit mobile number.'); return; }
    setBusy(true); setError('');
    try { await db.auth.sendOtp(number); setSent(true); startCooldown(); }
    catch (err) { setError(err.message || 'Could not send the verification code.'); }
    finally { setBusy(false); }
  };
  const verifyMobile = async () => {
    if (busy || verifiedId) return;
    setError('');
    if (!/^\d{6}$/.test(code)) { validation.mark('code','Enter the 6-digit WhatsApp OTP.'); return; }
    validation.clear('code');
    setBusy(true); onFinishing(true);
    try {
      const auth = await db.auth.verifyOtp(normMobile(details.mobile), code, { join: true });
      const id = auth?.user?.id || auth?.session?.user?.id;
      if (!id) throw new Error('Could not confirm your mobile verification. Please try again.');
      setVerifiedId(id);
    } catch (err) { if (/invalid|expired|incorrect/i.test(err.message || '') || err.code==='otp_expired') validation.mark('code', 'That code is invalid or expired. Try again.'); else setError(err.message || 'Could not verify the OTP.'); }
    finally { setBusy(false); }
  };
  const verify = async (event) => {
    event?.preventDefault(); if(busy)return; setError('');
    const email = details.email.trim().toLowerCase();
    if (!validation.validate()) return;
    if (email && !/^\S+@\S+\.\S+$/.test(email)) { setError('Enter a valid email address or leave it blank.'); return; }
    if (!validPan(details.pan.trim())) { setError('Enter a valid PAN.'); return; }
    const businessError = checkRegistrationApplicant(details);
    if (businessError) { setError(businessError); return; }
    const gstError = details.gstin.trim() && validGstin(details.gstin, details.pan);
    if (gstError) { setError(gstError); return; }
    if (!consent) { setError('Please agree to the privacy policy and usage terms.'); return; }
    if (!verifiedId) { setError('Verify your WhatsApp OTP before continuing.'); return; }
    setBusy(true); setFinishingRegistration(true); onFinishing(true);
    try {
      const id = verifiedId;
      const savedProfile = await updateProfileChecked(id, {
        business_name: details.business_name.trim(), pan: details.pan.trim().toUpperCase(),
        business_type: details.business_type, representative_role: details.representative_role, representative_name: details.representative_name.trim(),
        ...serviceAreaFields(details),
        gstin: details.gstin.trim().toUpperCase(), email: email || null, digest_opt_in: true,
        registration_consent_at: new Date().toISOString(),
      }, { eq: { id } });
      await refresh(); onComplete(savedProfile);
    } catch (err) {
      setError(err.message || 'Could not finish your registration.');
      setFinishingRegistration(false);
      onFinishing(false);
    } finally { setBusy(false); }
  };
  const registerByEmail = async () => {
    setError('');
    const email = details.email.trim().toLowerCase();
    if (!details.business_name.trim()) { setError('Enter your business name.'); return; }
    if (!/^\S+@\S+\.\S+$/.test(email)) { setError('Enter a valid email address.'); return; }
    if (!consent) { setError('Please agree to the privacy policy and usage terms.'); return; }
    if (details.mobile.trim()) { setError('To skip phone verification, clear the mobile number first.'); return; }
    setBusy(true); setFinishingRegistration(true); onFinishing(true);
    try {
      const signup = await db.auth.vendorSignUp(email, '', {
        business_name: details.business_name.trim(), pan: details.pan.trim().toUpperCase(),
        gstin: details.gstin.trim().toUpperCase(), mobile: null, consent,
      });
      const id = signup?.user?.id || signup?.session?.user?.id;
      if (!signup?.session || !id) throw new Error('The account was created but could not be signed in. Please try logging in.');
      // The Vercel route already creates the profile. Don't block the next
      // registration step on another session/profile read.
      onComplete({
        session: signup.session,
        profile: {
          id, email, business_name: details.business_name.trim(), pan: details.pan.trim().toUpperCase(),
          gstin: details.gstin.trim().toUpperCase(), mobile: null, role: 'owner', status: 'draft',
          digest_opt_in: true, alias_id: null, alias_refreshes: 0,
        },
      });
    } catch (err) {
      setError(err.message || 'Could not create your account.');
      setFinishingRegistration(false);
      onFinishing(false);
    } finally { setBusy(false); }
  };
  const updateDetail = (key) => (event) => setDetails((current) => ({ ...current, [key]: event.target.value }));
  const updateMobile = (event) => {
    let digits = event.target.value.replace(/\D/g, '');
    if (digits.startsWith('91') && digits.length > 10) digits = digits.slice(2);
    else if (digits.startsWith('0') && digits.length > 10) digits = digits.slice(1);
    setDetails((current) => ({ ...current, mobile: digits.slice(0, 10) }));
  };
  const validPhone = !!normMobile(details.mobile);
  return <div className="auth-page"><header className="topbar"><Brand /></header><section className="auth-banner"><div className="auth-banner-inner"><h1>Vendor registration</h1><span className="auth-wa-pill">Business details and account setup</span></div></section><main className="auth-main"><div className="register-start-flow"><nav className="registration-back-nav registration-signup-back" aria-label="Registration navigation">{busy ? <BackBtn label="Back to login" disabled onClick={() => {}} /> : <BackBtn to="/login" label="Back to login" />}</nav><RegistrationStepper current={1} /><form className="auth-card stack register-start-card" onSubmit={verify} noValidate>
    <h2 className="feature-heading" style={{ margin: 0 }}><FeatureIcon name="business" compact />Business details</h2>
    <div><label htmlFor="register-business-name">Business name <span className="required-mark" aria-hidden="true">*</span></label><input id="register-business-name" autoComplete="organization" required value={details.business_name} onChange={updateDetail('business_name')} {...validation.input('business_name')} /><RegistrationFieldError validation={validation} name="business_name" /></div>
    <BusinessKycFields values={details} update={updateDetail} prefix="register" validation={validation}
      updateServiceAreaStates={states => setDetails(current => ({ ...current, service_area_states: states }))} />
    <div className="grid2"><div><label htmlFor="register-pan">{businessKyc[details.business_type]?.panLabel || 'PAN'} <span className="required-mark" aria-hidden="true">*</span></label><input id="register-pan" autoCapitalize="characters" maxLength={10} value={details.pan} onChange={updateDetail('pan')} {...validation.input('pan')} /><RegistrationFieldError validation={validation} name="pan" /></div><div><label htmlFor="register-gstin">GSTIN <span className="muted small">(optional)</span></label><input id="register-gstin" autoCapitalize="characters" maxLength={15} value={details.gstin} onChange={updateDetail('gstin')} {...validation.input('gstin')} /><RegistrationFieldError validation={validation} name="gstin" /></div></div>
    <div><label htmlFor="register-mobile">Mobile number <span className="required-mark">*</span></label><div className="auth-phone-wrap"><span className="auth-cc">+91</span><input {...validation.input('mobile')} id="register-mobile" type="tel" inputMode="numeric" autoComplete="tel" placeholder="98XXXXXXXX" value={details.mobile} readOnly={!!verifiedId} onChange={updateMobile} required /><button type="button" className="register-send-otp" disabled={busy || !!verifiedId || wait > 0} onClick={send}>{verifiedId ? 'Verified' : wait > 0 ? `Wait ${wait}s` : sent ? 'Resend OTP' : 'Send OTP'}</button></div><RegistrationFieldError validation={validation} name="mobile" /><p className="hint">Required. Verify with WhatsApp OTP.</p></div>
    {sent && <div><label htmlFor="register-otp">WhatsApp OTP <span className="required-mark" aria-hidden="true">*</span></label><div className="registration-otp-row"><input {...validation.input('code')} id="register-otp" className="auth-otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} disabled={busy || !!verifiedId} onChange={(event) => { setCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }} /><button type="button" className={`btn primary ${verifiedId ? 'registration-otp-verified' : ''}`} disabled={busy || !!verifiedId} onClick={verifyMobile}>{verifiedId ? '✓ Verified' : busy ? 'Verifying…' : 'Verify OTP'}</button></div><RegistrationFieldError validation={validation} name="code" /></div>}
    {verifiedId && <div className="alert-ok small" role="status">Mobile number verified.</div>}
    {DEMO && sent && <div className="alert-ok small">Demo OTP: <strong>123456</strong></div>}
    <div><label htmlFor="register-email">Email address <span className="muted small">(optional)</span></label><input id="register-email" type="email" autoComplete="email" value={details.email} onChange={updateDetail('email')} {...validation.input('email')} /><RegistrationFieldError validation={validation} name="email" /></div>
    <label className="reg-check-box registration-consent" style={{ alignItems: 'flex-start' }}><input id="register-consent" {...validation.input('consent')} type="checkbox" checked={consent} onChange={(event) => { setConsent(event.target.checked); setError(''); }} /><span className="reg-check-visual" aria-hidden="true" /><span>I agree to the <Link to="/privacy" target="_blank">Privacy policy</Link> and <Link to="/terms" target="_blank">Usage terms</Link>, and to RIGR keeping my business details and documents to verify my business.<span className="required-mark" aria-hidden="true"> *</span></span></label><RegistrationFieldError validation={validation} name="consent" />
    {error && <div className="field-error" role="alert">{error}</div>}
    <button type="submit" className="btn primary block" disabled={busy}>{finishingRegistration ? 'Saving…' : 'Next'}</button>
  </form></div></main></div>;
}

function VendorEmailSetup({ nav }) {
  return <Navigate to="/app/equipment" replace state={{ vendorAuth: 'sms-only' }} />;
}

const STEP_NAMES = ['Business', 'KYC', 'Name', 'Review'];

function RegistrationStepper({ current }) {
  return <section className="reg-stepper" aria-label={`Step ${current} of 4`}>
    <div className="reg-progress-track" aria-hidden="true"><div className="reg-progress-fill" style={{ width: `${(current / 4) * 100}%` }} /></div>
    <div className="reg-pills">{STEP_NAMES.map((label, i) => {
      const n = i + 1;
      return <div key={label} className={`reg-pill ${n < current ? 'done' : n === current ? 'on' : ''}`}><span className="reg-pill-n">{n < current ? '✓' : n}</span><span>{label}</span></div>;
    })}</div>
  </section>;
}

function Wizard({ profile, emailLoginReady, step, setStep, refresh, nav, profileSaveError, saveProfilePatch, saveAlias, updateLocalProfile, waitForProfileWrites }) {
  const { rows: docs, reload } = useRows('kyc_documents', { eq: { owner_id: profile.id } });
  const detailsDone = !!(profile.business_name && profile.pan && profile.gstin);
  const docsDone = !!docs && DOCS.every(([k]) => docs.some((d) => d.kind === k));
  const current = step ?? (!detailsDone ? 1 : !docsDone ? 2 : !profile.alias_id ? 3 : 4);
  const go = (n) => setStep(n);
  return (
    <div className="reg-page">
      <header className="topbar"><Brand /></header>
      <main className="wrap nobar stack">
        <RegistrationStepper current={current} />
        {profile.status === 'rejected' && <div className="alert-error" role="alert"><strong>Please fix and send again.</strong> {profile.reject_reason}</div>}
        {profileSaveError && <div className="alert-error" role="alert">{profileSaveError}</div>}
        <div className="reg-card">
          <div key={current} className="page-slide">
            {current === 1 && <Details profile={profile} emailLoginReady={emailLoginReady} saveProfilePatch={saveProfilePatch} next={() => go(2)} />}
            {current === 2 && <Documents profile={profile} docs={docs} reload={reload} back={() => go(1)} next={() => go(3)} />}
            {current === 3 && <Alias profile={profile} refresh={refresh} saveAlias={saveAlias} updateLocalProfile={updateLocalProfile} back={() => go(2)} next={() => go(4)} />}
            {current === 4 && <Review profile={profile} waitForProfileWrites={waitForProfileWrites} back={() => go(3)} done={(result) => nav('/registration-submitted', { replace: true, state: { approved: result === 'approved' } })} />}
          </div>
        </div>
      </main>
    </div>
  );
}

function Details({ profile, emailLoginReady, saveProfilePatch, next }) {
  const [f, setF] = useState({ mobile: String(profile.mobile || profile.contact_mobile || '').replace(/^91/, ''), business_name: profile.business_name || '', pan: profile.pan || '', gstin: profile.gstin || '', email: profile.email || '', digest: profile.digest_opt_in !== false, consent: false });
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const pan = f.pan.trim().toUpperCase(); const gstin = f.gstin.trim().toUpperCase();
    const er = {};
    if (!f.business_name.trim()) er.business_name = 'Enter your business name.';
    // Temporarily bypassed PAN & GSTIN validation
    // if (!validPan(pan)) er.pan = 'PAN should look like ABCPE1234F.';
    // const g = validGstin(gstin, pan); if (g) er.gstin = g;
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) er.email = 'Enter a valid email address.';
    if (!f.mobile.trim() || !normMobile(f.mobile)) er.mobile = 'Enter a valid 10-digit Indian mobile number.';
    if (!f.consent && !profile.business_name) er.consent = 'Please tick to agree.';
    setErr(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      let pid = profile.id;
      if (!pid) throw new Error('Verify your mobile number by WhatsApp before continuing registration.');
      await saveProfilePatch({
        business_name: f.business_name.trim(), pan, gstin, mobile: normMobile(f.mobile), contact_mobile: normMobile(f.mobile), email: f.email.trim() ? f.email.trim().toLowerCase() : null, digest_opt_in: f.digest,
        ...(f.consent ? { registration_consent_at: new Date().toISOString() } : {}),
      });
      next();
    } catch (error) {
      setErr((current) => ({ ...current, form: error.message || 'Could not save your account details.' }));
    } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="stack" noValidate>
      <h1>Your business</h1>
      <div><label htmlFor="bn">{t('Business name')}</label><input id="bn" type="text" value={f.business_name} onChange={set('business_name')} />{err.business_name && <p className="field-error">{err.business_name}</p>}<p className="hint">Only RIGR sees this. Other owners see your community name.</p></div>
      <div className="grid2">
        <div><label htmlFor="pan">PAN</label><input id="pan" type="text" autoCapitalize="characters" maxLength={10} value={f.pan} onChange={set('pan')} />{err.pan && <p className="field-error">{err.pan}</p>}</div>
        <div><label htmlFor="gst">GSTIN <span className="muted small">(optional)</span></label><input id="gst" type="text" autoCapitalize="characters" maxLength={15} value={f.gstin} onChange={set('gstin')} />{err.gstin && <p className="field-error">{err.gstin}</p>}</div>
      </div>
      {!profile.id && (
        <div>
          <label htmlFor="reg-mob">{t('Mobile number')} <span className="muted small">(required)</span></label>
          <div className="auth-phone-wrap">
            <span className="auth-cc">+91</span>
            <input id="reg-mob" type="tel" inputMode="numeric" autoComplete="tel" placeholder="98XXXXXXXX" value={f.mobile} onChange={set('mobile')} />
          </div>
          {err.mobile && <p className="field-error">{err.mobile}</p>}<p className="hint">Required. Vendor sign-in uses WhatsApp OTP.</p>
        </div>
      )}
      <div><label htmlFor="em">Email address <span className="muted small">(optional)</span></label><input id="em" type="email" autoComplete="email" value={f.email} onChange={set('email')} />{err.email && <p className="field-error">{err.email}</p>}<p className="hint">Optional. This is only for contact information.</p></div>
      <label className="reg-check-box"><input type="checkbox" checked={f.digest} onChange={set('digest')} /><span className="reg-check-visual" aria-hidden="true" /><span>Weekly WhatsApp Update</span></label>
      {!profile.business_name && (<label className="reg-check-box" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={f.consent} onChange={set('consent')} /><span className="reg-check-visual" aria-hidden="true" /><span>I agree to the <Link to="/privacy" target="_blank">Privacy policy</Link> and <Link to="/terms" target="_blank">Usage terms</Link>, and to RIGR keeping my PAN, GST and documents to verify my business.</span></label>)}
      {err.consent && <p className="field-error">{err.consent}</p>}
      {err.form && <p className="field-error" role="alert">{err.form}</p>}
      <button className="btn primary block" disabled={busy || (!profile.business_name && !f.consent)}>{t('Continue')}</button>
    </form>
  );
}

function Documents({ profile, docs, reload, back, next }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const upload = async (kind, file) => {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) { setErr('That file is too large. Please use a photo or PDF under 12 MB.'); return; }
    setBusy(kind); setErr('');
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('File is over 5 MB. Upload a smaller photo or PDF.');
      const upload = await createRegistrationDocumentUpload(profile.id, kind, file);
      const path = await db.upload('owner-docs', upload.path, file, { upsert: false, contentType: upload.contentType });
      const record = { owner_id: profile.id, kind, path, original_name: file.name };
      const existing = docs?.find((doc) => doc.kind === kind);
      const [saved] = existing
        ? await db.from('kyc_documents').update(record, { eq: { id: existing.id, owner_id: profile.id } })
        : await db.from('kyc_documents').insert(record);
      if (!saved?.id) throw new Error('Could not save the document record.');
      await reload();
    } catch (x) { setErr(x.message); }
    setBusy('');
  };
  const have = (k) => docs?.some((d) => d.kind === k);
  const all = DOCS.every(([k]) => have(k));
  return (
    <div className="stack">
      <h1>Documents</h1>
      <p className="muted">Take a clear photo or choose a PDF. Only RIGR staff can open these.</p>
      {DOCS.map(([k, label]) => (
        <div key={k} className={`reg-doc-card ${have(k) ? 'ok' : ''}`}>
          <div><strong>{label}</strong><div className="small" style={{ marginTop: '.2rem' }}>{have(k) ? <span className="chip ok">Uploaded</span> : <span className="chip warn">Needed</span>}</div></div>
          <label className="btn small" style={{ marginBottom: 0 }}>{busy === k ? '...' : have(k) ? 'Replace' : 'Upload'}<input className="sr" type="file" accept="image/*,application/pdf" capture={undefined} onChange={(e) => upload(k, e.target.files[0])} /></label>
        </div>
      ))}
      {err && <div className="field-error" role="alert">{err}</div>}
      <div className="reg-actions">
        <div className="row reg-actions-inner">
          <BackBtn onClick={back} />
          <button className="btn primary grow" disabled={!all} onClick={next}>{t('Continue')}</button>
        </div>
      </div>
    </div>
  );
}

function Alias({ profile, refresh, saveAlias, updateLocalProfile, back, next }) {
  const [offers, setOffers] = useState(null);
  const [fresh, setFresh] = useState(0);
  const [sel, setSel] = useState(profile.alias_id || null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const left = 2 - (profile.alias_refreshes || 0);
  useEffect(() => { db.rpc('offer_aliases').then(setOffers).catch((e) => setErr(e.message)); }, []);
  const more = async () => {
    setBusy(true);
    try { const r = await db.rpc('more_aliases'); setFresh(r.length - offers.length); setOffers(r); if (!r.slice(0, ALIAS_DISPLAY_LIMIT).some((offer) => offer.id === sel)) setSel(null); updateLocalProfile({ alias_refreshes: (profile.alias_refreshes || 0) + 1 }); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const choose = async () => {
    setBusy(true); setErr('');
    saveAlias(sel);
    setBusy(false);
    next();
  };
  if (profile.alias_id) return (<div className="stack"><h1>Your community name</h1><div className="alert-ok">You are already set up with a community name.</div><div className="row"><BackBtn onClick={back} /><button className="btn primary grow" onClick={next}>{t('Continue')}</button></div></div>);
  return (
    <div className="stack">
      <h1>Pick your community name</h1>
      <p className="muted">Other owners see only this name. It cannot be changed later.</p>
      {offers && offers.length === 0 && <div className="alert-warn" role="alert"><strong>More Names Coming.</strong> Your details are saved. Please come back soon.</div>}
      {!offers ? <p role="status">Loading usernames...</p> : (
        <div className="alias-list" role="radiogroup" aria-label="Community names">
          {offers.slice(0, ALIAS_DISPLAY_LIMIT).map((o, i) => (
            <button key={o.id} type="button" role="radio" aria-checked={sel === o.id} className={`alias-opt ${sel === o.id ? 'sel' : ''} ${i < fresh ? 'new' : ''}`} onClick={() => setSel(o.id)}>
              <span aria-hidden="true">{sel === o.id ? '◉' : '○'}</span>{o.alias}
            </button>
          ))}
        </div>
      )}
      {err && <div className="field-error" role="alert">{err}</div>}
      <button className="btn block" disabled={busy || left <= 0 || !offers} onClick={more}>{left > 0 ? `Refresh Names (${left} left)` : 'No more refreshes. Pick a name above.'}</button>
      <div className="row"><BackBtn onClick={back} /><button className="btn primary grow" disabled={!sel || busy} onClick={choose}>Confirm name</button></div>
    </div>
  );
}

function Review({ profile, waitForProfileWrites, back, done }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      await waitForProfileWrites();
      const result = await db.callFn('verify-kyc', {});
      if (!result.approved && !result.pending) {
        setErr(result.reason || 'Your application needs changes. Update your details and submit again.');
        return;
      }
      await db.auth.signOut();
      done(result.approved ? 'approved' : 'pending');
    } catch (e) {
      setErr(e.message || 'Could not submit your application. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack">
      <h1>Ready to send for review</h1>
      <div className="card"><p><strong>{profile.business_name}</strong></p><p className="small muted">PAN {profile.pan} · GSTIN {profile.gstin}</p></div>
      <p>Your application and documents will be reviewed manually by the Admin or Super Admin team.</p>
      {err && <div className="field-error" role="alert">{err}</div>}
      <div className="row"><BackBtn onClick={back} /><button className="btn primary grow" disabled={busy} onClick={submit}>{busy ? 'Sending…' : 'Send for review'}</button></div>
    </div>
  );
}
