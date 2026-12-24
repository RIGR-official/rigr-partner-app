import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Brand } from '../components/ui.jsx';
import { db } from '../lib/db.js';

export default function RegistrationSubmitted() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { profile } = useAuth();
  const [saved, setSaved] = useState(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = async () => {
    setChecking(true); setError('');
    try {
      const result = await db.callFn('verify-kyc', { statusOnly: true });
      if (!result.status) throw new Error('Could not confirm the current registration status.');
      setSaved(result);
    } catch (error) { setError(error.message || 'Could not load your current status. Please check again.'); }
    finally { setChecking(false); }
  };
  useEffect(() => {
    if (!profile?.id) return;
    void load();
    const onFocus = () => { void load(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [profile?.id]);
  const status = saved?.status || (state?.approved ? 'approved' : state?.pending || state?.nameReview ? 'pending' : profile?.status);
  if (status === 'suspended') return <Navigate to="/app/status" replace />;
  const approved = status === 'approved';
  const pending = status === 'pending';
  const rejected = status === 'rejected';
  const reasons = saved?.reviewReasons?.length ? saved.reviewReasons : [state?.nameReview
    ? 'Our team will check the name on your PAN against your other documents.'
    : 'Our team needs to review your documents before approval.'];
  const login = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      await db.auth.signOut();
      navigate('/login', { replace: true });
    } catch {
      setError('Could not open login. Please try again.');
      setBusy(false);
    }
  };
  return <div className="auth-page">
    <header className="topbar"><Brand /></header>
    <main className="registration-success-main">
      <section className="auth-card registration-success-card stack" aria-labelledby="registration-result">
        <div className="registration-success-tick" aria-hidden="true">
          {approved ? <svg viewBox="0 0 48 48" fill="none"><path d="m13 24 7 7 16-17" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            : <span style={{ fontSize: 'var(--text-display)' }}>{pending ? '◷' : rejected ? '!' : '…'}</span>}
        </div>
        <h1 id="registration-result">{approved ? 'Registration approved' : pending ? 'Registration pending review'
          : rejected ? 'Registration needs changes' : checking ? 'Checking registration status' : 'Registration not submitted'}</h1>
        <div role="status">
          {approved && <p>Your registration is successful. You can now sign in.</p>}
          {pending && <><p>Your application was submitted successfully and is awaiting approval.</p>
            {reasons.map(reason => <p key={reason}>{reason}</p>)}
            <p>No further action is needed now. You can sign in once your application is approved.</p></>}
          {rejected && <p>{saved?.reason || profile?.reject_reason || 'Review your details and documents before submitting again.'}</p>}
          {!approved && !pending && !rejected && !checking && <p>Return to registration to complete your application.</p>}
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        {(pending || error) && <button type="button" className="btn" onClick={load} disabled={checking}>{checking ? 'Checking…' : 'Check status'}</button>}
        {approved ? <button type="button" className="btn primary block" onClick={login} disabled={busy}>{busy ? 'Opening login…' : 'Login'}</button>
          : rejected || (!pending && !checking) ? <button type="button" className="btn primary block" onClick={() => navigate('/register', { replace: true })}>Review application</button>
          : pending && <button type="button" className="linkbtn" onClick={login} disabled={busy}>{busy ? 'Signing out…' : 'Sign out'}</button>}
      </section>
    </main>
  </div>;
}
