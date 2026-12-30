import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { db } from '../../lib/db.js';
import { useAuth } from '../../lib/auth.jsx';
import { formatPhoneNumber } from '../../lib/phoneDisplay.js';
import { normMobile, validGstin, validPan } from '../../lib/validate.js';
import { t, useLang } from '../../lib/i18n.js';
import { Brand } from '../../components/ui.jsx';
import { businessKyc } from '../../../shared/vendorBusinessKyc.js';
import { ownerServiceAreas } from '../../lib/ownerApplications.js';
import { ownerApplicationDetails } from '../../lib/ownerApplicationDetails.js';
import OwnerApplicationDetails from '../../components/admin/OwnerApplicationDetails.jsx';
import MachineMediaViewer from '../../components/admin/MachineMediaViewer.jsx';

const statusLabel = status => ({ approved: 'Approved', pending: 'Pending review', rejected: 'Rejected', suspended: 'Suspended', draft: 'Draft', live: 'Live' }[status] || status);

function MachinePhoto({ path, name }) {
  const [source, setSource] = useState(null);
  useEffect(() => {
    let active = true;
    if (path) db.url('machine-photos', path).then(url => { if (active) setSource({ path, url }); }).catch(() => {});
    return () => { active = false; };
  }, [path]);
  return source?.path === path && source?.url ? <img className="vendor-machine-photo" src={source.url} alt={name} loading="lazy" onError={() => setSource(null)} /> :
    <div className="vendor-machine-photo vendor-machine-photo-empty" aria-hidden="true"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M3 17h12v4H3zM6 17v-6h5l3 6M8 11V7h4l3 7M12 7l3-4 5 9-2 5h-3" /></svg></div>;
}

function useVendorRequest(vendorId, section, parameters = {}) {
  const key = JSON.stringify({ vendorId, section, ...parameters });
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const { profile, mfa } = useAuth();
  const allowed = ['admin', 'super_admin'].includes(profile?.role) && !!mfa?.aal2;
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    setResult(null);
    db.callFn('admin-vendor-profile', JSON.parse(key))
      .then(data => { if (active) setResult({ key, data }); })
      .catch(error => { if (active) setResult({ key, error: error.message }); });
    return () => { active = false; };
  }, [key, retry, allowed, profile?.id]);
  return { ...(allowed && result?.key === key ? result : {}), reload: () => setRetry(value => value + 1) };
}

function RequestError({ message, onRetry }) {
  return <div className="vendor-profile-error" role="alert"><p>{t(message)}</p><button className="btn small" type="button" onClick={onRetry}>{t('Retry')}</button></div>;
}

function Contact({ owner }) {
  const options = [...new Set([normMobile(owner.contact_mobile), normMobile(owner.mobile)].filter(Boolean))];
  const [choice, setChoice] = useState(options[0] || '');
  const [copied, setCopied] = useState('');
  const number = options.includes(choice) ? choice : options[0];
  const record = method => { void db.callFn('admin-vendor-profile', { vendorId: owner.id, section: 'contact', method }).catch(() => {}); };
  if (!number) return <p className="vendor-profile-muted">{t('Phone number not provided')}</p>;
  return <div className="vendor-profile-contact">
    {options.length > 1 && <label><span className="sr">{t('Contact number')}</span><select aria-label={t('Contact number')} value={number} onChange={event => setChoice(event.target.value)}>
      {options.map((phone, index) => <option key={phone} value={phone}>{t(index === 0 ? 'Business contact' : 'Registered mobile')}</option>)}
    </select></label>}
    <strong data-no-translate>{formatPhoneNumber(number)}</strong>
    <div className="vendor-profile-contact-actions">
      <a className="btn primary" href={'tel:+' + number} onClick={() => record('call')}>{t('Call')}</a>
      <a className="btn" href={`https://wa.me/${number}?text=${encodeURIComponent('Hello, this is RIGR. We are following up on your Community enquiry. How can we help?')}`}
        target="_blank" rel="noopener noreferrer" onClick={() => record('whatsapp')}>{t('WhatsApp')}</a>
      <button className="linkbtn" type="button" onClick={async () => {
        try { await navigator.clipboard.writeText('+' + number); setCopied('Number copied'); record('copy'); }
        catch { setCopied('Could not copy. Select the number above.'); }
      }}>{t('Copy number')}</button>
    </div>
    {copied && <span role="status">{t(copied)}</span>}
  </div>;
}

