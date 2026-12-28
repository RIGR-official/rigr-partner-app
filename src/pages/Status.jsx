import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { db } from '../lib/db.js';
import { useLang } from '../lib/i18n.js';
import { Brand, Spinner } from '../components/ui.jsx';
import FeatureIcon from '../components/FeatureIcon.jsx';

// Shown until an admin approves the account. No tab opens before that.
export default function Status() {
  useLang();
  const { profile, loading, refresh } = useAuth();
  if (loading) return <div className="wrap"><Spinner /></div>;
  if (!profile) return <Navigate to="/login" replace />;
  if (profile.status === 'approved') return <Navigate to="/app/equipment" replace />;
  if (profile.status === 'draft' || profile.status === 'rejected') return <Navigate to="/register" replace />;
  const suspended = profile.status === 'suspended';
  return (
    <main className="wrap nobar stack center" style={{ paddingTop: '3rem' }}>
      <Brand to={null} onLight />
      <h1 className="feature-heading feature-heading--center"><FeatureIcon name={suspended ? 'person' : 'ownership'} />{suspended ? 'Your Account Is On Hold' : 'Documents Under Review'}</h1>
      <p className="muted">{suspended ? 'Please contact RIGR.' : 'Your application is with the admin team. You can sign in and use the site after it is approved.'}</p>
      {suspended && <a className="btn primary" href="https://wa.me/919266767700">Message RIGR on WhatsApp</a>}
      <button className="btn" onClick={refresh}>Check again</button>
      <button className="linkbtn" onClick={async () => { await db.auth.signOut(); }}>Log out</button>
      <p className="small"><Link to="/privacy">Privacy policy</Link> · <Link to="/terms">Usage terms</Link></p>
    </main>
  );
}
