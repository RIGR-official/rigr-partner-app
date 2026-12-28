import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useAuth } from '../lib/auth.jsx';
import { Spinner, useToast } from '../components/ui.jsx';
import FeatureIcon from '../components/FeatureIcon.jsx';

export default function ChooseUsername() {
  const { profile, refresh } = useAuth();
  const nav = useNavigate();
  const [offers, setOffers] = useState(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const saving = useRef(false);
  const [, setToast, toastEl] = useToast();

  // Refreshes can overlap with Realtime profile updates. Navigate only once
  // the auth context has the saved alias, so Shell cannot redirect us back.
  useEffect(() => {
    if (profile?.alias_id) nav('/app/equipment', { replace: true });
  }, [profile?.alias_id, nav]);

  useEffect(() => {
    let active = true;
    if (!profile?.id || profile.alias_id) return undefined;
    db.rpc('offer_aliases')
      .then((rows) => {
        if (!active) return;
        const names = (rows || []).slice(0, 5);
        setOffers(names);
        setSelected(names[0]?.id || '');
      })
      .catch((e) => { if (active) setErr(e.message || 'Could not load usernames.'); });
    return () => { active = false; };
  }, [profile?.id, profile?.alias_id]);

  const choose = async () => {
    if (!selected || saving.current || profile?.alias_id) return;
    saving.current = true;
    setBusy(true);
    setErr('');
    try {
      await db.rpc('choose_alias', { pick: selected });
      await refresh();
      setToast('Username selected.');
    } catch (e) {
      setErr(e.message || 'Could not save your username.');
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="stack username-gate" style={{ maxWidth: 520, margin: '0 auto', paddingBottom: '5.5rem' }}>
      {toastEl}
      <div className="card stack" style={{ gap: '.45rem' }}>
        <h1 className="feature-heading" style={{ margin: 0, fontSize: 'var(--text-large)' }}><FeatureIcon name="person" compact />Choose Your Username</h1>
        <p className="muted" style={{ margin: 0 }}>Choose one name to use in the vendor community.</p>
        <p className="small muted" style={{ margin: 0 }}>Only these five names are available for this login.</p>
      </div>
      <section className="card stack">
        {offers === null ? <Spinner /> : offers.length === 0 ? (
          <p className="small muted" role="status">No usernames are available right now. Please try again later.</p>
        ) : (
          <div className="alias-list" role="radiogroup" aria-label="Available usernames">
            {offers.map((name) => (
              <button
                key={name.id}
                type="button"
                role="radio"
                aria-checked={selected === name.id}
                className={'alias-opt ' + (selected === name.id ? 'sel' : '')}
                disabled={busy}
                onClick={() => setSelected(name.id)}
              >
                @{name.alias}
              </button>
            ))}
          </div>
        )}
        {err && <div className="field-error" role="alert">{err}</div>}
        <button type="button" className="btn primary block" disabled={busy || !selected} onClick={choose}>
          {busy ? '...' : 'Confirm Username'}
        </button>
      </section>
    </div>
  );
}
