import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../lib/db.js';
import { t, useLang } from '../lib/i18n.js';
import { Brand, DemoFlag, LangSwitch, PolicyFooter, InstallBanner } from '../components/ui.jsx';

// The logged-out teaser. It proves the app is alive and useful but never shows real owner data.
// Locked areas are plain placeholders (not blurred real data), and every number shown is a real figure.
export default function Landing() {
  useLang();
  const [teaser, setTeaser] = useState(null);
  useEffect(() => { document.title = 'RIGR Owners'; db.callFn('teaser', {}).then(setTeaser).catch(() => setTeaser({ enquiries: [] })); }, []);
  const hot = (teaser?.enquiries || []).filter((e) => e.total > 12).sort((a, b) => b.total - a.total).slice(0, 2);
  return (
    <div>
      <DemoFlag />
      <header className="topbar"><Brand /><div className="row"><LangSwitch /><Link to="/login" className="linkbtn">{t('Log In')}</Link></div></header>
      <section className="hero">
        <div className="wrap nobar stack" style={{ padding: 0 }}>
          <h1>RIGR Is India’s Largest Marketplace For Heavy Equipment Rental</h1>
          <div>
            <p className="benefits-title">Verified Partner Benefits:</p>
            <ul className="benefits">
              <li>Hire Enquiries</li>
              <li>Timely Payments</li>
              <li>Free Parking</li>
              <li>Operator Support</li>
              <li>Expert Advice</li>
              <li>Free Service</li>
            </ul>
          </div>
        </div>
      </section>

      <main className="wrap stack" style={{ paddingBottom: '2rem' }}>
        {hot.length > 0 && (
          <section className="card" aria-labelledby="dem">
            <h2 id="dem">Enquiries RIGR Received This Week</h2>
            {hot.map((e) => (<div key={e.category} className="row between"><span>{e.category}</span><strong>{e.total}</strong></div>))}
            <div className="locked" style={{ marginTop: '.6rem' }}>
              <span className="lock-badge">Members Only</span>
              <p className="small" style={{ margin: '0 0 .35rem', fontWeight: 600, color: 'var(--navy)' }}>Direct site requirements &amp; monthly rental leads</p>
              <p className="small muted" style={{ margin: 0 }}>Log in or register to match your idle machines with active contractors in your city.</p>
            </div>
          </section>
        )}

        <section className="card stack" aria-labelledby="miss">
          <div>
            <h2 id="miss">What You Are Missing Out?</h2>
            <p className="small muted" style={{ margin: 0 }}>Everything verified RIGR equipment partners get inside the app:</p>
          </div>
          <ul className="miss-list">
            <li>
              <div>
                <div>Continuous Rentals</div>
                <div className="small muted" style={{ fontWeight: 400 }}>Get matched with steady site deployments from verified contractors across India.</div>
              </div>
            </li>
            <li>
              <div>
                <div>Timely Payments</div>
                <div className="small muted" style={{ fontWeight: 400 }}>RIGR handles billing &amp; follow-ups and issues clear payment advices on schedule.</div>
              </div>
            </li>
            <li>
              <div>
                <div>Free Parking</div>
                <div className="small muted" style={{ fontWeight: 400 }}>Book complimentary secure parking bays at RIGR yards between contracts.</div>
              </div>
            </li>
            <li>
              <div>
                <div>Operator Support</div>
                <div className="small muted" style={{ fontWeight: 400 }}>Request vetted machine operators at zero placement fee—pay wages directly.</div>
              </div>
            </li>
            <li>
              <div>
                <div>Free Service Engineer</div>
                <div className="small muted" style={{ fontWeight: 400 }}>Request expert technician visits with free diagnosis &amp; labour for breakdowns.</div>
              </div>
            </li>
            <li>
              <div>
                <div>Support From Owners Community</div>
                <div className="small muted" style={{ fontWeight: 400 }}>Discuss rates, site conditions, and technical fixes anonymously with peer owners &amp; RIGR Experts.</div>
              </div>
            </li>
          </ul>
        </section>

        <section className="card stack" aria-labelledby="com">
          <div className="row between"><h2 id="com">{t('Community')}</h2><span className="chip">Example</span></div>
          <div className="fade-out">
            <div className="msg">
              <div className="meta"><b>SteadyBucket</b><span className="chip">OP</span></div>
              <p>Excavator arm is slow in the morning. What should I check?</p>
            </div>
            <div className="msg d1 solved">
              <div className="meta"><b>RIGR Expert</b><span className="chip badge-expert">RIGR Expert</span><span className="chip ok">Solved</span></div>
              <p>Check the hydraulic oil level and grade first, then the hydraulic filter change date. Let the machine idle 5–10 mins in cold weather before heavy load.</p>
            </div>
          </div>
          <div className="locked" style={{ marginTop: '.2rem' }}>
            <span className="lock-badge">Members Only</span>
            <div className="ph w80" />
            <div className="ph w60" />
          </div>
        </section>

        <section className="card stack" aria-labelledby="ord">
          <div className="row between"><h2 id="ord">{t('Order History')}</h2><span className="chip">Sample</span></div>
          <div className="fade-out" style={{ maxHeight: '3.6rem' }}>
            <div className="row between"><strong>Order #SAMPLE-104</strong><strong>₹1,85,000</strong></div>
            <div className="small muted">Excavator · Gurugram · Highway Site · 30 Days</div>
          </div>
          <div className="locked stack" style={{ gap: '.5rem' }}>
            <span className="lock-badge">Members Only</span>
            <div className="ph w80" />
            <div className="ph w60" />
            <button className="btn small" disabled style={{ alignSelf: 'flex-start' }}>{t('Download Advice')}</button>
          </div>
        </section>

        <section className="card">
          <h2>How To Join</h2>
          <ol className="stack" style={{ margin: 0, paddingLeft: '1.2rem' }}>
            <li>Verify your mobile number on WhatsApp.</li>
            <li>Choose your community name.</li>
            <li>Upload PAN, GST, cancelled cheque and address proof.</li>
          </ol>
        </section>
      </main>
      <div className="sticky-cta">
        <div className="row" style={{ gap: '.6rem', maxWidth: '44rem', margin: '0 auto' }}>
          <Link className="btn primary grow" to="/login">{t('Login')}</Link>
          <Link className="btn grow" to="/register">{t('Register')}</Link>
        </div>
      </div>
      <PolicyFooter />
      <InstallBanner withBar={false} />
    </div>
  );
}
