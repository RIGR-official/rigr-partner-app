import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { DEMO } from '../lib/config.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { compressImage } from '../lib/img.js';
import { normMobile } from '../lib/validate.js';
import { t, useLang } from '../lib/i18n.js';
import { Brand, Spinner } from '../components/ui.jsx';

const DOCS = [
  ['pan', 'PAN card copy'], ['gst', 'GST registration certificate'], ['cheque', 'Cancelled cheque or bank proof'], ['address', 'Business address proof'],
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
  const { session, profile, loading, refresh } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState(null);
  const [registrationFinishing, setRegistrationFinishing] = useState(false);
  const [profileEdits, setProfileEdits] = useState({});
  const [profileSaveError, setProfileSaveError] = useState('');
  const profileWrites = useRef([]);
  useEffect(() => {
    const onBack = () => { if (profile?.status === 'draft') db.auth.signOut(); };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [profile?.status]);
  if (loading) return <div className="wrap"><Spinner /></div>;
  const finishInitialRegistration = () => { setStep(2); setRegistrationFinishing(false); };
  if (registrationFinishing) return <RegistrationStart refresh={refresh} onFinishing={setRegistrationFinishing} onComplete={finishInitialRegistration} />;
  if (session && !profile && session.user?.user_metadata?.rigr_registration) return <ProvisionEmailSignup session={session} refresh={refresh} />;
  if (!session || !profile) return <RegistrationStart refresh={refresh} onFinishing={setRegistrationFinishing} onComplete={finishInitialRegistration} />;
  const emailLoginReady = !!session?.user?.user_metadata?.rigr_vendor_email_login;
  if (profile?.status === 'approved' && emailLoginReady) return <Navigate to="/app/equipment" replace />;
  if (profile?.status === 'approved') return <VendorEmailSetup profile={profile} refresh={refresh} nav={nav} />;
  if (profile?.status === 'pending' || profile?.status === 'suspended') return <Navigate to="/app/status" replace />;
  const trackProfileWrite = (key, operation) => {
    setProfileSaveError('');
    const previous = profileWrites.current.find((item) => item.key === key);
    const entry = { key, error: null, promise: null };
    entry.promise = (previous ? previous.promise : Promise.resolve()).then(operation).catch((error) => {
      entry.error = error;
      setProfileSaveError(error.message || 'Could not save your registration. Please retry.');
      return false;
    });
    profileWrites.current = [...profileWrites.current.filter((item) => item.key !== key), entry];
    return entry.promise;
  };
  const saveProfilePatch = (patch) => {
    setProfileEdits((current) => ({ ...current, ...patch }));
    return trackProfileWrite('details', () => updateProfileChecked(profile.id, patch));
  };
  const saveAlias = (id) => {
    setProfileEdits((current) => ({ ...current, alias_id: id }));
    return trackProfileWrite('alias', () => db.rpc('choose_alias', { pick: id }));
  };
  const updateLocalProfile = (patch) => setProfileEdits((current) => ({ ...current, ...patch }));
  const waitForProfileWrites = async () => {
    const writes = profileWrites.current;
    await Promise.all(writes.map((item) => item.promise));
    const failed = writes.find((item) => item.error);
    if (failed) throw failed.error;
  };
  return <Wizard profile={{ ...(profile || {}), ...profileEdits }} emailLoginReady={emailLoginReady} step={step} setStep={setStep} refresh={refresh} nav={nav} profileSaveError={profileSaveError} saveProfilePatch={saveProfilePatch} saveAlias={saveAlias} updateLocalProfile={updateLocalProfile} waitForProfileWrites={waitForProfileWrites} />;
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
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  useEffect(() => { if (wait <= 0) return undefined; const timer = setTimeout(() => setWait((value) => value - 1), 1000); return () => clearTimeout(timer); }, [wait]);
  const send = async (event) => {
    event?.preventDefault();
    const number = normMobile(details.mobile);
    if (!number) { setError('Enter a 10-digit Indian mobile number.'); return; }
    setBusy(true); setError('');
    try { await db.auth.sendOtp(number); setSent(true); setWait(30); }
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
    setBusy(true); onFinishing(true);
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
      }, { eq: { id } });
      await refresh(); onComplete();
    } catch (err) {
      setError(err.message || 'Could not finish your registration.');
      if (!didVerify) onFinishing(false);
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
    setBusy(true); onFinishing(true);
    try {
      const signup = await db.auth.vendorSignUp(email, password, {
        business_name: details.business_name.trim(), pan: details.pan.trim().toUpperCase(),
        gstin: details.gstin.trim().toUpperCase(), mobile: null,
      });
      const id = signup?.user?.id || signup?.session?.user?.id;
      if (!signup?.session || !id) throw new Error('The account was created but could not be signed in. Please try logging in.');
      // The register-vendor Node function creates the auth user and profile together.
      // Avoid repeating the profile SELECT + UPDATE from the browser.
      await refresh(); onComplete();
    } catch (err) {
      setError(err.message || 'Could not create your account.');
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
    <label className="reg-check-box" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} style={{ marginTop: 4 }} /><span>I agree to the <Link to="/privacy" target="_blank">Privacy policy</Link> and <Link to="/terms" target="_blank">Usage terms</Link>, and to RIGR keeping my business details and documents to verify my business.</span></label>
    {error && <div className="field-error" role="alert">{error}</div>}
    {validPhone && !sent && !verifiedId && <button type="button" className="btn primary block" disabled={busy || wait > 0} onClick={send}>{busy ? 'Sending OTP…' : 'Send OTP and continue'}</button>}
    {sent && !verifiedId && <button className="btn primary block" disabled={busy || code.trim().length < 6}>{busy ? 'Verifying…' : 'Verify OTP and continue'}</button>}
    {verifiedId && <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Continue registration'}</button>}
    {!details.mobile.trim() && !verifiedId && <button type="button" className={`btn ${sent ? '' : 'primary'} block`} disabled={busy} onClick={registerByEmail}>{busy ? 'Saving and continuing…' : 'Next Page'}</button>}
    <Link className="login-back-link" to="/login">Back to login</Link>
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
  return <div className="auth-page"><header className="topbar"><Brand /></header><section className="auth-banner"><div className="auth-banner-inner"><h1>Add email sign-in</h1><span className="auth-wa-pill">Verify with your phone OTP first</span></div></section><main className="auth-main"><form className="auth-card stack" onSubmit={submit}>
    <p className="muted" style={{ margin: 0 }}>Add a registered email and password so you can sign in either way.</p>
    <div><label htmlFor="setup-vendor-email">Email address</label><input id="setup-vendor-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
    <div><label htmlFor="setup-vendor-password">Password</label><input id="setup-vendor-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
    <div><label htmlFor="setup-vendor-confirm">Confirm password</label><input id="setup-vendor-confirm" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} /></div>
    <p className="hint">Check your email and verify the address before using email sign-in. WhatsApp OTP will continue to work.</p>
    {error && <div className="field-error" role="alert">{error}</div>}
    <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Save email and password'}</button>
    <button type="button" className="btn block" onClick={() => nav('/app/equipment', { replace: true })}>Continue with WhatsApp OTP</button>
  </form></main></div>;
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
      const write = saveProfilePatch({ business_name: f.business_name.trim(), pan, gstin, email: f.email.trim().toLowerCase(), digest_opt_in: f.digest });
      next();
      await write;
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
      <label className="reg-check-box"><input type="checkbox" checked={f.digest} onChange={set('digest')} /><span>Weekly WhatsApp Update</span></label>
      {!profile.business_name && (<label className="reg-check-box" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={f.consent} onChange={set('consent')} style={{ marginTop: 4 }} /><span>I agree to the <Link to="/privacy" target="_blank">Privacy policy</Link> and <Link to="/terms" target="_blank">Usage terms</Link>, and to RIGR keeping my PAN, GST and documents to verify my business.</span></label>)}
      {err.consent && <p className="field-error">{err.consent}</p>}
      {err.form && <p className="field-error" role="alert">{err.form}</p>}
      <button className="btn primary block" disabled={busy}>{t('Continue')}</button>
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
      await db.from('kyc_documents').insert({ owner_id: profile.id, kind, path });
      reload();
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
          <button className="btn" onClick={back}>{t('Back')}</button>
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
    try { const r = await db.rpc('more_aliases'); setFresh(r.length - offers.length); setOffers(r); updateLocalProfile({ alias_refreshes: (profile.alias_refreshes || 0) + 1 }); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const choose = async () => {
    setBusy(true); setErr('');
    saveAlias(sel);
    setBusy(false);
    next();
  };
  if (profile.alias_id) return (<div className="stack"><h1>Your community name</h1><div className="alert-ok">You are already set up with a community name.</div><div className="row"><button className="btn" onClick={back}>{t('Back')}</button><button className="btn primary grow" onClick={next}>{t('Continue')}</button></div></div>);
  return (
    <div className="stack">
      <h1>Pick your community name</h1>
      <p className="muted">Other owners see only this name. It cannot be changed later.</p>
      {offers && offers.length === 0 && <div className="alert-warn" role="alert"><strong>More Names Coming.</strong> Your details are saved. Please come back soon.</div>}
      {!offers ? <Spinner /> : (
        <div className="alias-list" role="radiogroup" aria-label="Community names">
          {offers.map((o, i) => (
            <button key={o.id} type="button" role="radio" aria-checked={sel === o.id} className={`alias-opt ${sel === o.id ? 'sel' : ''} ${i < fresh ? 'new' : ''}`} onClick={() => setSel(o.id)}>
              <span aria-hidden="true">{sel === o.id ? '◉' : '○'}</span>{o.alias}
            </button>
          ))}
        </div>
      )}
      {err && <div className="field-error" role="alert">{err}</div>}
      <button className="btn block" disabled={busy || left <= 0 || !offers} onClick={more}>{left > 0 ? `Show 3 more (${left} left)` : 'No more refreshes. Pick any of your 9 names.'}</button>
      <div className="row"><button className="btn" onClick={back}>{t('Back')}</button><button className="btn primary grow" disabled={!sel || busy} onClick={choose}>Confirm name</button></div>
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
      await db.rpc('submit_owner_for_review');
      await db.auth.signOut();
      done('pending');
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
      <p>Your registration and documents will be sent to the admin team. Your account stays locked until an admin approves it. You’ll see “Documents under review” after submission.</p>
      {err && <div className="field-error" role="alert">{err}</div>}
      <div className="row"><button className="btn" onClick={back}>{t('Back')}</button><button className="btn primary grow" disabled={busy} onClick={submit}>{busy ? 'Sending…' : 'Send for review'}</button></div>
    </div>
  );
}