function MachineDetails({ vendorId, machineId, onBack }) {
  const request = useVendorRequest(vendorId, 'machine', { machineId });
  const [media, setMedia] = useState(null);
  const data = request.data;
  return <section className="vendor-machine-detail">
    <button className="linkbtn" type="button" onClick={onBack}>← {t('Back to machines')}</button>
    {request.error ? <RequestError message={request.error} onRetry={request.reload} /> : !data ? <p role="status">{t('Loading machine…')}</p> : <>
      <h2 data-no-translate>{data.machine.make_model}</h2>
      <dl className="vendor-profile-facts">{[
        ['Machine type', data.machine.type], ['Location', [data.machine.city, data.machine.state].filter(Boolean).join(', ')],
        ['Registration number', data.machine.reg_number], ['Serial number', data.machine.serial_number],
        ['Insurance expiry', data.machine.insurance_expiry], ['Fitness expiry', data.machine.fitness_expiry],
        ['Review note', data.machine.review_note || data.machine.reject_reason],
      ].map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd data-no-translate>{value || t('Not provided')}</dd></div>)}</dl>
      <h3>{t('Machine photos')}</h3>
      {data.photos === null ? <RequestError message="Could not load machine photos." onRetry={request.reload} /> :
        data.photos.length ? <div className="vendor-profile-files">{data.photos.map((photo, index) => <button type="button" className="btn" key={photo.id}
          onClick={() => setMedia({ items: data.photos, initialId: photo.id, gallery: true, bucket: 'machine-photos' })}>{t('Photo')} {index + 1}{photo.is_draft ? ` · ${t('Draft')}` : ''}</button>)}</div> : <p>{t('No photos uploaded.')}</p>}
      <h3>{t('Ownership documents')}</h3>
      {data.proofs === null ? <RequestError message="Could not load ownership documents." onRetry={request.reload} /> :
        data.proofs.length ? <div className="vendor-profile-files">{data.proofs.map(doc => <button type="button" className="btn" key={doc.id}
          onClick={() => setMedia({ items: [{ ...doc, label: doc.original_name || doc.kind }], initialId: doc.id, bucket: 'machine-photos' })}>{doc.original_name || doc.kind}{doc.is_draft ? ` · ${t('Draft')}` : ''}</button>)}</div> : <p>{t('No ownership documents uploaded.')}</p>}
    </>}
    {media && <MachineMediaViewer {...media} onClose={() => setMedia(null)} />}
  </section>;
}

