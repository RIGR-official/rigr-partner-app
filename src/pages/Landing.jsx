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

  const benefits = [
    'Hire Enquiries',
    'Timely Payments',
    'Free Parking',
    'Operator Support',
    'Expert Advice',
    'Free Service',
  ];

  const features = [
    {
      num: '01',
      title: 'Continuous Rentals',
      desc: 'Get matched with steady site deployments from verified contractors across India.',
    },
    {
      num: '02',
      title: 'Timely Payments',
      desc: 'RIGR handles billing & follow-ups and issues clear payment advices on schedule.',
    },
    {
      num: '03',
      title: 'Free Parking',
      desc: 'Book complimentary secure parking bays at RIGR yards between contracts.',
    },
    {
      num: '04',
      title: 'Operator Support',
      desc: 'Request vetted machine operators at zero placement fee—pay wages directly.',
    },
    {
      num: '05',
      title: 'Free Service Engineer',
      desc: 'Request expert technician visits with free diagnosis & labour for breakdowns.',
    },
    {
      num: '06',
      title: 'Support From Owners Community',
      desc: 'Discuss rates, site conditions, and technical fixes anonymously with peer owners & RIGR Experts.',
    },
  ];

  return (
    <div className="landing-page">
      <DemoFlag />
      <header className="topbar"><Brand /><div className="row"><LangSwitch /><Link to="/login" className="linkbtn">{t('Log In')}</Link></div></header>

      <section className="lp-hero">
        <div className="lp-hero-inner">
          <span className="lp-eyebrow">Verified Partner Benefits</span>
          <h1 className="lp-title">India’s Largest Heavy Equipment Rental</h1>
          <div className="lp-pill-grid">
            {benefits.map((b) => (
              <div key={b} className="lp-pill">
                <span className="lp-pill-dot" aria-hidden="true" />
                <span>{b}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <main className="lp-main">
        {hot.length > 0 && (
          <section className="lp-card lp-demand" aria-labelledby="dem">
            <div className="lp-card-head">
              <div className="lp-live-tag">
                <span className="lp-pulse" aria-hidden="true" />
                <span>Live Demand</span>
              </div>
              <h2 id="dem">Enquiries RIGR Received This Week</h2>
            </div>
            <div className="lp-stat-grid">
              {hot.map((e) => (
                <div key={e.category} className="lp-stat-box">
                  <span className="lp-stat-val">{e.total}</span>
                  <span className="lp-stat-label">{e.category}</span>
                </div>
              ))}
            </div>
            <div className="lp-lock-box">
              <span className="lock-badge">Members Only</span>
              <p className="lp-lock-title">Direct site requirements &amp; monthly rental leads</p>
              <p className="small muted" style={{ margin: 0 }}>Log in or register to match your idle machines with active contractors in your city.</p>
            </div>
          </section>
        )}

        <section className="lp-section" aria-labelledby="miss">
          <div className="lp-section-head">
            <span className="lp-sec-kicker">Partner Privileges</span>
            <h2 id="miss">What You Are Missing Out?</h2>
            <p className="small muted" style={{ margin: 0 }}>Everything verified RIGR equipment partners get inside the app:</p>
          </div>
          <div className="lp-feature-grid">
            {features.map((f) => (
              <article key={f.num} className="lp-feature-card">
                <div className="lp-feature-top">
                  <span className="lp-feature-num">{f.num}</span>
                  <h3>{f.title}</h3>
                </div>
                <p className="small muted" style={{ margin: 0 }}>{f.desc}</p>
              </article>
            ))}
          </div>
        </section>

        <div className="lp-preview-grid">
          <section className="lp-card lp-preview-card" aria-labelledby="ord">
            <div className="lp-preview-head">
              <h2 id="ord" style={{ margin: 0 }}>New Enquiry</h2>
              <span className="lp-badge-soft">Sample</span>
            </div>
            <div className="lp-blur-peek">
              <div className="lp-order-slip">
                <div className="row between">
                  <strong>Order #SAMPLE-104</strong>
                  <span className="lp-amount-pill">₹1,85,000</span>
                </div>
                <div className="small muted" style={{ marginTop: '.3rem' }}>Excavator · Gurugram · Highway Site · 30 Days</div>
              </div>
            </div>
            <div className="lp-lock-box stack" style={{ gap: '.5rem', marginTop: '.6rem' }}>
              <span className="lock-badge">Members Only</span>
              <div className="ph w80" />
              <div className="ph w60" />
              <button className="btn small" disabled style={{ alignSelf: 'flex-start' }}>{t('Download Advice')}</button>
            </div>
          </section>

          <section className="lp-card lp-preview-card" aria-labelledby="com">
            <div className="lp-preview-head">
              <h2 id="com" style={{ margin: 0 }}>{t('Community')}</h2>
              <span className="lp-badge-soft">Sample</span>
            </div>
            <div className="lp-blur-peek">
              <div className="msg">
                <div className="meta"><b>SteadyBucket</b><span className="chip">OP</span></div>
                <p>Excavator arm is slow in the morning. What should I check?</p>
              </div>
              <div className="msg d1 solved">
                <div className="meta"><b>RIGR Expert</b><span className="chip badge-expert">RIGR Expert</span><span className="chip ok">Solved</span></div>
                <p>Check the hydraulic oil level and grade first, then the hydraulic filter change date. Let the machine idle 5–10 mins in cold weather before heavy load.</p>
              </div>
            </div>
            <div className="lp-lock-box" style={{ marginTop: '.6rem' }}>
              <span className="lock-badge">Members Only</span>
              <div className="ph w80" />
              <div className="ph w60" />
            </div>
          </section>
        </div>

        <section className="lp-steps-card">
          <div className="lp-steps-head">
            <span className="lp-sec-kicker">Quick Onboarding</span>
            <h2 style={{ margin: 0 }}>How To Join</h2>
          </div>
          <ol className="lp-steps">
            <li>
              <span className="lp-step-num">1</span>
              <span>Verify your mobile number on WhatsApp.</span>
            </li>
            <li>
              <span className="lp-step-num">2</span>
              <span>Choose your community name.</span>
            </li>
            <li>
              <span className="lp-step-num">3</span>
              <span>Upload PAN, GST, cancelled cheque and address proof.</span>
            </li>
          </ol>
        </section>
      </main>

      <div className="sticky-cta lp-sticky-cta">
        <div className="lp-cta-bar">
          <Link className="btn lp-btn-login grow" to="/login">{t('Login')}</Link>
          <Link className="btn lp-btn-register grow" to="/register">{t('Register')}</Link>
        </div>
      </div>
      <PolicyFooter />
      <InstallBanner withBar={false} />
    </div>
  );
}
