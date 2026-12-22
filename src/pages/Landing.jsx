import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown, ArrowLeft, ArrowRight, Check, ChevronDown, CircleUserRound,
  FileCheck2, HardHat, IndianRupee, Menu, MessagesSquare, ParkingSquare, Wrench, X,
} from 'lucide-react';
import { db } from '../lib/db.js';
import { useLang } from '../lib/i18n.js';
import { Brand, InstallBanner, LangSwitch, MachineIcon } from '../components/ui.jsx';

const benefits = [
  [MachineIcon, 'Rental enquiries', 'List your machines and mark them available for hire in your city.'],
  [IndianRupee, 'Payment tracking', 'Check order amounts, payment dates and advice in one place.'],
  [ParkingSquare, 'Free parking', 'Request a space at a RIGR yard between jobs.'],
  [HardHat, 'Operator support', 'Find an operator for your machine and track your request.'],
  [Wrench, 'Technician visits', 'Describe a fault and request a technician for your site.'],
  [MessagesSquare, 'Owner community', 'Ask other owners about breakdowns and browse proven fixes.'],
];

const questions = [
  ['Can I register without GST?', 'Yes. Upload a business address proof along with your PAN card and bank proof.'],
  ['What can I use as address proof?', 'You can upload an electricity bill, rent agreement or MSME certificate.'],
  ['How do I list my first machine?', 'After approval, open Equipment and add your machine details, location, monthly rate, photos and ownership proof. Submit it for review.'],
  ['Who can see my business details?', 'RIGR staff review your business documents. Other owners see your chosen community name in discussions.'],
];

function SiteHeader() {
  const [open, setOpen] = useState(false);
  const toggle = useRef(null);
  const header = useRef(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      } else if (!header.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('keydown', dismiss);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('keydown', dismiss);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  return (
    <header className="site-header" ref={header}>
      <div className="site-width">
        <Brand onLight />
        <button type="button" className="site-menu" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}
          aria-controls="site-links" ref={toggle} onClick={() => setOpen(!open)}>
          {open ? <X /> : <Menu />}
        </button>
        <nav id="site-links" aria-label="Main" className={open ? 'is-open' : ''} onClick={() => setOpen(false)}>
          <a href="#benefits">Partner benefits</a>
          <a href="#join">How it works</a>
          <a href="#faq">FAQs</a>
        </nav>
        <div className="site-user">
          <LangSwitch />
          <Link className="site-login" to="/login"><CircleUserRound size={18} />Log in</Link>
        </div>
      </div>
    </header>
  );
}

function BenefitRail() {
  const rail = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  useEffect(() => {
    const el = rail.current;
    const update = () => {
      const start = el.scrollLeft <= 1;
      const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
      setEdges(prev => prev.start === start && prev.end === end ? prev : { start, end });
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener('scroll', update, { passive: true });
    return () => { observer.disconnect(); el.removeEventListener('scroll', update); };
  }, []);
  function move(direction) {
    const el = rail.current;
    const step = el.children[1].offsetLeft - el.children[0].offsetLeft;
    el.scrollBy({ left: direction * step });
  }
  return (
    <section className="site-width site-section" id="benefits" aria-labelledby="benefit-title">
      <div className="benefit-heading">
        <h2 id="benefit-title">Partner benefits</h2>
        <div className="benefit-controls">
          <button type="button" aria-label="Previous benefit" disabled={edges.start} onClick={() => move(-1)}><ArrowLeft /></button>
          <button type="button" aria-label="Next benefit" disabled={edges.end} onClick={() => move(1)}><ArrowRight /></button>
        </div>
      </div>
      <ul ref={rail} className="benefit-rail" tabIndex={0} aria-labelledby="benefit-title">
        {benefits.map(([Icon, title, text]) => (
          <li key={title}>
            <Icon size={36} strokeWidth={1.7} aria-hidden="true" />
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function GettingStarted() {
  const [gst, setGst] = useState(true);
  return (
    <section id="join" className="site-join" aria-labelledby="join-title">
      <div className="site-width site-section site-columns">
        <div>
          <h2 id="join-title">How it works</h2>
          <ol className="join-steps">
            <li><h3>Verify your number</h3><p>Enter your business details and the code sent to you on WhatsApp.</p></li>
            <li><h3>Upload your documents</h3><p>Choose a community name and submit your application for review.</p></li>
            <li><h3>List your machines</h3><p>Once approved, add equipment photos, rates and ownership proof.</p></li>
          </ol>
        </div>
        <div className="join-checklist">
          <h3><FileCheck2 aria-hidden="true" />Documents you’ll need</h3>
          <div role="group" aria-label="GST registration" className="join-choice">
            <button type="button" aria-pressed={gst} onClick={() => setGst(true)}>With GST</button>
            <button type="button" aria-pressed={!gst} onClick={() => setGst(false)}>Without GST</button>
          </div>
          <ul aria-live="polite">
            {['PAN card copy', 'Cancelled cheque or bank proof', gst ? 'GST registration certificate' : 'Business address proof'].map(item => (
              <li key={item}><Check size={18} aria-hidden="true" />{item}</li>
            ))}
          </ul>
          <Link className="site-action" to="/register">Start registration<ArrowRight /></Link>
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  useLang();
  const [demand, setDemand] = useState([]);
  useEffect(() => {
    let active = true;
    document.title = 'RIGR Partner';
    db.callFn('teaser', {}).then(({ enquiries }) => {
      if (active) setDemand((enquiries || []).filter(e => e.total > 12).slice(0, 3));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  return (
    <div className="partner-site">
      <SiteHeader />
      <main>
        <section className="site-hero">
          <img src="/images/navbar-excavator-banner.png" fetchPriority="high" alt="" />
          <div className="site-width">
            <div className="site-kicker">For heavy equipment owners</div>
            <h1><span>Put your machines</span> <em>to work.</em></h1>
            <p>Get rental enquiries, track payments and find operators for your heavy equipment across India.</p>
            <div className="site-actions">
              <Link className="site-action" to="/register">Register as a partner<ArrowRight /></Link>
              <a className="site-explore" href="#join"><ArrowDown size={18} />How it works</a>
            </div>
          </div>
        </section>
        {demand.length > 0 && (
          <section className="site-demand">
            <div className="site-width">
              <h2>Latest weekly enquiries</h2>
              {demand.map(e => <span key={e.category}><b>{e.total}</b> {e.category}</span>)}
            </div>
          </section>
        )}
        <BenefitRail />
        <GettingStarted />
        <section className="site-width site-section site-columns" id="faq" aria-labelledby="faq-title">
          <h2 id="faq-title">Common questions</h2>
          <div>{questions.map(([title, body]) => (
            <details key={title}>
              <summary>{title}<ChevronDown size={20} aria-hidden="true" /></summary>
              <p>{body}</p>
            </details>
          ))}</div>
        </section>
      </main>
      <footer className="site-footer">
        <div className="site-width">
          <Brand />
          <Link to="/privacy">Privacy policy</Link>
          <Link to="/terms">Usage terms</Link>
          <Link to="/admin">Staff Login</Link>
        </div>
      </footer>
      <InstallBanner withBar={false} />
    </div>
  );
}