function Machines({ vendorId }) {
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState('');
  const request = useVendorRequest(vendorId, 'machines', { filters, page });
  const previous = useRef(null);
  useEffect(() => { if (request.data) previous.current = request.data; }, [request.data]);
  const data = request.data || previous.current;
  const update = key => event => { setFilters(current => ({ ...current, [key]: event.target.value })); setPage(0); };
  if (selected) return <MachineDetails key={selected} vendorId={vendorId} machineId={selected} onBack={() => setSelected('')} />;
  return <section aria-label={t('Vendor machines')}>
    <div className="vendor-profile-section-heading"><h2>{t('Machines')}</h2>{data && <span>{data.matched} {t('of')} {data.total}</span>}</div>
    <details className="vendor-machine-filters"><summary>{t('Filters')}</summary><div>
      {[['state', 'State or union territory', data?.states || [], 'All states'], ['city', 'City', data?.cities || [], 'All cities'],
        ['type', 'Machine type', data?.types || [], 'All machine types'], ['status', 'Status', ['draft', 'pending', 'live', 'rejected'], 'All statuses'],
        ['availability', 'Availability', ['available', 'unavailable'], 'All availability']].map(([key, label, values, placeholder]) =>
        <label key={key}>{t(label)}<select aria-label={t(label)} value={filters[key] || ''} onChange={update(key)}>
          <option value="">{t(placeholder)}</option>{values.map(value => <option key={value} value={value}>{t(value === '__missing__' ? 'Not provided' : value)}</option>)}
        </select></label>)}
      <button className="linkbtn" type="button" onClick={() => { setFilters({}); setPage(0); }}>{t('Clear filters')}</button>
    </div></details>
    {request.error && <><RequestError message={request.error} onRetry={request.reload} />{data && <p role="status">{t('Showing the previous results. Retry to update this list.')}</p>}</>}
    {!request.data && !request.error && data && <p role="status">{t('Loading machines…')}</p>}
    {!data ? !request.error && <p role="status">{t('Loading machines…')}</p> :
      !data.machines.length ? <p className="vendor-profile-empty" role="status">{t(data.total ? 'No machines match these filters.' : 'No machines added yet.')}</p> : <>
        <div className="vendor-machine-grid">{data.machines.map(machine => {
          const available = machine.status === 'live' && machine.available && !machine.disabled_by_admin && !machine.disabled_by_owner;
          return <button type="button" className="vendor-machine-card" key={machine.id} onClick={() => setSelected(machine.id)}>
            <MachinePhoto path={machine.photo} name={machine.make_model} />
            <span className="vendor-machine-status">{t(statusLabel(machine.status))}{machine.disabled_by_admin || machine.disabled_by_owner ? ` · ${t('Disabled')}` : ''}</span>
            <h3 data-no-translate>{machine.make_model}</h3><p data-no-translate>{[machine.type, machine.year, machine.capacity ? `${machine.capacity} ${machine.capacity_unit || ''}` : ''].filter(Boolean).join(' · ')}</p>
            <p data-no-translate>{[machine.city, machine.state].filter(Boolean).join(', ') || t('Location not provided')}</p>
            <footer><span>{t(available ? 'Available' : 'Unavailable')}</span>{machine.monthly_rate != null && <strong>₹{Number(machine.monthly_rate).toLocaleString('en-IN')}{t('/month')}</strong>}</footer>
            <span className="vendor-machine-open">{t('View machine')} →</span>
          </button>;
        })}</div>
        <nav className="vendor-machine-pagination" aria-label={t('Machine pages')}>
          <button className="btn small" type="button" disabled={!request.data || data.page === 0} onClick={() => setPage(data.page - 1)}>{t('Previous')}</button>
          <span>{data.page + 1} / {Math.max(1, Math.ceil(data.matched / 12))}</span>
          <button className="btn small" type="button" disabled={!request.data || (data.page + 1) * 12 >= data.matched} onClick={() => setPage(data.page + 1)}>{t('Next')}</button>
        </nav>
      </>}
  </section>;
}

