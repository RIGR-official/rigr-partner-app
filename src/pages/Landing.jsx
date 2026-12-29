import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useAuth } from '../lib/auth.jsx';
import { getDashboardDestination } from '../lib/dashboardNavigation.js';
import { t, useLang } from '../lib/i18n.js';
import { Brand, DemoFlag, PolicyFooter, InstallBanner } from '../components/ui.jsx';
import FeatureIcon from '../components/FeatureIcon.jsx';

// Public home content remains public for visitors and signed-in members.
// Locked areas are plain placeholders (not blurred real data), and every number shown is a real figure.
export default function Landing() {
  useLang();
  const auth = useAuth();
  const dashboard = getDashboardDestination(auth);
  const [teaser, setTeaser] = useState(null);
  const [headerHidden, setHeaderHidden] = useState(false);
  useEffect(() => { document.title = 'RIGR Partner'; db.callFn('teaser', {}).then(setTeaser).catch(() => setTeaser({ enquiries: [] })); }, []);
  useEffect(() => {
    let lastY = window.scrollY || document.documentElement.scrollTop || 0;
    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      if (y <= 8) setHeaderHidden(false);
      else if (y > lastY + 3) setHeaderHidden(true);
      else if (y < lastY - 3) setHeaderHidden(false);
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, []);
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
      icon: 'equipment',
      title: 'Continuous Rentals',
      desc: "Don't let your machine be idle",
    },
    {
      icon: 'payment',
      title: 'Timely Payments',
      desc: 'Worry free timely payments',
    },
    {
      icon: 'parking',
      title: 'Free Parking',
      desc: 'Parking issues resolved forever',
    },
    {
      icon: 'operator',
      title: 'Operator Support',
      desc: 'Access our operator network',
    },
    {
      icon: 'service',
      title: 'Free Service Engineer',
      desc: 'Fast and reliable Technical support',
    },
    {
      icon: 'community',
      title: 'Community Support',
      desc: 'Interact with industry veterans like yourself',
    },
  ];

  return (
    <div className="landing-page">
      <DemoFlag />
      <header className={`topbar ${headerHidden ? 'topbar-hidden' : ''}`}><Brand /></header>

      <section className="lp-hero">
        <div className="lp-hero-inner">
          <span className="lp-eyebrow">Verified Partner Benefits</span>
          <h1 className="lp-title">India’s Largest Rental Platform</h1>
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
              <p className="small muted" style={{ margin: 0 }}>{dashboard ? t('Open your dashboard to view your account and requests.') : t('Log in or register to match your idle machines with active contractors in your city.')}</p>
            </div>
          </section>
        )}

        <section className="lp-section" aria-labelledby="miss">
          <div className="lp-section-head">
            <span className="lp-sec-kicker">Partner Privileges</span>
            <h2 id="miss">What You Are Missing?</h2>
          </div>
          <div className="lp-feature-grid">
            {features.map((f) => (
              <article key={f.icon} className="lp-feature-card">
                <FeatureIcon name={f.icon} lazy />
                <div className="lp-feature-copy">
                  <h3>{f.title}</h3>
                  <p className="small muted">{f.desc}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <div className="lp-preview-grid">
          <section className="lp-card lp-preview-card" aria-labelledby="ord">
            <div className="lp-preview-head">
              <h2 id="ord" style={{ margin: 0 }}>New Enquiry</h2>
            </div>
            <div className="lp-enquiry-preview" aria-hidden="true">
              <div className="lp-enquiry-avatar" aria-hidden="true">NE</div>
              <div className="lp-enquiry-copy">
                <strong>Need a JCB 3DX for 45 days near Noida?</strong>
                <span>New enquiry - Tap to view details</span>
              </div>
              <span className="lp-enquiry-arrow" aria-hidden="true">-&gt;</span>
            </div>
            {/*
              <div className="lp-order-slip">
                <div className="row between">
                  <strong>New Enquiries</strong>
                  <span className="lp-amount-pill">₹2,40,000</span>
                </div>
                <div className="small muted" style={{ marginTop: '.3rem' }}>JCB 3DX · Noida Expressway · 45 Days</div>
              </div>*/}
          </section>

          <section className="lp-card lp-preview-card" aria-labelledby="com">
            <div className="lp-preview-head">
              <h2 id="com" style={{ margin: 0 }}>{t('Community')}</h2>
            </div>
            <div className="lp-blur-peek">
              <div className="msg">
                <p>My JCB 3DX is losing power after two hours on site. What should I check first?</p>
              </div>
              <div className="msg d1 solved">
                <div className="meta"><b>RIGR Expert</b><span className="chip badge-expert">RIGR Expert</span><span className="chip ok">Solved</span></div>
                <p>Check the hydraulic oil level and grade first, then the hydraulic filter change date. Let the machine idle 5–10 mins in cold weather before heavy load.</p>
              </div>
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
              <span>Verify Number by WhatsApp</span>
            </li>
            <li>
              <span className="lp-step-num">2</span>
              <span>Choose Your Name</span>
            </li>
            <li>
              <span className="lp-step-num">3</span>
              <span>Upload GST, PAN &amp; Register</span>
            </li>
          </ol>
        </section>
      </main>

      <div className="sticky-cta lp-sticky-cta">
        <div className="lp-cta-bar">
          {auth.loading ? <button type="button" className="btn lp-btn-login grow" disabled aria-busy="true">{t('Checking session…')}</button>
            : dashboard ? <Link className="btn lp-btn-login grow" to={dashboard}>{t('Go to dashboard')}<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6" /></svg></Link>
            : auth.session ? <button type="button" className="btn lp-btn-login grow" onClick={() => auth.refresh()}>{t('Retry session check')}</button>
            : <><Link className="btn lp-btn-login grow" to="/login">{t('Login')}</Link>
              <Link className="btn lp-btn-register grow" to="/register">{t('Register')}</Link></>}
        </div>
      </div>
      <InstallBanner withBar={false} />
    </div>
  );
}
