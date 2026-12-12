import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { DEMO } from '../lib/config.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { compressImage } from '../lib/img.js';
import { normMobile } from '../lib/validate.js';
import { useOtpCooldown } from '../lib/useOtpCooldown.js';
import { t, useLang } from '../lib/i18n.js';
import { BackBtn, Brand, Spinner } from '../components/ui.jsx';

const DOCS = [
  ['pan', 'PAN card copy'], ['gst', 'GST registration certificate'], ['cheque', 'Cancelled cheque or bank proof'], ['address', 'Business address proof'],
];
const ALIAS_DISPLAY_LIMIT = 5;
const LOCAL_ALIAS_OPTIONS = [
  'BaahubaliBatman', 'BaahubaliHercules', 'BajrangiLeonardo', 'BajrangiHiccup', 'SultanBlackPanther',
  'SultanStoick', 'SinghamBaymax', 'SinghamSplinter', 'KrrishWoody', 'KrrishGibbs', 'MuraliGobber',
  'MuraliOogway', 'MahendraIronMan', 'MahendraSnowy', 'ShivaMichelangelo', 'ShivaWallE', 'TigerGru',
  'TigerEmmet', 'KhalidCassian', 'KhalidMcClane', 'SimmbaLuther', 'SimmbaRango', 'VikramRalph', 'VikramKubo',
];

