import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Brand } from '../components/ui.jsx';
import { db } from '../lib/db.js';

export default function RegistrationSubmitted() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
      <section className="auth-card registration-success-card stack" aria-labelledby="registration-thanks">
        <div className="registration-success-tick" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none"><path d="m13 24 7 7 16-17" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
        <h1 id="registration-thanks">{state?.approved ? 'Registration approved' : 'Thank you for registering!'}</h1>
        {!state?.approved && <p role="status">Your registration has been submitted for review.</p>}
        <p className="muted">{state?.approved ? 'Your registration is approved. You can log in with your registered mobile number and WhatsApp OTP.' : 'Our team will review your registration. Once it is approved, you can log in with your registered mobile number and WhatsApp OTP.'}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <button type="button" className="btn primary block" onClick={login} disabled={busy}>{busy ? 'Opening login…' : 'Login'}</button>
      </section>
    </main>
  </div>;
}