function ProfileContents({ vendorId, onClose }) {
  const request = useVendorRequest(vendorId, 'profile');
  const [tab, setTab] = useState('overview');
  const [media, setMedia] = useState(null);
  const owner = request.data?.owner;
  return <div className="vendor-profile-page">
    <header className="vendor-profile-topbar"><Brand onLight /><button type="button" className="linkbtn" onClick={onClose}>← {t('Back to conversation')}</button></header>
    <main className="vendor-profile-main">
      {request.error ? <RequestError message={request.error} onRetry={request.reload} /> : !owner ? <p role="status">{t('Loading vendor profile…')}</p> : <>
        <header className="vendor-profile-identity"><div className="vendor-profile-monogram" aria-hidden="true">{(owner.business_name || 'V').slice(0, 1).toUpperCase()}</div>
          <div><p className="vendor-profile-eyebrow">{t(businessKyc[owner.business_type]?.label || 'Vendor')}</p>
            <h1 data-no-translate>{owner.business_name || t('Business name not provided')}</h1>
            <p className="vendor-profile-muted" data-no-translate>{request.data.alias ? '@' + request.data.alias + ' · ' : ''}{owner.representative_name}</p>
          </div><span className={`vendor-profile-account-status is-${owner.status}`}>{t(statusLabel(owner.status))}</span>
        </header>
        <section className="vendor-profile-contact-bar" aria-label={t('Contact vendor')}><Contact key={owner.id} owner={owner} /></section>
        <nav className="vendor-profile-tabs" aria-label={t('Vendor profile sections')}>
          {[['overview', 'Overview'], ['machines', 'Machines'], ['registration', 'Documents']].map(([key, label]) =>
            <button key={key} type="button" aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)}>{t(label)}</button>)}
        </nav>
        {tab === 'overview' && <section className="vendor-profile-overview">
          <h2>{t('Business overview')}</h2><dl className="vendor-profile-facts">{[
            ['Applicant', owner.representative_name], ['Role in business', t(ownerApplicationDetails(owner).applicantRole)],
            ['City', owner.city], ['Service areas', ownerServiceAreas(owner).map(area => t(area)).join(', ')],
            ['Registered mobile', formatPhoneNumber(owner.mobile)], ['Business contact', formatPhoneNumber(owner.contact_mobile)],
            ['Email address', owner.email], ['Account created', owner.created_at ? new Date(owner.created_at).toLocaleDateString('en-IN') : ''],
          ].map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd data-no-translate>{value || t('Not provided')}</dd></div>)}</dl>
          {owner.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.email) && <a className="linkbtn" href={'mailto:' + encodeURIComponent(owner.email)}>{t('Email vendor')}</a>}
        </section>}
        {tab === 'machines' && <Machines key={vendorId} vendorId={vendorId} />}
        {tab === 'registration' && <section className="vendor-registration-section">
          <OwnerApplicationDetails owner={owner} assignedAlias={request.data.alias} panValid={validPan(owner.pan)}
            gstError={owner.gstin ? validGstin(owner.gstin, owner.pan) : ''} hasGstDocument={request.data.documents?.some(doc => doc.kind === 'gst')} />
          {owner.reject_reason && <p className="vendor-profile-error">{owner.reject_reason}</p>}
          <h2>{t('Uploaded documents')}</h2>
          {request.data.documentsError ? <RequestError message="Could not load owner documents." onRetry={request.reload} /> :
            request.data.documents?.length ? <div className="vendor-profile-files">{request.data.documents.map(doc => <button className="btn" type="button" key={doc.id}
              onClick={() => setMedia({ items: [{ ...doc, label: doc.original_name || doc.kind }], initialId: doc.id, bucket: 'owner-docs' })}>{doc.original_name || doc.kind}</button>)}</div> : <p>{t('No documents uploaded.')}</p>}
        </section>}
      </>}
    </main>
    {media && <MachineMediaViewer {...media} onClose={() => setMedia(null)} />}
  </div>;
}

export default function VendorProfile({ modal = false }) {
  useLang();
  const { vendorId } = useParams();
  const { profile, session, loading, mfa } = useAuth();
  const navigate = useNavigate();
  const dialog = useRef(null);
  const allowed = !!session && ['admin', 'super_admin'].includes(profile?.role) && !!mfa?.aal2;
  const close = () => modal ? navigate(-1) : navigate('/app/community');
  useEffect(() => {
    if (!modal || !allowed) return;
    const previous = document.activeElement, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.showModal();
    return () => { document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus?.(); };
  }, [modal, allowed]);
  if (loading) return <p role="status">{t('Checking your session…')}</p>;
  if (!allowed) return <Navigate to="/admin" replace />;
  const content = <ProfileContents key={vendorId} vendorId={vendorId} onClose={close} />;
  return modal ? createPortal(<dialog ref={dialog} className="vendor-profile-dialog" aria-label={t('Vendor profile')} onCancel={event => { event.preventDefault(); close(); }}>{content}</dialog>, document.body) : content;
}