async function updateProfileChecked(id, patch) {
  const rows = await db.from('profiles').update(patch, { eq: { id } });
  if (!rows?.some((row) => row.id === id)) throw new Error('Your account was not updated in the database. Please try again.');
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
  const nav = useNavigate();
  useEffect(() => {
    const onBack = () => { if (profile?.status === 'draft') db.auth.signOut(); };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [profile?.status]);
  if (loading) return <div className="wrap"><Spinner /></div>;
  if (profile?.status === 'pending' || profile?.status === 'suspended') return <Navigate to="/app/status" replace />;
  if (profile?.status === 'approved') {
    const emailLoginReady = !!session?.user?.user_metadata?.rigr_vendor_email_login;
    return emailLoginReady ? <Navigate to="/app/equipment" replace /> : <VendorEmailSetup profile={profile} refresh={refresh} nav={nav} />;
  }
  return <LocalVendorRegistration initialSession={session} initialProfile={profile} initialAlias={alias} nav={nav} />;
}

function LocalVendorRegistration({ initialSession, initialProfile, initialAlias, nav }) {
  const emailLoginReady = !!initialSession?.user?.user_metadata?.rigr_vendor_email_login;
  const [step, setStep] = useState(1);
  const [f, setF] = useState(() => ({
    business_name: initialProfile?.business_name || '', pan: initialProfile?.pan || '', gstin: initialProfile?.gstin || '',
    mobile: normMobile(initialProfile?.contact_mobile || initialProfile?.mobile)?.slice(2) || '',
    email: initialProfile?.email || initialSession?.user?.email || '', password: '', confirmPassword: '',
    digest_opt_in: initialProfile?.digest_opt_in !== false, consent: false,
    gst_choice: initialProfile?.gstin ? 'have' : 'none',
  }));
  const [files, setFiles] = useState({});
  const [alias, setAlias] = useState(initialAlias || '');
  const [aliasSearch, setAliasSearch] = useState('');
  const [createdSession, setCreatedSession] = useState(initialSession || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const setField = (key) => (event) => setF((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const nextFromBusiness = (event) => {
    event.preventDefault();
    setError('');
    if (!f.business_name.trim()) return setError('Enter your business name.');
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) return setError('Enter a valid email address.');
    if (!initialProfile && !createdSession && f.password.length < 8) return setError('Use at least 8 characters for your password.');
    if (!initialProfile && !createdSession && f.password !== f.confirmPassword) return setError('Passwords do not match.');
    if (!initialProfile && !f.consent) return setError('Please agree to the privacy policy and usage terms.');
    if (!normMobile(f.mobile)) return setError('Enter a valid 10-digit Indian mobile number.');
    setStep(2);
  };
  const submitApplication = async () => {
    const contactMobile = normMobile(f.mobile);
    if (!contactMobile) {
      setStep(1);
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (!initialProfile && !f.consent) {
      setStep(1);
      setError('Please agree to the privacy policy and usage terms.');
      return;
    }
    setBusy(true); setError('');
    let activeSession = createdSession;
    try {
      setProgress('Creating your account…');
      if (!activeSession) {
        const signup = await db.auth.vendorSignUp(f.email.trim().toLowerCase(), f.password, {
          business_name: f.business_name.trim(), pan: f.pan.trim().toUpperCase(), gstin: f.gst_choice === 'have' ? f.gstin.trim().toUpperCase() : '', contact_mobile: contactMobile,
          consent: f.consent, digest_opt_in: f.digest_opt_in,
        });
        activeSession = signup.session;
        if (!activeSession?.user?.id) throw new Error('Your account could not be opened. Please submit again.');
        setCreatedSession(activeSession);
      } else if (initialProfile && !emailLoginReady && f.password) {
        setProgress('Setting up email login…');
        await db.auth.setVendorCredentials(f.email.trim(), f.password);
      }
      const ownerId = activeSession.user.id;
      setProgress('Saving business details…');
      await updateProfileChecked(ownerId, {
        business_name: f.business_name.trim(), pan: f.pan.trim().toUpperCase(), gstin: f.gst_choice === 'have' ? f.gstin.trim().toUpperCase() : '',
        email: f.email.trim().toLowerCase(), contact_mobile: contactMobile, digest_opt_in: f.digest_opt_in,
      });
      setProgress('Uploading your documents…');
      const existingDocs = await db.from('kyc_documents').select({ eq: { owner_id: ownerId }, order: ['created_at', false] });
      const uploadKinds = DOCS.filter(([kind]) => kind !== 'gst' || f.gst_choice === 'have')
        .filter(([kind]) => kind !== 'address' || f.gst_choice === 'none' || files[kind]);
      const uploadItems = uploadKinds.flatMap(([kind]) => {
        const selected = kind === 'address' ? (Array.isArray(files[kind]) ? files[kind] : files[kind] ? [files[kind]] : []) : files[kind] ? [files[kind]] : [];
        return selected.map((file, index) => ({ kind, file, index }));
      });
      const uploads = await Promise.allSettled(uploadItems.map(async ({ kind, file, index }) => {
        if (!file) throw new Error(`Add your ${kind.toUpperCase()} document before submitting.`);
        const blob = file.type === 'application/pdf' ? file : await compressImage(file, 2000, 0.82);
        if (blob.size > 5 * 1024 * 1024) throw new Error(`${file.name} is over 5 MB after compression. Please choose a smaller file.`);
        const path = await db.upload('owner-docs', `${ownerId}/${kind}-${Date.now()}`, blob);
        const existingDoc = existingDocs.filter((doc) => doc.kind === kind)[index];
        const record = { owner_id: ownerId, kind, path, original_name: file.name };
        const rows = existingDoc
          ? await db.from('kyc_documents').update(record, { eq: { id: existingDoc.id, owner_id: ownerId } })
          : await db.from('kyc_documents').insert(record);
        if (!rows?.length) throw new Error(`Could not save the ${kind.toUpperCase()} document record.`);
      }));
      const failedUpload = uploads.find((upload) => upload.status === 'rejected');
      if (failedUpload) throw failedUpload.reason;
      setProgress('Assigning your community name…');
      await db.rpc('claim_alias_by_name', { p_alias: alias });
      setProgress('Checking your application…');
      const result = await db.callFn('verify-kyc', {});
      if (result.approved) {
        await db.auth.signOut();
        nav('/login', { replace: true, state: { applicationResult: 'approved' } });
      } else if (result.pending) {
        await db.auth.signOut();
        nav('/login', { replace: true, state: { applicationResult: 'pending' } });
      } else {
        setError(result.reason || 'Your application needs changes. Update your details and submit again.');
      }
    } catch (submitError) {
      const message = submitError.message || 'Could not submit your application. Please try again.';
      setError(message);
      if (/community name.*available|username.*available/i.test(message)) setStep(3);
    } finally { setBusy(false); setProgress(''); }
  };
  const aliasQuery = aliasSearch.trim().replace(/^@/, '').toLowerCase();
  const visibleAliases = [...new Set([initialAlias, ...LOCAL_ALIAS_OPTIONS].filter(Boolean))]
    .filter((item) => item.toLowerCase().includes(aliasQuery))
    .slice(0, ALIAS_DISPLAY_LIMIT);
  const requiredDocKinds = f.gst_choice === 'have' ? ['pan', 'gst', 'cheque'] : ['pan', 'cheque', 'address'];
  const hasFile = (kind) => kind === 'address' ? (Array.isArray(files[kind]) ? files[kind].length > 0 : !!files[kind]) : !!files[kind];
  const requiredDocsReady = requiredDocKinds.every(hasFile);
  return (
    <div className="reg-page">
      <header className="topbar"><Brand /></header>
      <main className="wrap nobar stack">
        <RegistrationStepper current={step} />
        {(error || initialProfile?.reject_reason) && <div className="alert-error" role="alert">{error || initialProfile.reject_reason}</div>}
        {step === 1 && <form className="reg-card stack page-slide" onSubmit={nextFromBusiness}>
          <h1>Business and account details</h1>
          <div><label htmlFor="local-reg-business">Business name</label><input id="local-reg-business" autoComplete="organization" value={f.business_name} onChange={setField('business_name')} /></div>
          <div className="grid2"><div><label htmlFor="local-reg-pan">PAN</label><input id="local-reg-pan" autoCapitalize="characters" maxLength={10} value={f.pan} onChange={setField('pan')} /></div><div><label htmlFor="local-reg-gstin">GSTIN</label><input id="local-reg-gstin" autoCapitalize="characters" maxLength={15} value={f.gstin} onChange={setField('gstin')} /></div></div>
          <div><label htmlFor="local-reg-mobile">Mobile number</label><input id="local-reg-mobile" type="tel" inputMode="numeric" autoComplete="tel" placeholder="98XXXXXXXX" value={f.mobile} onChange={setField('mobile')} required /><p className="hint">RIGR uses this number to contact you about your requests.</p></div>
          <div><label htmlFor="local-reg-email">Email address</label><input id="local-reg-email" type="email" autoComplete="email" required readOnly={emailLoginReady} value={f.email} onChange={setField('email')} /></div>
          {!emailLoginReady && <><div><label htmlFor="local-reg-password">Password</label><input id="local-reg-password" type="password" autoComplete="new-password" minLength={8} value={f.password} onChange={setField('password')} /><p className="hint">Use at least 8 characters.</p></div><div><label htmlFor="local-reg-confirm">Confirm password</label><input id="local-reg-confirm" type="password" autoComplete="new-password" minLength={8} value={f.confirmPassword} onChange={setField('confirmPassword')} /></div></>}
          <label className="reg-check-box"><input type="checkbox" checked={f.digest_opt_in} onChange={setField('digest_opt_in')} /><span className="reg-check-visual" aria-hidden="true" /><span>Weekly WhatsApp update</span></label>
          {!initialProfile && <label className="reg-check-box" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={f.consent} onChange={setField('consent')} /><span className="reg-check-visual" aria-hidden="true" /><span>I agree to the <Link to="/privacy" target="_blank">Privacy policy</Link> and <Link to="/terms" target="_blank">Usage terms</Link>, and to RIGR keeping my business details and documents to verify my business.</span></label>}
          <button className="btn primary block" disabled={!initialProfile && !f.consent}>Next Page</button>
        </form>}
        {step === 2 && (
          <section className="reg-card stack page-slide">
            <h1>Business documents</h1>
            <p className="muted">Add one file for each item. Files stay on this page until you submit the final application.</p>
            {DOCS.map(([kind, label]) => {
              const file = files[kind];
              const action = file ? 'Replace' : 'Upload';
              const required = requiredDocKinds.includes(kind);
              return (
                <div key={kind} className={`reg-doc-card ${file ? 'ok' : ''} ${kind === 'gst' ? 'gst-doc-card' : ''}`}>
                  <div className="reg-doc-details">
                    <strong>{label} {required ? <span className="required-mark">*</span> : <span className="optional-mark">(Optional)</span>}</strong>
                    {kind === 'gst' && <div className="gst-inline-choice">
                      <span>{f.gst_choice === 'have' ? 'I Have GST' : 'I Don’t Have GST'}</span>
                      <button type="button" className={`gst-switch ${f.gst_choice === 'have' ? 'is-on' : ''}`} role="switch" aria-checked={f.gst_choice === 'have'} aria-label="Toggle GST registration" onClick={() => setF((current) => ({ ...current, gst_choice: current.gst_choice === 'have' ? 'none' : 'have' }))}><span aria-hidden="true" /></button>
                    </div>}
                    {kind === 'address' && <small className="reg-doc-help">Upload any one: Electricity Bill, Rent Agreement, or MSME Certificate.</small>}
                    <div className="small muted">{kind === 'address' && Array.isArray(files[kind]) ? (files[kind].map((item) => item.name).join(', ') || 'Not selected') : file?.name || 'Not selected'}</div>
                  </div>
                  {kind === 'gst' && f.gst_choice === 'none' ? <span className="gst-not-registered">Not registered</span> : <label className="btn small reg-doc-upload">
                      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 13V3m-4 4 4-4 4 4M4 12v4h12v-4" /></svg>
                      {action}
                      <input className="sr" type="file" multiple={kind === 'address'} accept="image/*,application/pdf" aria-label={`${action} ${label}`} onChange={(event) => {
                        const selected = [...(event.currentTarget.files || [])];
                        if (selected.length) setFiles((current) => ({ ...current, [kind]: kind === 'address' ? selected.slice(0, 3) : selected[0] }));
                        event.currentTarget.value = '';
                      }} />
                    </label>}
                </div>
              );
            })}
            <div className="row"><BackBtn onClick={() => setStep(1)} /><button className="btn primary grow" disabled={!requiredDocsReady} onClick={() => setStep(3)}>Next Page</button></div>
          </section>
        )}
        {step === 3 && <section className="reg-card stack page-slide"><h1>Choose your community username</h1><label htmlFor="local-alias-search">Search usernames</label><input id="local-alias-search" type="search" placeholder="Search username" value={aliasSearch} onChange={(event) => setAliasSearch(event.target.value)} /><div className="alias-list" role="radiogroup" aria-label="Community usernames">{visibleAliases.map((item) => <button key={item} type="button" role="radio" aria-checked={alias === item} className={`alias-opt ${alias === item ? 'sel' : ''}`} onClick={() => setAlias(item)}><span aria-hidden="true">{alias === item ? '◉' : '○'}</span>@{item}</button>)}</div><div className="row"><BackBtn onClick={() => setStep(2)} /><button className="btn primary grow" disabled={!alias} onClick={() => setStep(4)}>Next Page</button></div></section>}
        {step === 4 && <section className="reg-card stack page-slide"><h1>Review and submit</h1><div className="card"><strong>{f.business_name}</strong><p className="small muted">{f.email} · @{alias}</p><p className="small muted">{DOCS.filter(([kind]) => files[kind]).length} documents selected</p></div><p>RIGR checks first-time applications automatically. Repeat applications go to the admin team. You can use the app once your application is approved.</p>{busy && <div className="register-submit-progress" role="status"><span className="pull-refresh-spinner" aria-hidden="true" />{progress}</div>}<div className="row"><BackBtn disabled={busy} onClick={() => setStep(3)} /><button type="button" className="back-btn reg-submit-button" disabled={busy} onClick={submitApplication}><span>{busy ? 'Sending for review…' : 'Submit'}</span></button></div></section>}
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
    {busy ? <Spinner /> : error ? <><div className="field-error" role="alert">{error}</div><button className="btn primary block" onClick={provision}>Try again</button></> : <p className="muted">Your account is ready. Loading the remaining registration steps…</p>}
  </div></main></div>;
}

function RegistrationStart({ refresh, onFinishing, onComplete }) {
  const [details, setDetails] = useState({ business_name: '', pan: '', gstin: '', mobile: '', email: '' });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [verifiedId, setVerifiedId] = useState('');
  const [wait, startCooldown] = useOtpCooldown();
  const [busy, setBusy] = useState(false);
  const [finishingRegistration, setFinishingRegistration] = useState(false);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const send = async (event) => {
    event?.preventDefault();
    if (busy || wait > 0) return;
    const number = normMobile(details.mobile);
    if (!number) { setError('Enter a 10-digit Indian mobile number.'); return; }
    setBusy(true); setError('');
    try { await db.auth.sendOtp(number); setSent(true); startCooldown(); }
    catch (err) { setError(err.message || 'Could not send the verification code.'); }
    finally { setBusy(false); }
  };
  const verify = async (event) => {
    event.preventDefault(); setError('');
    const email = details.email.trim().toLowerCase();
    if (!details.business_name.trim()) { setError('Enter your business name.'); return; }
    if (!/^\S+@\S+\.\S+$/.test(email)) { setError('Enter a valid email address.'); return; }
    if (password.length < 8) { setError('Use at least 8 characters for your password.'); return; }
    if (password !== confirmPassword) { setError('Passwords do not match.'); return; }
    if (!consent) { setError('Please agree to the privacy policy and usage terms.'); return; }
    setBusy(true); setFinishingRegistration(true); onFinishing(true);
    let didVerify = !!verifiedId;
    try {
      let id = verifiedId;
      if (!id) {
        const auth = await db.auth.verifyOtp(normMobile(details.mobile), code.trim(), { join: true });
        id = auth?.user?.id || auth?.session?.user?.id;
        if (!id) throw new Error('Phone verified, but the account could not be created. Try again.');
        didVerify = true;
        setVerifiedId(id);
      }
      await db.auth.setVendorCredentials(email, password);
      await updateProfileChecked(id, {
        business_name: details.business_name.trim(), pan: details.pan.trim().toUpperCase(),
        gstin: details.gstin.trim().toUpperCase(), email, digest_opt_in: true,
        registration_consent_at: new Date().toISOString(),
      }, { eq: { id } });
      await refresh(); onComplete();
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
    if (password.length < 8) { setError('Use at least 8 characters for your password.'); return; }
    if (password !== confirmPassword) { setError('Passwords do not match.'); return; }
    if (!consent) { setError('Please agree to the privacy policy and usage terms.'); return; }
    if (details.mobile.trim()) { setError('To skip phone verification, clear the mobile number first.'); return; }
    setBusy(true); setFinishingRegistration(true); onFinishing(true);
    try {
      const signup = await db.auth.vendorSignUp(email, password, {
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
  if (finishingRegistration) return <div className="auth-page"><header className="topbar"><Brand /></header><main className="auth-main"><div className="register-start-flow"><RegistrationStepper current={2} /><section className="auth-card stack register-transition" role="status" aria-live="polite"><span className="pull-refresh-spinner" aria-hidden="true" /><h1>Preparing your document step…</h1><p className="muted">Your account is being set up. This screen will continue as soon as it’s ready.</p></section></div></main></div>;
  return <div className="auth-page"><header className="topbar"><Brand /></header><section className="auth-banner"><div className="auth-banner-inner"><h1>Vendor registration</h1><span className="auth-wa-pill">Business details and account setup</span></div></section><main className="auth-main"><div className="register-start-flow"><RegistrationStepper current={1} /><form className="auth-card stack register-start-card" onSubmit={(event) => { event.preventDefault(); if (sent || verifiedId) verify(event); }} noValidate>
    <h2 style={{ margin: 0 }}>Business details</h2>
    <div><label htmlFor="register-business-name">Business name</label><input id="register-business-name" autoComplete="organization" required value={details.business_name} onChange={updateDetail('business_name')} /></div>
    <div className="grid2"><div><label htmlFor="register-pan">PAN</label><input id="register-pan" autoCapitalize="characters" maxLength={10} value={details.pan} onChange={updateDetail('pan')} /></div><div><label htmlFor="register-gstin">GSTIN</label><input id="register-gstin" autoCapitalize="characters" maxLength={15} value={details.gstin} onChange={updateDetail('gstin')} /></div></div>
    <div><label htmlFor="register-mobile">Mobile number <span className="muted small">(optional)</span></label><div className="auth-phone-wrap"><span className="auth-cc">+91</span><input id="register-mobile" type="tel" inputMode="numeric" autoComplete="tel" placeholder="98XXXXXXXX" value={details.mobile} readOnly={!!verifiedId} onChange={updateMobile} /><button type="button" className="register-send-otp" disabled={!validPhone || busy || !!verifiedId || wait > 0} onClick={send}>{verifiedId ? 'Verified' : wait > 0 ? `Wait ${wait}s` : sent ? 'Resend OTP' : 'Send OTP'}</button></div><p className="hint">Optional. Verify with WhatsApp if you enter a number.</p></div>
    {sent && !verifiedId && <div><label htmlFor="register-otp">WhatsApp OTP</label><input id="register-otp" className="auth-otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value)} /></div>}
    {DEMO && sent && <div className="alert-ok small">Demo OTP: <strong>123456</strong></div>}
    <div><label htmlFor="register-email">Email address</label><input id="register-email" type="email" autoComplete="email" required value={details.email} onChange={updateDetail('email')} /></div>
    <div><label htmlFor="register-password">Password</label><input id="register-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /><p className="hint">Use at least 8 characters.</p></div>
    <div><label htmlFor="register-confirm-password">Confirm password</label><input id="register-confirm-password" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></div>
    <label className="reg-check-box" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span className="reg-check-visual" aria-hidden="true" /><span>I agree to the <Link to="/privacy" target="_blank">Privacy policy</Link> and <Link to="/terms" target="_blank">Usage terms</Link>, and to RIGR keeping my business details and documents to verify my business.</span></label>
    {error && <div className="field-error" role="alert">{error}</div>}
    {validPhone && !sent && !verifiedId && <button type="button" className="btn primary block" disabled={busy || wait > 0 || !consent} onClick={send}>{busy ? 'Sending OTP…' : 'Send OTP and continue'}</button>}
    {sent && !verifiedId && <button className="btn primary block" disabled={busy || !consent || code.trim().length < 6}>{busy ? 'Verifying…' : 'Verify OTP and continue'}</button>}
    {verifiedId && <button className="btn primary block" disabled={busy || !consent}>{busy ? 'Saving…' : 'Continue registration'}</button>}
    {!details.mobile.trim() && !verifiedId && <button type="button" className={`btn ${sent ? '' : 'primary'} block`} disabled={busy || !consent} onClick={registerByEmail}>{busy ? 'Saving and continuing…' : 'Next Page'}</button>}
    <BackBtn to="/login" label="Back to login" />
  </form></div></main></div>;
}

function VendorEmailSetup({ profile, refresh, nav }) {
  const [email, setEmail] = useState(profile.email || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault(); setError('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter a valid email address.'); return; }
    if (password.length < 8) { setError('Use at least 8 characters for your password.'); return; }
    if (password !== confirmPassword) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      await db.auth.setVendorCredentials(email, password);
      await updateProfileChecked(profile.id, { email: email.trim().toLowerCase() });
      await refresh();
      nav('/app/equipment', { replace: true });
    } catch (err) { setError(err.message || 'Could not set up email sign-in.'); }
    finally { setBusy(false); }
  };
  return <div className="reg-page"><header className="topbar"><Brand /></header><main className="wrap nobar stack">
    <RegistrationStepper current={1} />
    <div className="reg-card">
      <form className="stack" onSubmit={submit}>
        <h1 style={{ margin: 0 }}>Add Email Sign-In</h1>
        <p className="muted" style={{ margin: 0 }}>Add a registered email and password so you can sign in either way.</p>
        <div><label htmlFor="setup-vendor-email">Email Address</label><input id="setup-vendor-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div><label htmlFor="setup-vendor-password">Password</label><input id="setup-vendor-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <div><label htmlFor="setup-vendor-confirm">Confirm Password</label><input id="setup-vendor-confirm" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} /></div>
        <p className="hint">Check your email and verify the address before using email sign-in. WhatsApp OTP will continue to work.</p>
        {error && <div className="field-error" role="alert">{error}</div>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Save Email And Password'}</button>
        <button type="button" className="btn block" onClick={() => nav('/app/equipment', { replace: true })}>Continue With WhatsApp OTP</button>
      </form>
    </div>
  </main></div>;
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
            {current === 4 && <Review profile={profile} waitForProfileWrites={waitForProfileWrites} back={() => go(3)} done={(result) => nav('/login', { replace: true, state: { applicationResult: result } })} />}
          </div>
        </div>
      </main>
    </div>
  );
}

function Details({ profile, emailLoginReady, saveProfilePatch, next }) {
  const [f, setF] = useState({ mobile: profile.mobile ? String(profile.mobile).replace(/^91/, '') : '', business_name: profile.business_name || '', pan: profile.pan || '', gstin: profile.gstin || '', email: profile.email || '', digest: profile.digest_opt_in !== false, consent: false });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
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
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) er.email = 'Enter a valid email address.';
    if (!emailLoginReady && password.length < 8) er.password = 'Use at least 8 characters.';
    if (!emailLoginReady && password !== confirmPassword) er.confirmPassword = 'Passwords do not match.';
    if (!f.consent && !profile.business_name) er.consent = 'Please tick to agree.';
    setErr(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      let pid = profile.id;
      if (!pid) throw new Error('Verify your WhatsApp number before continuing registration.');
      if (!emailLoginReady) await db.auth.setVendorCredentials(f.email.trim(), password);
      await saveProfilePatch({
        business_name: f.business_name.trim(), pan, gstin, email: f.email.trim().toLowerCase(), digest_opt_in: f.digest,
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
        <div><label htmlFor="gst">GSTIN</label><input id="gst" type="text" autoCapitalize="characters" maxLength={15} value={f.gstin} onChange={set('gstin')} />{err.gstin && <p className="field-error">{err.gstin}</p>}</div>
      </div>
      {!profile.id && (
        <div>
          <label htmlFor="reg-mob">{t('Mobile number')} (optional)</label>
          <div className="auth-phone-wrap">
            <span className="auth-cc">+91</span>
            <input id="reg-mob" type="tel" inputMode="numeric" autoComplete="tel" placeholder="98XXXXXXXX" value={f.mobile} onChange={set('mobile')} />
          </div>
          {err.mobile && <p className="field-error">{err.mobile}</p>}
        </div>
      )}
      <div><label htmlFor="em">Email address</label><input id="em" type="email" autoComplete="email" required readOnly={emailLoginReady} value={f.email} onChange={set('email')} />{err.email && <p className="field-error">{err.email}</p>}{emailLoginReady && <p className="hint">This email is linked to your sign-in account.</p>}</div>
      {!emailLoginReady && <>
        <div><label htmlFor="reg-password">Password</label><input id="reg-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />{err.password && <p className="field-error">{err.password}</p>}</div>
        <div><label htmlFor="reg-confirm-password">Confirm password</label><input id="reg-confirm-password" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />{err.confirmPassword && <p className="field-error">{err.confirmPassword}</p>}</div>
        <p className="hint">We’ll send a verification email before email and password sign-in is enabled.</p>
      </>}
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
      const blob = file.type === 'application/pdf' ? file : await compressImage(file, 2000, 0.85);
      if (blob.size > 5 * 1024 * 1024) throw new Error('File is over 5 MB. Upload a smaller photo or PDF.');
      const path = await db.upload('owner-docs', `${profile.id}/${kind}-${Date.now()}`, blob);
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
      {!offers ? <Spinner /> : (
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
      <p>RIGR checks first-time applications automatically. Repeat applications go to the admin team.</p>
      {err && <div className="field-error" role="alert">{err}</div>}
      <div className="row"><BackBtn onClick={back} /><button className="btn primary grow" disabled={busy} onClick={submit}>{busy ? 'Sending…' : 'Send for review'}</button></div>
    </div>
  );
}
