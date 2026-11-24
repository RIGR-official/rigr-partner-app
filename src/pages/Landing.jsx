import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../lib/db.js';
import { t, useLang } from '../lib/i18n.js';
import { DemoFlag, LangSwitch, PolicyFooter, InstallBanner } from '../components/ui.jsx';

// The logged-out teaser. It proves the app is alive and useful but never shows real owner data.
// Locked areas are plain placeholders (not blurred real data), and every number shown is a real figure.
export default function Landing() {
  useLang();
  const [teaser, setTeaser] = useState(null);
  useEffect(() => { document.title = 'RIGR Owners: list machines, get paid, park free'; db.callFn('teaser', {}).then(setTeaser).catch(() => setTeaser({ enquiries: [] })); }, []);
  const hot = (teaser?.enquiries || []).filter((e) => e.total > 12).sort((a, b) => b.total - a.total).slice(0, 2);
  return (
    <div>
      <DemoFlag />
      <header className="topbar"><span className="brand">RIG<b>R</b></span><div className="row"><LangSwitch /><Link to="/login" className="linkbtn">{t('Log in')}</Link></div></header>
      <section className="hero">
        <div className="wrap nobar stack" style={{ padding: 0 }}>
          <span className="chip orange">Verified owners only</span>
          <h1>More hire enquiries. Payment advices in one tap. Free expert help.</h1>
          <p>RIGR is the managed marketplace for heavy equipment. Owners list a machine once; RIGR brings the hire, handles the renter, and sends the payment advice.</p>
          <Link className="btn primary block" to="/login?join=1">{t('Join with your mobile number')}</Link>
        </div>
      </section>

      <main className="wrap stack" style={{ paddingBottom: '2rem' }}>
        <section className="card" aria-labelledby="dem">
          <h2 id="dem">Enquiries RIGR received this week</h2>
          {hot.length > 0 ? (
            <>
              {hot.map((e) => (<div key={e.category} className="row between"><span>{e.category}</span><strong>{e.total}</strong></div>))}
              <div className="locked" style={{ marginTop: '.6rem' }}><span className="lock-badge">Members only</span><div className="ph w80" /><div className="ph w60" /><p className="small muted">More machine types and cities, shown to members.</p></div>
            </>
          ) : (
            <>
              <p><strong>What you are missing out on</strong></p>
              <ul className="stack" style={{ margin: 0, paddingLeft: '1.1rem' }}>
                <li>Free expert technician for every listed machine</li>
                <li>Free parking at select locations</li>
                <li>An owners-only community, and many more benefits</li>
              </ul>
            </>
          )}
        </section>

        <section className="card" aria-labelledby="com">
          <div className="row between"><h2 id="com">{t('Community')}</h2><span className="chip">Example</span></div>
          <p className="small muted">An example of what owners ask and how RIGR helps.</p>
          <div className="fade-out">
            <div className="msg"><div className="meta"><b>SteadyBucket</b><span className="chip">OP</span></div><p>My excavator's arm is slow in the morning and speeds up after an hour. What should I check?</p></div>
            <div className="msg d1"><div className="meta"><b>RIGR Expert</b><span className="chip badge-expert">RIGR Expert</span></div><p>That pattern usually points to the hydraulic oil. First check the level and the grade, then see whether the filter was changed on schedule. If it is...</p></div>
          </div>
          <div className="locked" style={{ marginTop: '.4rem' }}><span className="lock-badge">Members only</span><div className="ph w80" /><div className="ph w60" /></div>
        </section>

        <section className="card" aria-labelledby="ord">
          <div className="row between"><h2 id="ord">{t('Order History')}</h2><span className="chip">Sample</span></div>
          <p className="small muted">Every paid order comes with a payment advice you can download.</p>
          <div className="locked"><span className="lock-badge">Sample screen</span><div className="ph w80" /><div className="ph w60" /><button className="btn small" disabled>{t('Download advice')}</button></div>
        </section>

        <section className="grid2">
          <div className="card"><h3>Free technician</h3><p className="small muted">Request a RIGR technician for any listed machine. Visit and labour are free.</p><div className="locked"><span className="lock-badge">Members only</span><div className="ph w60" /></div></div>
          <div className="card"><h3>Operators</h3><p className="small muted">RIGR connects you with an operator, with no fee from RIGR.</p><div className="locked"><span className="lock-badge">Members only</span><div className="ph w60" /></div></div>
        </section>

        <section className="card">
          <h2>How to join</h2>
          <ol className="stack" style={{ margin: 0, paddingLeft: '1.2rem' }}>
            <li>Enter your mobile number and the code sent on WhatsApp (about 30 seconds).</li>
            <li>Pick your community name.</li>
            <li>Upload your PAN, GST certificate, a cancelled cheque and address proof when ready. We save your progress.</li>
          </ol>
        </section>
      </main>
      <div className="sticky-cta"><Link className="btn primary block" to="/login?join=1">{t('Join')}</Link></div>
      <PolicyFooter />
      <InstallBanner withBar={false} />
    </div>
  );
}
