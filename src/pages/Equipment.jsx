import { ImagePreview } from '../components/ImageViewer.jsx';
import { formatPhoneNumber } from '../lib/phoneDisplay.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { db } from '../lib/db.js';
import { ADMIN_NOTIFICATION_TABS, notificationPath } from '../../shared/notificationPaths.js';
import { machineDocumentOptions } from '../../shared/machineDocuments.js';
import { useNotificationHighlight } from '../lib/useNotificationHighlight.js';
import { availabilityAction } from '../../shared/equipmentAvailability.js';
import { sortEquipment } from '../../shared/equipmentSort.js';
import { insuranceExpiryError, localDateValue } from '../../shared/insuranceExpiry.js';
import { EQUIPMENT_TYPES, CITIES, INDIAN_CITIES, RIGR_WHATSAPP } from '../lib/config.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { t, useLang } from '../lib/i18n.js';
import { BackBtn, Chip, RequestTimestamp, Sheet, Spinner, fmtDate, fmtMoney, statusKind, useConfirm, useToast } from '../components/ui.jsx';
import { sendRequestReceipt } from '../lib/requestNotifications.js';
import OwnershipProof, { OwnershipDocument, OwnershipIcon } from '../components/OwnershipProof.jsx';
import MachinePhotoPicker from '../components/MachinePhotoPicker.jsx';
import EquipmentFilter from '../components/EquipmentFilter.jsx';
import FeatureIcon from '../components/FeatureIcon.jsx';
import EquipmentPhotoCarousel from '../components/EquipmentPhotoCarousel.jsx';
import MachinePhotoPreview from '../components/MachinePhotoPreview.jsx';
import UploadFeedback from '../components/UploadFeedback.jsx';
import { prepareMachinePhoto } from '../lib/machinePhoto.js';
import { uploadPhotoPool } from '../../shared/photoUploadPool.js';

const STATUS_LABEL = { draft: 'Draft', pending: 'In review', live: 'Live', rejected: 'Needs changes' };
const REVIEW_SENT_MESSAGE = 'Machine sent to RIGR for review.';
const BRAND_VEHICLES = {
  JCB: ['Backhoe Loader', 'Excavator', 'Wheel Loader', 'Telehandler', 'Compactor / Roller', 'Skid Steer Loader', 'Mini Excavator', 'Other'],
  'CAT (Caterpillar)': ['Excavator', 'Wheel Loader', 'Motor Grader', 'Bulldozer', 'Backhoe Loader', 'Compactor / Roller', 'Articulated Truck', 'Other'],
  'Tata Hitachi': ['Excavator', 'Mini Excavator', 'Wheel Loader', 'Backhoe Loader', 'Dump Truck', 'Other'],
  Komatsu: ['Excavator', 'Bulldozer', 'Wheel Loader', 'Motor Grader', 'Dump Truck', 'Other'],
  Volvo: ['Excavator', 'Wheel Loader', 'Articulated Hauler', 'Motor Grader', 'Compactor / Roller', 'Paver', 'Other'],
  Hyundai: ['Excavator', 'Wheel Loader', 'Mini Excavator', 'Other'],
  Kobelco: ['Excavator', 'Crawler Crane', 'Mini Excavator', 'Other'],
  SANY: ['Excavator', 'Mobile Crane', 'Crawler Crane', 'Concrete Pump', 'Motor Grader', 'Compactor / Roller', 'Piling Rig', 'Other'],
  XCMG: ['Excavator', 'Mobile Crane', 'Wheel Loader', 'Motor Grader', 'Compactor / Roller', 'Other'],
  Zoomlion: ['Mobile Crane', 'Tower Crane', 'Excavator', 'Concrete Pump', 'Other'],
  LiuGong: ['Wheel Loader', 'Excavator', 'Motor Grader', 'Compactor / Roller', 'Other'],
  'L&T': ['Excavator', 'Wheel Loader', 'Compactor / Roller', 'Paver', 'Other'],
  'ACE (Action Construction)': ['Pick & Carry Crane', 'Mobile Crane', 'Tower Crane', 'Backhoe Loader', 'Forklift', 'Compactor / Roller', 'Motor Grader', 'Other'],
  Escorts: ['Pick & Carry Crane', 'Backhoe Loader', 'Compactor / Roller', 'Other'],
  Mahindra: ['Backhoe Loader', 'Motor Grader', 'Tipper / Dumper', 'Other'],
  BEML: ['Bulldozer', 'Excavator', 'Motor Grader', 'Wheel Loader', 'Dump Truck', 'Other'],
  Case: ['Backhoe Loader', 'Compactor / Roller', 'Motor Grader', 'Skid Steer Loader', 'Excavator', 'Other'],
  Terex: ['Mobile Crane', 'Dump Truck', 'Crusher / Screener', 'Other'],
  Liebherr: ['Excavator', 'Mobile Crane', 'Tower Crane', 'Bulldozer', 'Wheel Loader', 'Other'],
  'Develon (Doosan)': ['Excavator', 'Wheel Loader', 'Articulated Dump Truck', 'Other'],
  Bobcat: ['Skid Steer Loader', 'Mini Excavator', 'Telehandler', 'Backhoe Loader', 'Other'],
  Kubota: ['Mini Excavator', 'Track Loader', 'Other'],
  SDLG: ['Wheel Loader', 'Excavator', 'Motor Grader', 'Compactor / Roller', 'Other'],
  Wirtgen: ['Cold Milling Machine', 'Soil Stabilizer', 'Slipform Paver', 'Other'],
  Hamm: ['Compactor / Roller', 'Tandem Roller', 'Soil Compactor', 'Other'],
  'Vögele': ['Asphalt Paver', 'Other'],
  Dynapac: ['Compactor / Roller', 'Asphalt Paver', 'Other'],
  'Schwing Stetter': ['Transit Mixer', 'Concrete Pump', 'Boom Pump', 'Batching Plant', 'Other'],
  Putzmeister: ['Concrete Pump', 'Boom Pump', 'Transit Mixer', 'Other'],
  Ajax: ['Self-Loading Concrete Mixer', 'Transit Mixer', 'Concrete Pump', 'Other'],
  Kesar: ['Self-Loading Concrete Mixer', 'Other'],
  'Ashok Leyland': ['Tipper / Dumper', 'Transit Mixer', 'Water Tanker', 'Other'],
  BharatBenz: ['Tipper / Dumper', 'Transit Mixer', 'Trailer / Haulage', 'Other'],
  'Tata Motors': ['Tipper / Dumper', 'Transit Mixer', 'Water Tanker', 'Other'],
  Eicher: ['Tipper / Dumper', 'Transit Mixer', 'Other'],
  Other: EQUIPMENT_TYPES.concat(['Other']),
};
const EQUIPMENT_BRANDS = Object.keys(BRAND_VEHICLES);
const MODEL_YEARS = Array.from({ length: new Date().getFullYear() - 1989 }, (_, i) => String(new Date().getFullYear() - i));
const formatRegistration = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
const formatSerial = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9/-]/g, '').slice(0, 40);
const validRegistration = (value) => /^(?:[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{1,4}|BH\d{2}[A-Z]{2}\d{4}[A-Z]{1,2})$/.test(value);
const validSerial = (value) => /^[A-Z0-9]+(?:[-/][A-Z0-9]+)*$/.test(value) && value.length >= 4;

function useUrl(bucket, path) {
  const [u, setU] = useState('');
  useEffect(() => { let on = true; if (path) db.url(bucket, path).then((x) => on && setU(x)).catch(() => {}); return () => { on = false; }; }, [bucket, path]);
  return u;
}
function Thumb({ path, alt = '', zoom = true }) {
  const u = useUrl('machine-photos', path);
  const image = u ? <img src={u} alt={alt} loading="lazy" /> : <div className="ph-img" />;
  return u && zoom ? <ImagePreview src={u} alt={alt}>{image}</ImagePreview> : image;
}

function MachineOwnerDetails({ ownerId }) {
  const { rows, error } = useRows('profiles', {
    eq: { id: ownerId }, columns: 'business_name,contact_mobile,mobile',
  });
  const owner = rows?.[0];
  const phone = owner?.contact_mobile?.trim() || owner?.mobile?.trim();
  const displayPhone = formatPhoneNumber(phone);
  return (
    <section className="card stack equipment-preview-summary" aria-label="Owner details" style={{ gap: '.65rem' }}>
      <h2 style={{ margin: 0, fontSize: 'var(--text-body)' }}>Owner details</h2>
      {error ? <p className="small muted" role="status">Could not load owner details.</p> : rows === null ? <Spinner /> : (
        <dl className="equipment-specs">
          <div className="equipment-spec-row">
            <dt>Business name</dt>
            <dd data-no-translate>{owner?.business_name?.trim() || '—'}</dd>
          </div>
          <div className="equipment-spec-row">
            <dt>Owner phone number</dt>
            <dd data-no-translate>{displayPhone || '—'}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

export function readiness(m, photos, proofs) {
  const kinds = new Set(proofs.map((p) => p.kind));
  const proofOk = kinds.has('rc') || (kinds.has('insurance') && kinds.has('invoice'));
  return {
    photos: photos.length >= 3, rate: Number(m.monthly_rate) > 0, proof: proofOk,
    ready: photos.length >= 3 && Number(m.monthly_rate) > 0 && proofOk,
  };
}

// ------------------------------------------------------------------ list
export default function EquipmentList() {
  useLang();
  const location = useLocation();
  const { profile, isAdmin, mfa } = useAuth();
  const nav = useNavigate();
  const [sort, setSort] = useState('latest');
  const [cityFilter, setCityFilter] = useState('');
  const [machineFilter, setMachineFilter] = useState('');
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const kind = params.get('notification_kind');
    const id = params.get('notification_ref');
    if (id && (Object.hasOwn(ADMIN_NOTIFICATION_TABS, kind) || kind?.startsWith('request_'))) {
      const path = notificationPath(kind, id);
      nav(path + (path.includes('?') ? '&' : '?') + params, { replace: true });
    } else if (id) { setCityFilter(''); setMachineFilter(''); }
  }, [location.search, nav]);
  const { rows: machines, reload: reloadMachines } = useRows('equipment', {
    columns: 'id,owner_id,make_model,type,year,city,state,monthly_rate,status,available,disabled_by_admin,disabled_by_owner,added_by_admin,next_available_date,reject_reason,created_at',
    // Staff need to see every machine, including draft/pending/rejected items;
    // the Admin review queue is not the only place they manage equipment.
    eq: isAdmin ? undefined : { owner_id: profile.id },
    order: ['created_at', sort === 'oldest'], limit: 100,
  });
  const machineIds = useMemo(() => (machines || []).map((m) => m.id), [machines]);
  const locations = [...new Set([...INDIAN_CITIES, ...(machines || []).map((machine) => machine.city).filter(Boolean)])].sort();
  const machineTypes = [...new Set([...EQUIPMENT_TYPES, ...(machines || []).map(machine => machine.type).filter(Boolean)])];
  const sortedMachines = useMemo(() => sortEquipment((machines || []).filter((machine) =>
    (!cityFilter || machine.city === cityFilter) &&
    (!machineFilter || machine.type === machineFilter),
  ), sort), [machines, sort, cityFilter, machineFilter]);
  const { rows: photos } = useRows('equipment_photos', { eq: { equipment_id: machineIds }, order: ['created_at', true], limit: 800 }, [machineIds.join(',')], machineIds.length > 0);
  const { rows: tech } = useRows('technician_requests', { eq: { owner_id: profile.id }, order: ['created_at', false] }, [], true, undefined, false);
  const { rows: ops } = useRows('operator_requests', { eq: { owner_id: profile.id }, order: ['created_at', false] }, [], true, undefined, false);
  const [, setToast, toastEl] = useToast();
  const [showReviewConfirmation, setShowReviewConfirmation] = useState(false);
  useEffect(() => {
    const { machineReviewSent, ...state } = location.state || {};
    if (!machineReviewSent) return;
    setShowReviewConfirmation(true);
    const { pathname, search, hash } = location;
    nav({ pathname, search, hash }, { replace: true, state, preventScrollReset: true });
  }, [location, nav]);
  const [confirm, confirmEl] = useConfirm();
  const [sheet, setSheet] = useState(null); // {kind:'tech'|'op', machine}
  const [preview, setPreview] = useState(null);
  const [fullPhoto, setFullPhoto] = useState(null);
  const [disabledPopup, setDisabledPopup] = useState(null);
  const [dateSheet, setDateSheet] = useState(null);
  const [savingDate, setSavingDate] = useState(false);
  const [dateError, setDateError] = useState('');
  const highlightedMachine = useNotificationHighlight();
  const now = new Date();
  const localToday = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const saveNextDate = async (date) => {
    if (savingDate || !dateSheet) return;
    setSavingDate(true);
    setDateError('');
    try {
      const [saved] = await db.from('equipment').update(
        { next_available_date: date },
        { eq: { id: dateSheet.machine.id } },
      );
      if (!saved || (saved.next_available_date ?? null) !== date) throw new Error('The available date was not saved.');
      await reloadMachines();
      setDateSheet(null);
    } catch (error) {
      setDateError(error.message || 'Could not save the next available date.');
    } finally {
      setSavingDate(false);
    }
  };
  useEffect(() => { if (preview) window.scrollTo(0, 0); }, [preview]);

  const [opt, setOpt] = useState({});
  const [changingDisabled, setChangingDisabled] = useState(null);
  const toggle = async (m) => {
    if (availabilityAction(m) === 'awaiting-approval') {
      setToast('Availability can be changed after RIGR approves this machine.');
      return;
    }
    if (availabilityAction(m) === 'blocked') {
      setDisabledPopup(m);
      return;
    }
    const next = !(opt[m.id] ?? m.available);
    if (availabilityAction(m) === 'edit') {
      nav(`/app/equipment/${m.id}`);
      return;
    }
    const ok = await confirm(
      next ? 'Mark machine as Available?' : 'Mark machine as Not available?',
      next ? `${m.make_model} will be shown as available for hire.` : `${m.make_model} will be hidden from new hire enquiries.`,
      next ? 'Mark Available' : 'Mark Not Available',
    );
    if (!ok) return;
    setOpt((o) => ({ ...o, [m.id]: next })); // instant on screen, saved in the background
    try { await db.from('equipment').update({ available: next }, { eq: { id: m.id } }); } catch { setToast('Could not save. Please try again.'); }
    setOpt((o) => { const c = { ...o }; delete c[m.id]; return c; });
  };
  const toggleAdminDisable = async (m) => {
    const next = !m.disabled_by_admin;
    const ok = await confirm(
      next ? 'Disable this machine?' : 'Enable this machine?',
      next ? `${m.make_model} will be marked disabled by RIGR and hidden from hire.` : `${m.make_model} will be enabled so the vendor can list it again.`,
      next ? 'Disable' : 'Enable',
    );
    if (!ok) return;
    try {
      await db.from('equipment').update(next ? { disabled_by_admin: true, available: false } : { disabled_by_admin: false }, { eq: { id: m.id } });
      setToast(next ? 'Machine disabled.' : 'Machine enabled.');
    } catch {
      setToast('Could not update. Please try again.');
    }
  };
  const toggleOwnerDisable = async (m) => {
    if (changingDisabled || m.status !== 'live' || m.disabled_by_admin || m.owner_id !== profile.id) return;
    const enable = !!m.disabled_by_owner;
    const action = enable ? 'Enable' : 'Disable';
    const ok = await confirm(
      `${action} this machine?`,
      enable ? `${m.make_model} will be available for hire again.` : `${m.make_model} will be hidden from new hire enquiries.`,
      action,
    );
    if (!ok) return;
    setChangingDisabled(m.id);
    try {
      const [updated] = await db.from('equipment').update(
        { disabled_by_owner: !enable, available: enable },
        { eq: { id: m.id, status: 'live', disabled_by_admin: false } },
      );
      if (!updated || updated.disabled_by_owner !== !enable) throw new Error('Machine status could not be changed.');
      await reloadMachines();
      setToast(enable ? 'Machine enabled.' : 'Machine disabled.');
    } catch {
      setToast('Could not update the machine. Please try again.');
    } finally {
      setChangingDisabled(null);
    }
  };
  if (!machines) return <div className="stack"><Spinner /><Spinner /></div>;

  const open = (list, id) => list?.find((r) => r.equipment_id === id && ['requested', 'assigned', 'visited', 'matching'].includes(r.status));
  if (preview) {
    const previewPhotos = (photos || []).filter((p) => p.equipment_id === preview.id && (preview.status === 'draft' || !p.is_draft));
    const hero = previewPhotos.find((p) => p.path === fullPhoto) || previewPhotos[0];
    const previewOffline = preview.status === 'live' && (preview.disabled_by_admin || preview.disabled_by_owner || !preview.available);
    const specs = [
      ['Type', preview.type || '—'],
      ['Model Year', preview.year || '—'],
      ['City', preview.city || '—'],
      ['Monthly Rate', preview.monthly_rate ? `${fmtMoney(preview.monthly_rate)}/mo` : '—'],
      ['Status', preview.disabled_by_admin ? 'Disabled' : previewOffline ? 'Offline' : (STATUS_LABEL[preview.status] || preview.status || '—')],
      ['Availability', preview.disabled_by_admin ? 'Disabled' : (preview.available ? 'Available' : 'Not available')],
    ];
    return (
      <div className="stack" style={{ gap: '.9rem', paddingBottom: '5.5rem' }}>
        <div className="row between" style={{ alignItems: 'center' }}>
          <BackBtn onClick={() => { setPreview(null); setFullPhoto(null); }} />
          <Link to={`/app/equipment/${preview.id}`} className="btn small primary" style={{ textDecoration: 'none' }}>Edit Machine</Link>
        </div>

        {hero && (
          <div className="stack" style={{ gap: '.5rem' }}>
            <div className="equipment-preview-hero" style={{ width: '100%', aspectRatio: '16/10', borderRadius: 16, overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Thumb path={hero.path} alt={preview.make_model} />
            </div>
            {previewPhotos.length > 1 && (
              <div className="row" style={{ gap: '.5rem', overflowX: 'auto', paddingBottom: 2 }}>
                {previewPhotos.map((p) => {
                  const active = p.path === hero.path;
                  return (
                    <button
                      key={p.id || p.path}
                      type="button"
                      onClick={() => setFullPhoto(p.path)}
                      style={{ width: 76, height: 58, flexShrink: 0, borderRadius: 10, overflow: 'hidden', border: active ? '2px solid #f97316' : '1px solid #e2e8f0', padding: 0, cursor: 'pointer', background: '#f8fafc' }}
                    >
                      <Thumb path={p.path} alt={preview.make_model} zoom={false} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="card stack equipment-preview-summary" style={{ gap: '.65rem' }}>
          <div className="row between" style={{ alignItems: 'flex-start', gap: '.5rem' }}>
            <div>
              <h1 className="equipment-preview-title" style={{ margin: 0 }}>{preview.make_model || preview.type || 'Machine'}</h1>
              <p className="equipment-preview-meta small muted" style={{ margin: '.2rem 0 0' }}>{[preview.type, preview.city].filter(Boolean).join(' · ') || 'Equipment'}</p>
            </div>
            {preview.monthly_rate && (
              <span className="equipment-preview-rate" style={{ background: '#fff7ed', color: '#ea580c', border: '1px solid #fed7aa', borderRadius: 999, padding: '.3rem .75rem', fontWeight: 'var(--font-bold)', fontSize: 'var(--text-label)', whiteSpace: 'nowrap' }}>
                {fmtMoney(preview.monthly_rate)}/mo
              </span>
            )}
          </div>
          <div className="row wrap-r equipment-preview-status" style={{ gap: '.4rem' }}>
            <Chip kind={preview.disabled_by_admin || previewOffline ? 'bad' : statusKind(preview.status)}>
              {preview.disabled_by_admin ? 'Disabled' : previewOffline ? 'Offline' : (STATUS_LABEL[preview.status] || preview.status)}
            </Chip>
            {preview.disabled_by_admin
              ? <Chip kind="red">Disabled</Chip>
              : <Chip kind={preview.available ? 'green' : 'gray'}>{preview.available ? 'Available' : 'Not available'}</Chip>}
          </div>
        </div>

        <div className="card stack equipment-preview-summary" style={{ gap: '.65rem' }}>
          <h2 style={{ margin: 0, fontSize: 'var(--text-body)' }}>Specifications</h2>
          <dl className="equipment-specs">
            {specs.map(([label, val]) => (
              <div key={label} className="equipment-spec-row">
                <dt>{label}</dt>
                <dd>{val}</dd>
              </div>
            ))}
          </dl>
        </div>
        {isAdmin && mfa?.aal2 && preview.owner_id && <MachineOwnerDetails key={preview.owner_id} ownerId={preview.owner_id} />}
      </div>
    );
  }

  return (
    <div className="stack">
      {toastEl}
      {confirmEl}
      {dateSheet && (
        <Sheet title="Next Available Date" closeDisabled={savingDate} onClose={() => setDateSheet(null)}>
          <form className="stack" style={{ gap: '.75rem' }} onSubmit={(event) => {
            event.preventDefault();
            void saveNextDate(dateSheet.value);
          }}>
            <div className={`equipment-date-field ${dateSheet.value ? '' : 'is-empty'}`}>
              <input
                type="date"
                aria-label="Next available date"
                min={localToday}
                required
                disabled={savingDate}
                value={dateSheet.value}
                onChange={(e) => setDateSheet((s) => ({ ...s, value: e.target.value }))}
                onClick={(event) => {
                  try { event.currentTarget.showPicker?.(); } catch { /* Let the browser handle its own date control. */ }
                }}
              />
              <svg className="equipment-date-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M7 3v4M17 3v4M3 10h18M8 14h2m4 0h2m-8 3h2" />
              </svg>
              {!dateSheet.value && <span className="equipment-date-placeholder" aria-hidden="true">Select a date</span>}
            </div>
            {dateError && <div className="field-error" role="alert">{dateError}</div>}
            <div className="row" style={{ gap: '.5rem' }}>
              <button type="button" className="btn block" disabled={savingDate} onClick={() => saveNextDate(null)}>Clear</button>
              <button type="submit" className="btn primary block" disabled={savingDate || !dateSheet.value}>{savingDate ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </Sheet>
      )}
      {disabledPopup && (
        <Sheet title="Machine disabled by RIGR" onClose={() => setDisabledPopup(null)}>
          <div className="stack" style={{ gap: '.75rem' }}>
            <p className="small muted" style={{ margin: 0 }}>
              <strong>{disabledPopup.make_model || 'This machine'}</strong> is currently disabled by RIGR and cannot be marked as available. Please contact RIGR support for assistance.
            </p>
            <div className="row" style={{ gap: '.5rem' }}>
              <a className="btn primary block" href={`https://wa.me/${RIGR_WHATSAPP}`} target="_blank" rel="noreferrer">Contact RIGR</a>
              <button type="button" className="btn block" onClick={() => setDisabledPopup(null)}>Close</button>
            </div>
          </div>
        </Sheet>
      )}
      {!isAdmin && <div className="equipment-company" aria-label={t('Your company')}>
        <FeatureIcon name="company" compact />
        <div><strong data-no-translate>{profile.business_name?.trim() || t('Your company')}</strong>{profile.business_name?.trim() && <span>{t('Your company')}</span>}</div>
      </div>}
      <div className="equipment-toolbar">
        <h1 style={{ margin: 0 }}>{t('Equipment')}</h1>
        <div className="equipment-toolbar-actions">
        <select className="equipment-sort" aria-label="Sort machines" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="latest">Latest</option>
          <option value="oldest">Oldest</option>
          <option value="price-high">Price ↑</option>
          <option value="price-low">Price ↓</option>
          <option value="alphabetical">Alphabetical</option>
          <option value="location">Location (A–Z)</option>
        </select>
        </div>
      </div>
      <div className="equipment-filters">
        <EquipmentFilter id="equipment-city" label="Location" title="Select location" allLabel="All locations"
          searchLabel="Search locations" emptyLabel="No matching locations." options={locations} value={cityFilter} onChange={setCityFilter} />
        <EquipmentFilter id="equipment-machine-type" label="Machine" title="Select machine" allLabel="All machines"
          searchLabel="Search machines" emptyLabel="No matching machines." options={machineTypes} value={machineFilter} onChange={setMachineFilter} />
      </div>
      {showReviewConfirmation && <div className="alert-ok equipment-review-confirmation" role="status">{t(REVIEW_SENT_MESSAGE)}</div>}
      {machines.length > 0 && !sortedMachines.length && (
        <div className="card center stack">
          <p>No machines match these filters.</p>
          <button type="button" className="btn small" onClick={() => { setCityFilter(''); setMachineFilter(''); }}>Clear filters</button>
        </div>
      )}
      {machines.length === 0 && (
        <div className="card center stack"><p><strong>No machines yet.</strong></p><p className="muted small">Add a machine. Needs 3 photos, a monthly rate and proof of ownership.</p><Link className="btn primary" to="/app/equipment/new">{t('Add machine')}</Link></div>
      )}
      {sortedMachines.map((m) => {
        const ph = (photos || []).filter((p) => p.equipment_id === m.id && (m.status === 'draft' || !p.is_draft));
        const live = m.status === 'live';
        const isAvail = !m.disabled_by_admin && !m.disabled_by_owner && (opt[m.id] ?? m.available);
        const techOpen = open(tech, m.id); const opOpen = open(ops, m.id);
        if (preview) {
    const previewPhotos = (photos || []).filter((p) => p.equipment_id === preview.id && (preview.status === 'draft' || !p.is_draft));
    const hero = previewPhotos.find((p) => p.path === fullPhoto) || previewPhotos[0];
    const specs = [
      ['Type', preview.type || '—'],
      ['Model Year', preview.year || '—'],
      ['City', preview.city || '—'],
      ['Monthly Rate', preview.monthly_rate ? `${fmtMoney(preview.monthly_rate)}/mo` : '—'],
      ['Status', STATUS_LABEL[preview.status] || preview.status || '—'],
      ['Availability', preview.disabled_by_admin ? 'Disabled' : (preview.available ? 'Available' : 'Not available')],
    ];
    return (
      <div className="stack" style={{ gap: '.9rem', paddingBottom: '5.5rem' }}>
        <div className="row between" style={{ alignItems: 'center' }}>
          <BackBtn onClick={() => { setPreview(null); setFullPhoto(null); }} />
          <Link to={`/app/equipment/${preview.id}`} className="btn small primary" style={{ textDecoration: 'none' }}>Edit Machine</Link>
        </div>

        {hero && (
          <div className="stack" style={{ gap: '.5rem' }}>
            <div className="equipment-preview-hero" style={{ width: '100%', aspectRatio: '16/10', borderRadius: 16, overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Thumb path={hero.path} alt={preview.make_model} />
            </div>
            {previewPhotos.length > 1 && (
              <div className="row" style={{ gap: '.5rem', overflowX: 'auto', paddingBottom: 2 }}>
                {previewPhotos.map((p) => {
                  const active = p.path === hero.path;
                  return (
                    <button
                      key={p.id || p.path}
                      type="button"
                      onClick={() => setFullPhoto(p.path)}
                      style={{ width: 76, height: 58, flexShrink: 0, borderRadius: 10, overflow: 'hidden', border: active ? '2px solid #f97316' : '1px solid #e2e8f0', padding: 0, cursor: 'pointer', background: '#f8fafc' }}
                    >
                      <Thumb path={p.path} alt={preview.make_model} zoom={false} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="card stack equipment-preview-summary" style={{ gap: '.65rem' }}>
          <div className="row between" style={{ alignItems: 'flex-start', gap: '.5rem' }}>
            <div>
              <h1 className="equipment-preview-title" style={{ margin: 0 }}>{preview.make_model || preview.type || 'Machine'}</h1>
              <p className="equipment-preview-meta small muted" style={{ margin: '.2rem 0 0' }}>{[preview.type, preview.city].filter(Boolean).join(' · ') || 'Equipment'}</p>
            </div>
            {preview.monthly_rate && (
              <span className="equipment-preview-rate" style={{ background: '#fff7ed', color: '#ea580c', border: '1px solid #fed7aa', borderRadius: 999, padding: '.3rem .75rem', fontWeight: 'var(--font-bold)', fontSize: 'var(--text-label)', whiteSpace: 'nowrap' }}>
                {fmtMoney(preview.monthly_rate)}/mo
              </span>
            )}
          </div>
          <div className="row wrap-r equipment-preview-status" style={{ gap: '.4rem' }}>
            <Chip kind={statusKind(preview.status)}>{STATUS_LABEL[preview.status] || preview.status}</Chip>
            {preview.disabled_by_admin
              ? <Chip kind="red">Disabled</Chip>
              : <Chip kind={preview.available ? 'green' : 'gray'}>{preview.available ? 'Available' : 'Not available'}</Chip>}
          </div>
        </div>

        <div className="card stack" style={{ gap: '.65rem' }}>
          <h2 style={{ margin: 0, fontSize: 'var(--text-body)' }}>Specifications</h2>
          <dl className="equipment-specs">
            {specs.map(([label, val]) => (
              <div key={label} className="equipment-spec-row">
                <dt>{label}</dt>
                <dd>{val}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    );
  }

  return (
          <article
            key={m.id}
            data-notification-ref={m.id}
            className={`eq-card ${isAdmin ? 'is-admin-card' : ''} ${highlightedMachine === m.id ? 'notification-highlight' : ''}`}
            role="link"
            tabIndex={0}
            style={{ cursor: 'pointer' }}
            onClick={(event) => {
              if (event.target.closest('button, a, input, select, textarea')) return;
              nav(`/app/equipment/${m.id}`);
            }}
            onKeyDown={(event) => {
              if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
                event.preventDefault();
                nav(`/app/equipment/${m.id}`);
              }
            }}
          >
            {highlightedMachine === m.id && <span className="notification-highlight-label">New update</span>}
            <div className="eq-card-photo">
              <EquipmentPhotoCarousel photos={ph} name={m.make_model || m.type || t('Machine')}
                renderPhoto={photo => <Thumb path={photo.path} alt={m.make_model} zoom={false} />}
                onOpen={() => nav(`/app/equipment/${m.id}`)}>
                <span className="eq-thumb-status">
                  <Chip kind={m.disabled_by_admin ? 'bad' : !isAvail ? 'bad' : live ? 'ok' : m.status === 'pending' ? 'warn' : ''}>
                    {m.disabled_by_admin || m.disabled_by_owner ? 'Disabled' : !isAvail ? 'Offline' : live ? 'Live' : m.status === 'pending' ? 'Pending Review' : STATUS_LABEL[m.status]}
                  </Chip>
                </span>
              </EquipmentPhotoCarousel>
            </div>
            <div className="eq-card-right">
              <div
                role="button"
                tabIndex={0}
                onClick={() => nav(`/app/equipment/${m.id}`)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); nav(`/app/equipment/${m.id}`); } }}
                className="eq-card-main"
                style={{ cursor: 'pointer' }}
              >
                <div className="eq-card-heading">
                  <strong className="eq-card-name">{m.make_model}</strong>
                  {m.monthly_rate ? <span className="eq-rate">{fmtMoney(m.monthly_rate)}/mo</span> : <span className="small muted">No rate yet</span>}
                </div>
                <div className="small muted eq-card-meta">{m.type}{m.year ? ` · ${m.year}` : ''}{m.city ? ` · ${m.city}` : ''}</div>
                {m.added_by_admin && <div className="row wrap-r eq-card-admin-chip"><Chip kind="orange">Added by RIGR</Chip></div>}
              </div>
              {!isAdmin && <div className="eq-card-rule" />}
              {m.owner_id === profile.id && !isAdmin && (
                <>
                  <div className="eq-actions">
                    <button className="btn small" disabled={!live || !!techOpen} onClick={() => setSheet({ kind: 'tech', machine: m })}>{techOpen ? 'Technician requested' : t('Request technician')}</button>
                    <button className="btn small" disabled={!live || !!opOpen} onClick={() => setSheet({ kind: 'op', machine: m })}>{opOpen ? 'Operator requested' : t('Request operator')}</button>
                  </div>
                  {!live && <p className="small muted eq-card-note">These Buttons Work Once The Machine Is Live.</p>}
                </>
              )}
              <div className="eq-card-rule" />
              <div className="eq-card-footer">
                {live && <div className="eq-availability">
                  <button type="button" className={`switch ${isAvail ? 'is-on' : ''}`} onClick={() => toggle(m)} role="switch" aria-checked={isAvail} aria-label={`${m.make_model} availability`}><i /></button>
                  <span style={{ fontWeight: 'var(--font-bold)', color: m.disabled_by_admin ? '#dc2626' : 'var(--navy)' }}>{m.disabled_by_admin ? 'Disabled by RIGR' : (isAvail ? t('Available') : 'Unavailable')}</span>
                </div>}
                <div className="row" style={{ gap: '.55rem' }}>
                  {isAdmin && <button type="button" className={`btn small ${m.disabled_by_admin ? '' : 'danger'}`} onClick={() => toggleAdminDisable(m)}>{m.disabled_by_admin ? t('Enable') : t('Disable')}</button>}
                  {!isAdmin && live && m.owner_id === profile.id && <button type="button"
                    className={`btn small ${m.disabled_by_owner ? '' : 'danger'}`}
                    disabled={!!changingDisabled || m.disabled_by_admin}
                    onClick={() => toggleOwnerDisable(m)}>
                    {changingDisabled === m.id ? t('Saving…') : m.disabled_by_owner ? t('Enable') : t('Disable')}
                  </button>}
                  <Link to={`/app/equipment/${m.id}`} className="eq-edit-button" style={{ textDecoration: 'none' }}>Edit</Link>
                </div>
              </div>
              {!isAvail && (
                <div className="row between eq-next-date">
                  <span className="small">Next available date</span>
                  <button type="button" className="btn small" onClick={() => { setDateError(''); setDateSheet({ machine: m, value: m.next_available_date || '' }); }}>
                    {m.next_available_date ? fmtDate(`${m.next_available_date}T00:00:00`) : 'Select date'}
                  </button>
                </div>
              )}
              {m.status === 'rejected' && <div className="small field-error">{m.reject_reason}</div>}
              {(tech || []).filter((r) => r.equipment_id === m.id && r.status !== 'closed').slice(0, 1).map((r) => <RequestLine key={r.id} label="Technician" r={r} />)}
              {(ops || []).filter((r) => r.equipment_id === m.id && r.status === 'provided').slice(0, 1).map((r) => (<div key={r.id}><div className="row"><span className="tick" aria-hidden="true">✔</span><Chip kind="ok">Operator provided</Chip></div><RequestTimestamp value={r.created_at} /></div>))}
              {(ops || []).filter((r) => r.equipment_id === m.id && ['requested', 'matching'].includes(r.status)).slice(0, 1).map((r) => <RequestLine key={r.id} label="Operator" r={r} />)}
            </div>
          </article>
        );
      })}
      {sheet?.kind === 'tech' && <TechSheet machine={sheet.machine} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'op' && <OpSheet machine={sheet.machine} onClose={() => setSheet(null)} />}
    </div>
  );
}

const TECH_LABEL = { requested: 'Requested. RIGR will acknowledge within 2 business hours.', assigned: 'Technician assigned', visited: 'Visited', closed: 'Closed', declined: 'Declined' };
const OP_LABEL = { requested: 'Requested', matching: 'Being matched', provided: 'Operator provided', closed: 'Closed', declined: 'Declined' };
function RequestLine({ label, r }) {
  const text = label === 'Technician' ? TECH_LABEL[r.status] : OP_LABEL[r.status];
  return <div><p className="small"><strong>{label}:</strong> {text}{r.technician_name ? ` (${r.technician_name})` : ''}</p><RequestTimestamp value={r.created_at} /></div>;
}

// ------------------------------------------------------------------ technician request
const PROBLEMS = ['Engine', 'Hydraulics', 'Electrical', 'Undercarriage / tyres', 'Boom / arm / attachment', 'Routine service', 'Other'];
function TechSheet({ machine, onClose }) {
  const { profile, isAdmin, mfa } = useAuth();
  const [f, setF] = useState({ problem_type: PROBLEMS[0], details: '', urgency: 'planned', preferred_time: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const send = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    if (profile?.status !== 'approved') {
      setErr('Your account must be approved before requesting an expert technician.');
      setBusy(false); return;
    }
    if (machine?.status !== 'live') {
      setErr('This machine is not live yet, so an expert request cannot be submitted.');
      setBusy(false); return;
    }
    try {
      const [request] = await db.from('technician_requests').insert({ owner_id: profile.id, equipment_id: machine.id, city: machine.city, ...f });
      if (!request?.id) throw new Error('Could not save the technician request.');
      sendRequestReceipt('technician', 'received', request.id);
      setDone(true);
    } catch (x) {
      const message = String(x?.message || 'Could not send the technician request.');
      setErr(/open request|duplicate key|already exists/i.test(message)
        ? 'There is already an open request for this machine.'
        : /row-level security|policy/i.test(message)
          ? 'This request is not available yet. Your account must be approved and the machine must be live.'
          : message);
    }
    setBusy(false);
  };
  return (
    <Sheet title="Request a technician" onClose={onClose}>
      {done ? (
        <div className="stack"><div className="alert-ok">Request sent. RIGR replies within 2 business hours.</div><button className="btn primary block" onClick={onClose}>Done</button></div>
      ) : (
        <form onSubmit={send} className="stack">
          <p className="small muted">{machine.make_model}. Visit and labour are free. Parts are not covered unless RIGR agrees otherwise.</p>
          <div><label htmlFor="tp">What is the problem?</label><select id="tp" value={f.problem_type} onChange={set('problem_type')}>{PROBLEMS.map((p) => <option key={p}>{p}</option>)}</select></div>
          <div><label htmlFor="td">Details (optional)</label><textarea id="td" rows={3} maxLength={500} value={f.details} onChange={set('details')} /></div>
          <div><label htmlFor="tu">How urgent?</label><select id="tu" value={f.urgency} onChange={set('urgency')}><option value="breakdown">Machine is down</option><option value="soon">Within a few days</option><option value="planned">Planned service</option></select></div>
          <div><label htmlFor="tt">Preferred time (optional)</label><input id="tt" type="text" maxLength={80} value={f.preferred_time} onChange={set('preferred_time')} placeholder="e.g. Tomorrow morning" /></div>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy}>Send request</button>
        </form>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ operator request
function OpSheet({ machine, onClose }) {
  const { profile, isAdmin } = useAuth();
  const [f, setF] = useState({ skill: machine.type, shift: 'Day', start_date: '', duration: 'Long term', language: 'Hindi', notes: '', show_success: false });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const send = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    if (profile?.status !== 'approved') {
      setErr('Your account must be approved before requesting an operator.');
      setBusy(false); return;
    }
    if (machine?.status !== 'live') {
      setErr('This machine is not live yet, so an operator request cannot be submitted.');
      setBusy(false); return;
    }
    try {
      const [request] = await db.from('operator_requests').insert({ owner_id: profile.id, equipment_id: machine.id, city: machine.city, ...f, start_date: f.start_date || null });
      if (!request?.id) throw new Error('Could not save the operator request.');
      sendRequestReceipt('operator', 'received', request.id);
      setDone(true);
    }
    catch (x) {
      const message = String(x?.message || 'Could not send the operator request.');
      setErr(/open request|duplicate key|already exists/i.test(message)
        ? 'There is already an open request for this machine.'
        : /row-level security|policy/i.test(message)
          ? 'This request is not available yet. Your account must be approved and the machine must be live.'
          : message);
    }
    setBusy(false);
  };
  return (
    <Sheet title="Request an operator" onClose={onClose}>
      {done ? (
        <div className="stack"><div className="alert-ok">Request sent. RIGR will find an operator.</div><button className="btn primary block" onClick={onClose}>Done</button></div>
      ) : (
        <form onSubmit={send} className="stack">
          <p className="small muted">{machine.make_model}. RIGR connects you with an operator at no fee. You pay the operator's monthly salary directly.</p>
          <div className="grid2">
            <div><label htmlFor="osd">Start date</label><input id="osd" type="date" value={f.start_date} onChange={set('start_date')} /></div>
            <div><label htmlFor="odu">Duration</label><select id="odu" value={f.duration} onChange={set('duration')}><option>Long term</option><option>1 to 3 months</option><option>Less than 1 month</option></select></div>
          </div>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy}>Send request</button>
        </form>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ add / edit
const OWNERSHIP_DOCUMENTS = [['rc', 'Registration certificate (RC)'], ['insurance', 'Insurance copy (business name)'], ['invoice', 'Purchase invoice']];

function MachineFormIcon({ kind }) {
  const icons = {
    rate: <><path d="M13 3h6a2 2 0 0 1 2 2v6L10 22 2 14zM10 8h5M10 10h5M11 8c4 0 4 4 0 4h-1l4 4" /></>,
    photo: <><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8" cy="8" r="1.5" /><path d="m3 17 5-5 4 4 4-6 5 7" /></>,
    save: <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2M7 3v6h9V3M7 21v-8h10v8" /></>,
    remove: <><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7" /></>,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    pause: <><path d="M8 5v14M16 5v14" strokeWidth="3" /></>,
    play: <path d="m8 4 12 8-12 8z" />,
    settings: <><path d="m9 3 1-1h4l1 3 3 1 3 1v4l-2 1-1 3 1 3-3 3-3-1-3 1-2 2-3-3 1-3-1-3-3-1V9l3-1 1-3z" /><circle cx="12" cy="12" r="3" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" /></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {icons[kind] || <><path d="M14 3H5v18h14V8zM14 3v5h5M9 12h6M9 16h4" /></>}
  </svg>;
}

export function EquipmentForm({ onCancel, renderOwnerPicker, onDraftCreated, onAdded, onSubmitting, returnTo = '/app/equipment' }) {
  useLang();
  const location = useLocation();
  const photosSection = useRef(null);
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const nav = useNavigate();
  const { profile, isAdmin, mfa } = useAuth();
  const backTo = location.state?.equipmentReturnTo || returnTo;
  const { rows: profiles } = useRows('profiles', { limit: 2000 }, [], isNew && isAdmin && !renderOwnerPicker);
  const { rows: aliases } = useRows('alias_pool', undefined, [], isNew && isAdmin && !renderOwnerPicker);
  const [ownerSearch, setOwnerSearch] = useState('');
  const [assignedOwnerId, setAssignedOwnerId] = useState('');
  const [ownerPickerOpen, setOwnerPickerOpen] = useState(false);
  const ownerPickerRef = useRef(null);
  const [m, setM] = useState(null);
  const [make, setMake] = useState(EQUIPMENT_BRANDS[0]);
  const [customMake, setCustomMake] = useState('');
  const [cityIsOther, setCityIsOther] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [selectedPhotos, setSelectedPhotos] = useState([]);
  const [selectedPhotoErrors, setSelectedPhotoErrors] = useState(new Map());
  const ownerDraft = useRef(null);
  const backgroundWorkers = useRef({});
  const activeMachineId = useRef(id);
  activeMachineId.current = id;
  const [photoProgress, setPhotoProgress] = useState(null);
  const [photoUploads, setPhotoUploads] = useState([]);
  const [photoNotice, setPhotoNotice] = useState(null);
  const [photoError, setPhotoError] = useState('');
  const [photoRefreshNeeded, setPhotoRefreshNeeded] = useState(false);
  const [photoRemovalErrors, setPhotoRemovalErrors] = useState({});
  const photoUploadInFlight = useRef(false);
  const photoRemovalInFlight = useRef(false);
  const [proofs, setProofs] = useState([]);
  const [proofFiles, setProofFiles] = useState({});
  const [proofFeedback, setProofFeedback] = useState({});
  const [proofUploadingKind, setProofUploadingKind] = useState('');
  const proofUploadInFlight = useRef(false);
  const saveInFlight = useRef(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [detailError, setDetailError] = useState(null);
  const [confirm, confirmEl] = useConfirm();
  const blank = { type: EQUIPMENT_TYPES[0], make_model: '', capacity: null, capacity_unit: 't', year: MODEL_YEARS[0], city: '', monthly_rate: '', reg_number: '', serial_number: '', insurance_expiry: '', fitness_expiry: '' };

  const reload = async () => {
    if (isNew) {
      setM(blank);
      setCityIsOther(false);
      setMake(EQUIPMENT_BRANDS[0]);
      setCustomMake('');
      setAssignedOwnerId(isAdmin ? '' : profile.id);
      return;
    }
    const [[row], machinePhotos, machineProofs] = await Promise.all([
      db.from('equipment').select({ eq: { id } }),
      db.from('equipment_photos').select({ eq: { equipment_id: id } }),
      db.from('equipment_proofs').select({ eq: { equipment_id: id } }),
    ]);
    if (activeMachineId.current !== id) return;
    if (!row) { nav(backTo, { replace: true }); return; }
    setM(row.city === 'Other' ? { ...row, city: '' } : row);
    setCityIsOther(row.city === 'Other' || (!!row.city && !CITIES.includes(row.city)));
    const rawMake = String(row.make_model || '').replace(/\s*\(\d{4}\)\s*$/, '').trim();
    const matched = EQUIPMENT_BRANDS.find((b) => b !== 'Other' && rawMake.toLowerCase().startsWith(b.toLowerCase()));
    if (matched) { setMake(matched); setCustomMake(''); }
    else if (rawMake) { setMake('Other'); setCustomMake(rawMake); }
    setPhotos(machinePhotos);
    setProofs(machineProofs);
  };
  useEffect(() => {
    setM(null); setPhotoUploads([]); setProofFiles({});
    setDetailError(null);
    setPhotoNotice(null);
    setPhotoError('');
    setPhotoRefreshNeeded(false);
    setPhotoRemovalErrors({});
    setProofFeedback({});
    reload();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!detailError) return;
    const field = document.getElementById(detailError.field);
    field?.scrollIntoView({ block: 'center' });
    field?.focus({ preventScroll: true });
  }, [detailError]);
  useEffect(() => {
    if (location.hash === '#machine-photos' && m?.id === id) {
      photosSection.current?.scrollIntoView({ block: 'start' });
    }
  }, [id, m?.id, location.hash]);
  useEffect(() => {
    if (!ownerPickerOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!ownerPickerRef.current?.contains(event.target)) setOwnerPickerOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOwnerPickerOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [ownerPickerOpen]);
  useEffect(() => { if (m) backgroundWorkers.current.photos?.(); }, [photoUploads, photoProgress, busy, isNew, m]);
  useEffect(() => { if (m) backgroundWorkers.current.proofs?.(); }, [proofFiles, proofFeedback, proofUploadingKind, busy, isNew, m]);
  if (!m) return <Spinner />;

  const set = (k) => (e) => setM({ ...m, [k]: e.target.value });
  const clearDetailError = (...fields) => {
    setDetailError(current => fields.includes(current?.field) ? null : current);
  };
  const errorId = field => detailError?.field === field ? `${field}-error` : undefined;
  const invalidField = field => errorId(field) ? { 'aria-invalid': true, 'aria-describedby': errorId(field) } : {};
  const fieldMessage = field => errorId(field) && <p id={errorId(field)} className="machine-field-error" role="alert">{t(detailError.message)}</p>;
  const machineOwners = (profiles || []).filter((owner) =>
    ['owner', 'vendor'].includes(owner.role) && owner.status === 'approved',
  ).map((owner) => ({
    ...owner,
    username: aliases?.find((alias) => alias.id === owner.alias_id)?.alias || '',
  }));
  const query = ownerSearch.trim().toLowerCase().replace(/^@/, '');
  const filteredMachineOwners = machineOwners.filter((owner) =>
    !query || owner.username.toLowerCase().includes(query) ||
      String(owner.business_name || '').toLowerCase().includes(query),
  );
  const machineOwner = machineOwners.find((owner) => owner.id === assignedOwnerId);
  const ownerField = renderOwnerPicker ? 'ao' : 'machine-owner';
  const assignOwner = ownerId => {
    setAssignedOwnerId(ownerId);
    clearDetailError(ownerField);
  };
  const selectMachineOwner = (owner) => {
    assignOwner(owner.id);
    setOwnerSearch('');
    setOwnerPickerOpen(false);
  };
  const brandName = () => (make === 'Other' ? customMake.trim() : make);
  const hasReplacements = Object.keys(proofFiles).length > 0;
  const staffApprovesProofs = isAdmin && m.added_by_admin;
  const queuedPhotos = photoUploads;
  const hasDraftFiles = photos.some(p => p.is_draft) || proofs.some(p => p.is_draft);
  const transfersPending = photoUploads.length > 0 || Object.keys(proofFiles).length > 0 || !!proofUploadingKind;
  const updateProofFeedback = (kind, feedback) => setProofFeedback(current => ({ ...current, [kind.replace(/_pending$/, '')]: feedback }));
  const requireDetails = isNew || m.status === 'draft';
  const clean = () => {
    const b = brandName();
    return {
      type: m.type,
      make_model: m.year ? `${b} (${m.year})` : b,
      year: m.year === '' ? null : Number(m.year),
      city: m.city.trim(),
      monthly_rate: m.monthly_rate === '' ? null : Number(m.monthly_rate),
      reg_number: formatRegistration(m.reg_number) || null,
      serial_number: formatSerial(m.serial_number) || null,
      insurance_expiry: m.insurance_expiry || null,
      fitness_expiry: m.fitness_expiry || null,
    };
  };
  const valid = () => {
    if (isNew && isAdmin && !(renderOwnerPicker ? assignedOwnerId : machineOwner)) return [ownerField, 'Choose a customer.'];
    if (!brandName()) return make === 'Other' ? ['mk-other', 'Enter the brand name.'] : ['mk', 'Select the brand.'];
    if (requireDetails && !String(m.type || '').trim()) return ['ty', 'Select the vehicle type.'];
    if (!m.year) return ['yr', 'Select the model year.'];
    if (!String(m.city || '').trim()) return cityIsOther ? ['ci-other', 'Enter the city name.'] : ['ci', 'Select the city.'];
    if (String(m.city).trim().toLowerCase() === 'other') return ['ci-other', 'Enter the actual city name.'];
    if ((requireDetails || m.monthly_rate !== '') && (!Number.isFinite(Number(m.monthly_rate)) || Number(m.monthly_rate) <= 0)) return ['rt', 'Enter a positive rate.'];
    if (requireDetails && !String(m.reg_number || '').trim()) return ['rg', 'Enter the registration number.'];
    if (requireDetails && !validRegistration(formatRegistration(m.reg_number))) return ['rg', 'Use HR55AB1234 format.'];
    if (requireDetails && !String(m.serial_number || '').trim()) return ['sn', 'Enter the serial or chassis number.'];
    if (requireDetails && !validSerial(formatSerial(m.serial_number))) return ['sn', 'Use letters, numbers, hyphens or slashes.'];
    if (requireDetails && !m.insurance_expiry) return ['ie', 'Enter the expiry date.'];
    const expiryError = insuranceExpiryError(m.insurance_expiry);
    return expiryError ? ['ie', expiryError] : null;
  };
  const validateDetails = () => {
    const issue = valid();
    setDetailError(issue ? { field: issue[0], message: issue[1] } : null);
    if (issue) setErr('');
    return !issue;
  };
  const normalizeIdentifier = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const duplicateIdentifierError = async () => {
    const reg = normalizeIdentifier(m.reg_number);
    const serial = normalizeIdentifier(m.serial_number);
    if (!reg && !serial) return '';
    const existing = await db.from('equipment').select({ eq: { owner_id: isNew && isAdmin ? assignedOwnerId : profile.id } });
    const duplicate = (existing || []).find((row) => row.id !== id && (
      (reg && normalizeIdentifier(row.reg_number) === reg) ||
      (serial && normalizeIdentifier(row.serial_number) === serial)
    ));
    if (!duplicate) return '';
    if (reg && normalizeIdentifier(duplicate.reg_number) === reg) return 'This registration number is already used on another machine.';
    return 'This serial / chassis number is already used on another machine.';
  };
  const save = async (e, skipConfirm = false) => {
    e?.preventDefault();
    if (saveInFlight.current) return null;
    if (transfersPending || photoUploadInFlight.current || proofUploadInFlight.current) { setErr('Wait for the uploads to finish before saving.'); return null; }
    if (!validateDetails()) return null;
    saveInFlight.current = true;
    if (isNew) setBusy('save');
    try {
      const duplicateError = await duplicateIdentifierError();
      if (duplicateError) { setErr(duplicateError); return null; }
      if (!isNew && !skipConfirm) {
        const label = `${brandName()}${m.year ? ` (${m.year})` : ''}`;
        const ok = await confirm('Save machine details?', `Update details for ${label}?`, 'Save changes');
        if (!ok) return null;
      }
      setBusy('save'); setErr(''); setMsg('');
      const reg = (m.reg_number || '').trim().toLowerCase();
      const ser = (m.serial_number || '').trim().toLowerCase();
      if (reg || ser) {
        const existing = await db.from('equipment').select({ limit: 500 }).catch(() => []);
        const dupReg = reg && (existing || []).some((x) => x.id !== id && (x.reg_number || '').trim().toLowerCase() === reg);
        if (dupReg) { setErr('This registration number is already used on another machine.'); return null; }
        const dupSer = ser && (existing || []).some((x) => x.id !== id && (x.serial_number || '').trim().toLowerCase() === ser);
        if (dupSer) { setErr('This serial / chassis number is already used on another machine.'); return null; }
      }
      let row;
      if (isNew) {
        [row] = await db.from('equipment').insert({ owner_id: isAdmin ? assignedOwnerId : profile.id, status: 'draft', available: true, added_by_admin: isAdmin, ...clean() });
        nav(`/app/equipment/${row.id}#machine-photos`, { replace: true, state: { equipmentReturnTo: backTo } });
      }
      else {
        [row] = await db.from('equipment').update(clean(), { eq: { id } });
        setM(row || m);
        if (!skipConfirm) setMsg(row?.status === 'live' ? 'Saved. Your machine remains live.' : 'Saved.');
        await reload();
        if (!skipConfirm) nav(backTo, { replace: true });
      }
      return row;
    } catch (x) {
      setProofUploadingKind('');
      setErr(x.message);
      return null;
    } finally {
      saveInFlight.current = false;
      setBusy('');
    }
  };

  const uploadMachinePhoto = async (machine, file, onPrepared) => {
    const photo = await prepareMachinePhoto(file);
    onPrepared?.();
    const filename = photo === file ? file.name.replace(/[^a-zA-Z0-9._-]/g, '_') : 'photo.jpg';
    const path = await db.upload('machine-photos', `${machine.owner_id || profile.id}/${machine.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${filename}`, photo, { upsert: false, minimumBytes: 1, contentType: photo.type || file.type });
    const [row] = await db.from('equipment_photos').insert({ equipment_id: machine.id, path, original_name: file.name, is_draft: true });
    if (!row?.id) throw new Error('Could not confirm the photo was saved. Please try again.');
    return row;
  };
  const choosePhotos = (files) => {
    if (busy || !files.length) return;
    if (photos.length + photoUploads.length + files.length > 8) { setPhotoError('You can add up to 8 photos.'); return; }
    setPhotoError(''); setPhotoNotice(null); setPhotoRefreshNeeded(false);
    setPhotoUploads(current => [...current, ...files.map(file => ({ id: crypto.randomUUID(), file, status: 'queued' }))]);
  };
  const addPhotos = async (files, retryJob = null, savedJobs = null) => {
    const list = [...files];
    if (!list.length || (busy && !savedJobs) || photoUploadInFlight.current) return false;
    const jobIds = new Set(savedJobs ? savedJobs.map(job => job.id) : [retryJob?.id]);
    const otherCount = photoUploads.filter(job => !jobIds.has(job.id)).length;
    if (photos.length + otherCount + list.length > 8) { setPhotoError('You can add up to 8 photos.'); return false; }
    const uploadScope = id;
    photoUploadInFlight.current = true;
    // Upload work has its own state; the vendor can keep entering details.
    setPhotoError(''); setPhotoNotice(null); setPhotoRefreshNeeded(false);
    setPhotoProgress({ completed: 0, total: list.length });
    const jobs = (savedJobs || (retryJob ? [retryJob] : list.map(file => ({ id: crypto.randomUUID(), file })))).map(job => ({ ...job, status: 'preparing', error: '' }));
    setPhotoUploads(current => savedJobs || retryJob ? current.map(job => jobs.find(item => item.id === job.id) || job) : [...current, ...jobs]);
    let uploadedCount = 0;
    let failed = false;
    const uploadAndSave = async (job) => {
      try {
        const row = await uploadMachinePhoto(m, job.file, () => setPhotoUploads(current => current.map(item => item.id === job.id ? { ...item, status: 'uploading' } : item)));
        if (activeMachineId.current !== uploadScope) return;
        uploadedCount++;
        setPhotos((current) => current.some(photo => photo.id === row.id) ? current : [...current, row]);
        setPhotoUploads(current => current.filter(item => item.id !== job.id));
      } catch (error) {
        failed = true;
        if (activeMachineId.current !== uploadScope) return;
        const message = error.message || 'A photo could not be uploaded. Please try again.';
        setPhotoUploads(current => current.map(item => item.id === job.id ? { ...item, status: 'failed', error: message } : item));
      } finally {
        if (activeMachineId.current === uploadScope) setPhotoProgress((progress) => ({ ...progress, completed: progress.completed + 1 }));
      }
    };
    try {
      await uploadPhotoPool(jobs, uploadAndSave);
      if (activeMachineId.current === uploadScope && uploadedCount > 0) setPhotoNotice({ tone: 'success', text: 'Photos saved to draft. Send for review when ready.' });
    } catch (error) {
      failed = true;
      setPhotoError(error.message || 'Could not upload the photos.');
    } finally {
      photoUploadInFlight.current = false;
      setPhotoProgress(null);
      // Keep unrelated form operations independent of the upload pool.
    }
    return !failed;
  };
  const removePhoto = async (p) => {
    if (busy || photoProgress || photoRemovalInFlight.current || p.locked) return;
    const index = photos.findIndex(photo => photo.id === p.id);
    photoRemovalInFlight.current = true;
    setBusy(`remove-photo-${p.id}`); setPhotoError(''); setPhotoNotice(null);
    setPhotoRemovalErrors(current => ({ ...current, [p.id]: null }));
    setPhotos(current => current.filter(photo => photo.id !== p.id));
    try {
      const removed = await db.from('equipment_photos').delete({ eq: { id: p.id, equipment_id: id } });
      if (!removed?.some(photo => photo.id === p.id)) throw new Error('The photo could not be removed. Refresh and try again.');
      // The listing is updated once its record is deleted. Storage cleanup must
      // never hold the form open, and must never run after an unconfirmed delete.
      void db.removeFiles('machine-photos', [p.path]).catch(() => {});
      setPhotoNotice({ tone: 'success', text: 'Photo removed.' });
    } catch (error) {
      setPhotos(current => {
        if (current.some(photo => photo.id === p.id)) return current;
        const restored = [...current];
        restored.splice(Math.max(0, Math.min(index, restored.length)), 0, p);
        return restored;
      });
      setPhotoRemovalErrors(current => ({ ...current, [p.id]: error.message || 'Could not remove the photo. Please try again.' }));
    }
    finally { photoRemovalInFlight.current = false; setBusy(''); }
  };
  const retryPhotoRefresh = async () => {
    if (busy) return;
    setBusy('photo');
    try { await reload(); setPhotoError(''); setPhotoRefreshNeeded(false); }
    catch { /* Keep the refresh error; do not upload saved photos again. */ }
    finally { setBusy(''); }
  };
  const addProof = async (kind, file) => {
    if (!file || busy || proofUploadInFlight.current) return;
    const uploadScope = id;
    proofUploadInFlight.current = true;
    setProofUploadingKind(kind); updateProofFeedback(kind, null);
    try {
      const path = await db.upload('machine-photos', `${m.owner_id || profile.id}/${id}/proof-${kind}-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`, file, machineDocumentOptions(file));
      const targetKind = proofs.some(p => p.kind === kind && !p.is_draft) ? `${kind}_pending` : kind;
      const [savedProof] = await db.from('equipment_proofs').insert({ equipment_id: id, kind: targetKind, path, original_name: file.name, is_draft: true });
      if (!savedProof?.id) throw new Error('Could not confirm the document was saved. Please try again.');
      if (activeMachineId.current !== uploadScope) return;
      setProofs((current) => [...current.filter((proof) => proof.kind !== targetKind || !proof.is_draft), savedProof]);
      clearProofFile(kind);
      // Keep the previous document until its replacement has been saved.
      await db.from('equipment_proofs').delete({ eq: { equipment_id: id, kind: targetKind, is_draft: true }, neq: { id: savedProof.id } }).catch(() => {});
      updateProofFeedback(kind, { tone: 'success', text: 'Document saved to draft. Send for review when ready.' });
    } catch (x) { if (activeMachineId.current === uploadScope) updateProofFeedback(kind, { tone: 'error', text: x.message || 'Could not upload the document. Please try again.', file, retry: 'upload' }); }
    finally { proofUploadInFlight.current = false; setProofUploadingKind(''); }
  };
  const removeProof = async (kind) => {
    if (busy || proofUploadInFlight.current) return;
    setBusy(kind); updateProofFeedback(kind, null);
    try {
      await db.from('equipment_proofs').delete({ eq: { equipment_id: id, kind } });
      setProofs(current => current.filter(proof => proof.kind !== kind));
      updateProofFeedback(kind, { tone: 'success', text: 'Document removed.' });
      await reload().catch(() => updateProofFeedback(kind, { tone: 'error', text: 'Document removed, but the latest status could not be refreshed.', retry: 'refresh' }));
    } catch (x) { updateProofFeedback(kind, { tone: 'error', text: x.message || 'Could not remove the document. Please try again.', retry: 'remove', kind }); }
    setBusy('');
  };
  const retryProof = async (kind) => {
    const feedback = proofFeedback[kind];
    if (!feedback || busy) return;
    if (feedback.retry === 'upload') return addProof(kind, feedback.file);
    if (feedback.retry === 'remove') return removeProof(feedback.kind);
    if (feedback.retry === 'submit') return addForOwner();
    if (feedback.retry === 'refresh') {
      setBusy(kind);
      try { await reload(); updateProofFeedback(kind, null); }
      catch { /* Keep the refresh error and retry available. */ }
      finally { setBusy(''); }
    }
  };
  const chooseProof = (kind, file) => {
    if (!file) return;
    if (busy) return;
    try { machineDocumentOptions(file); }
    catch (error) { updateProofFeedback(kind, { tone: 'error', text: error.message, file }); return; }
    setProofFiles(current => ({ ...current, [kind]: file }));
    updateProofFeedback(kind, null);
  };
  const clearProofFile = (kind) => {
    setProofFiles((current) => { const next = { ...current }; delete next[kind]; return next; });
    updateProofFeedback(kind, null);
  };
  backgroundWorkers.current.photos = () => {
    if (isNew || m.id !== id || busy || photoUploadInFlight.current) return;
    const waiting = photoUploads.filter(job => job.status === 'queued');
    if (waiting.length) void addPhotos(waiting.map(job => job.file), null, waiting);
  };
  backgroundWorkers.current.proofs = () => {
    if (isNew || m.id !== id || busy || proofUploadInFlight.current) return;
    const next = Object.entries(proofFiles).find(([kind]) => proofFeedback[kind]?.tone !== 'error');
    if (next) void addProof(...next);
  };
  const submit = async () => {
    if (transfersPending || photoUploadInFlight.current || proofUploadInFlight.current) { setErr('Finish or retry the uploads before sending for review.'); return; }
    if (!validateDetails()) return;
    const submittedProofKinds = [...new Set([...Object.keys(proofFiles), ...proofs.map(proof => proof.kind.replace(/_pending$/, ''))])];
    const submittedPhotos = queuedPhotos.length > 0 || photos.length > 0;
    const staffApproval = isAdmin && m.added_by_admin;
    const ok = await confirm(
      staffApproval ? 'Approve this machine?' : 'Send machine for review?',
      staffApproval
        ? `Approve ${m.make_model.trim()} and make it live for its assigned customer?`
        : `Publish ${m.make_model.trim()} to RIGR for approval?`,
      staffApproval ? 'Approve and go live' : 'Send for review',
    );
    if (!ok) return;
    const row = await save(null, true); if (isNew || !row) return;
    setBusy('submit');
    try {
      const nextStatus = staffApproval ? 'live' : 'pending';
      const updated = await db.rpc('submit_machine_draft', { machine_id: id, approve: !!staffApproval });
      if (updated?.status !== nextStatus) throw new Error('The machine was not submitted. Please try again.');
      submittedProofKinds.forEach(kind => updateProofFeedback(kind, staffApproval
        ? { tone: 'success', text: 'Document uploaded and approved.' }
        : { tone: 'pending', text: 'Document uploaded. Awaiting RIGR review.' }));
      if (submittedPhotos) setPhotoNotice(staffApproval ? { tone: 'success', text: 'Photos uploaded.' } : { tone: 'pending', text: 'New photos uploaded. Awaiting RIGR review.' });
      if (staffApproval) {
        await db.callFn('notify', {
          userId: m.owner_id,
          text: 'A machine was added to your account and approved by RIGR.',
          kind: 'status',
          refId: id,
        }).catch(() => {});
        setMsg('Approved. This machine is now live in the assigned customer’s Equipment section.');
      }
      if (finishingNewMachine) {
        nav(backTo, { replace: true, state: staffApproval ? undefined : { machineReviewSent: true } });
      } else {
        await reload();
        if (!staffApproval) setMsg(t(REVIEW_SENT_MESSAGE));
      }
    }
    catch (x) { setErr(x.message); }
    setBusy('');
  };

  const removeMachine = async () => {
    const canDelete = !isNew && m.status === 'draft' && (!m.added_by_admin || isAdmin);
    if (!canDelete) {
      setErr('This machine is already listed or approved and cannot be deleted.');
      return;
    }
    const ok = await confirm(
      'Delete this machine?',
      `Remove ${m.make_model.trim() || 'this machine'} from your listings? This cannot be undone.`,
      'Delete machine',
    );
    if (!ok) return;
    setBusy('delete'); setErr('');
    try {
      await db.from('equipment').delete({ eq: { id } });
      nav(backTo, { replace: true });
    } catch (x) {
      setErr(x.message);
      setBusy('');
    }
  };

  // Checklist completion reflects confirmed server drafts, not failed/local files.
  const proofKinds = new Set(proofs.map((p) => p.kind.replace(/_pending$/, '')));
  const proofReady = proofKinds.has('rc') || (proofKinds.has('insurance') && proofKinds.has('invoice'));
  const photoAndRateReadiness = readiness(m, photos, proofs);
  const r = isNew ? { photos: false, rate: false, proof: false, ready: false } : { ...photoAndRateReadiness, proof: proofReady, ready: photoAndRateReadiness.photos && photoAndRateReadiness.rate && proofReady };
  const has = (k) => proofs.some((p) => p.kind === k);
  const canSubmit = !isNew && r.ready && !transfersPending && (['draft', 'rejected'].includes(m.status) || hasDraftFiles);
  const addForOwner = async (event) => {
    event?.preventDefault();
    if (busy || !validateDetails()) return;
    const staffProofKinds = new Set([...proofKinds, ...Object.keys(proofFiles)]);
    const staffProofReady = staffProofKinds.has('rc') || (staffProofKinds.has('insurance') && staffProofKinds.has('invoice'));
    if (photos.length + selectedPhotos.length < 3 || !staffProofReady) {
      setErr('Add at least 3 photos and the required proof of ownership.');
      return;
    }
    setErr('');
    setBusy('submit');
    onSubmitting?.(true);
    let fileFailure = false;
    try {
      if (!ownerDraft.current) {
        const duplicateError = await duplicateIdentifierError();
        if (duplicateError) throw new Error(duplicateError);
        const [draft] = await db.from('equipment').insert({
          ...clean(), owner_id: assignedOwnerId, status: 'draft', available: true, added_by_admin: true,
        });
        ownerDraft.current = draft;
        onDraftCreated?.(draft);
      }
      const draft = ownerDraft.current;
      const photoResults = await uploadPhotoPool(selectedPhotos, async (file) => {
        setSelectedPhotoErrors(current => { const next = new Map(current); next.delete(file); return next; });
        try {
          const row = await uploadMachinePhoto(draft, file);
          setSelectedPhotos((current) => current.filter((photo) => photo !== file));
          setPhotos((current) => current.some(photo => photo.id === row.id) ? current : [...current, row]);
          return row;
        } catch (failure) {
          fileFailure = true;
          setSelectedPhotoErrors(current => new Map(current).set(file, failure.message || 'A photo could not be uploaded. Please try again.'));
          throw failure;
        }
      });
      const photoFailure = photoResults.find(result => result.status === 'rejected');
      if (photoFailure) throw photoFailure.reason;
      for (const [kind, file] of Object.entries(proofFiles)) {
        updateProofFeedback(kind, null);
        try {
          const path = await db.upload('machine-photos', `${draft.owner_id}/${draft.id}/proof-${kind}-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`, file, machineDocumentOptions(file));
          const [proof] = await db.from('equipment_proofs').insert({ equipment_id: draft.id, kind, path, original_name: file.name, is_draft: true });
          if (!proof?.id) throw new Error('Could not confirm the document was saved. Please try again.');
          setProofs((current) => [...current, proof]);
          clearProofFile(kind);
        } catch (failure) {
          fileFailure = true;
          updateProofFeedback(kind, { tone: 'error', text: failure.message || 'Could not upload the document. Please try again.', file, retry: 'submit' });
          throw failure;
        }
      }
      const nextStatus = isAdmin ? 'live' : 'pending';
      const updated = await db.rpc('submit_machine_draft', { machine_id: draft.id, approve: !!isAdmin });
      if (updated?.status !== nextStatus) throw new Error('The machine could not be sent for review. Check the required photos and documents.');
      void db.callFn('notify', { userId: draft.owner_id, text: isAdmin ? 'A machine was added to your account and approved by RIGR.' : 'Your machine was sent to Admin review.', kind: 'status', refId: draft.id }).catch(() => {});
      onAdded();
    } catch (failure) {
      if (!fileFailure) setErr(failure.message || 'Could not add the machine. Please try again.');
    } finally {
      setBusy('');
      onSubmitting?.(false);
    }
  };
  const finishingNewMachine = !isNew && m.status === 'draft' && location.hash === '#machine-photos';
  const reviewLabel = isAdmin && m.added_by_admin ? 'Approve and go live' : 'Send for review';
  const needsReview = !isNew && (['draft', 'rejected'].includes(m.status) || hasDraftFiles);
  const machineDisabled = !!(m.disabled_by_admin || m.disabled_by_owner);


  return (
    <div className="stack machine-form-page">
      {confirmEl}
      {!onCancel && <div className="row machine-form-heading">
        <BackBtn to={backTo} />
        <h1 style={{ margin: 0 }}>{isNew ? t('Add machine') : m.make_model || 'Machine'}</h1>
      </div>}
      {(isNew || finishingNewMachine) && !onCancel && <ol className="machine-form-progress" aria-label="Add machine progress">
        {['Details', 'Photos', 'Documents'].map((label, index) => <li key={label} aria-current={index === (finishingNewMachine ? 1 : 0) ? 'step' : undefined}><span aria-hidden="true">{index + 1}</span>{label}</li>)}
      </ol>}
      {!isNew && isAdmin && mfa?.aal2 && m.owner_id && <MachineOwnerDetails key={m.owner_id} ownerId={m.owner_id} />}
      {m.status === 'rejected' && <div className="alert-error">{m.reject_reason}</div>}
      <form id="eq-form" onSubmit={onCancel ? addForOwner : finishingNewMachine ? (event) => event.preventDefault() : save}
        onChange={event => clearDetailError(event.target.id)} className="stack machine-details-form" noValidate>
        <fieldset disabled={!!onCancel && (!!busy || !!ownerDraft.current)} className="equipment-details-fields">
        {requireDetails && <p className="hint machine-form-instruction">{onCancel ? 'Complete all fields and add photos and ownership documents.' : 'Enter details to get started.'}</p>}
        {isNew && isAdmin && (renderOwnerPicker ? <div>
          {renderOwnerPicker(assignedOwnerId, assignOwner, invalidField(ownerField))}
          {fieldMessage(ownerField)}
        </div> : <div className="stack" style={{ gap: '.4rem' }}>
          <h2 style={{ margin: 0, fontSize: 'var(--text-subheading)', fontWeight: 'var(--font-bold)', color: '#1a2b4a' }}>Assign to customer</h2>
          <label htmlFor="machine-owner" className="small muted" style={{ fontWeight: 'var(--font-bold)' }}>Customer username</label>
          <div ref={ownerPickerRef} className="machine-owner-picker">
            <button
              id="machine-owner"
              type="button"
              className="machine-owner-trigger"
              aria-haspopup="listbox"
              aria-expanded={ownerPickerOpen}
              aria-required="true"
              {...invalidField(ownerField)}
              onClick={() => setOwnerPickerOpen((open) => !open)}
            >
              <span className={machineOwner ? '' : 'machine-owner-placeholder'}>
                {machineOwner
                  ? `${machineOwner.username ? `@${machineOwner.username}` : '@username not chosen'} · ${machineOwner.business_name || 'Customer'}`
                  : 'Select customer'}
              </span>
              <svg className={ownerPickerOpen ? 'machine-owner-chevron is-open' : 'machine-owner-chevron'} viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {ownerPickerOpen && <div className="machine-owner-menu" role="listbox" aria-label="Approved customers">
              <div className="machine-owner-search-wrap">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
                <input
                  type="search"
                  aria-label="Search customers by username or business name"
                  placeholder="Search @username or business name"
                  value={ownerSearch}
                  autoFocus
                  onChange={(event) => setOwnerSearch(event.target.value)}
                />
              </div>
              <div className="machine-owner-options">
                {filteredMachineOwners.length ? filteredMachineOwners.map((owner) => <button
                  key={owner.id}
                  type="button"
                  role="option"
                  aria-selected={owner.id === assignedOwnerId}
                  className="machine-owner-option"
                  onClick={() => selectMachineOwner(owner)}
                >
                  <span className="machine-owner-avatar">{(owner.username || owner.business_name || 'C').slice(0, 1).toUpperCase()}</span>
                  <span className="machine-owner-option-copy">
                    <strong>{owner.username ? `@${owner.username}` : '@username not chosen'}</strong>
                    <span>{owner.business_name || 'Customer'}</span>
                  </span>
                  {owner.id === assignedOwnerId && <span className="machine-owner-selected" aria-label="Selected">✓</span>}
                </button>) : <p className="machine-owner-empty">No matching approved customers.</p>}
              </div>
            </div>}
          </div>
          {fieldMessage(ownerField)}
          {machineOwner && <p className="hint" style={{ margin: 0 }}>This machine will be approved and added to @{machineOwner.username || machineOwner.business_name || 'customer'}’s Equipment section.</p>}
        </div>)}
        <section className="machine-form-section" aria-labelledby="machine-details-title">
          <div className="machine-form-section-heading"><h2 id="machine-details-title"><FeatureIcon name="equipment" compact />Machine details</h2>{requireDetails && <span>All fields required</span>}</div>
          <div className="grid2">
            <EquipmentFilter id="mk" label="Brand" title="Select brand" searchLabel="Search brands"
              emptyLabel="No matching brands." options={EQUIPMENT_BRANDS} value={make} errorId={errorId('mk')}
              onChange={brand => { setMake(brand); clearDetailError('mk', 'mk-other'); }}>
              {fieldMessage('mk')}
            </EquipmentFilter>
            <EquipmentFilter id="ty" label="Vehicle type" title="Select machine" allLabel="Select machine"
              searchLabel="Search machines" emptyLabel="No matching machines." options={EQUIPMENT_TYPES}
              value={m.type || ''} errorId={errorId('ty')}
              onChange={type => { setM(current => ({ ...current, type })); clearDetailError('ty'); }}>
              {fieldMessage('ty')}
            </EquipmentFilter>
          </div>
          {make === 'Other' && (
            <div>
              <label htmlFor="mk-other" className="small muted" style={{ fontWeight: 'var(--font-bold)' }}>Brand name</label>
              <input id="mk-other" required={requireDetails} value={customMake} onChange={(e) => setCustomMake(e.target.value)} placeholder="Enter brand name" maxLength={80} {...invalidField('mk-other')} />
              {fieldMessage('mk-other')}
            </div>
          )}
          <div className="grid2">
            <EquipmentFilter id="yr" label="Model year" title="Select year" allLabel="Select year"
              searchLabel="Search years" emptyLabel="No matching years." options={MODEL_YEARS}
              value={String(m.year || '')} errorId={errorId('yr')}
              onChange={year => { setM(current => ({ ...current, year })); clearDetailError('yr'); }}>
              {fieldMessage('yr')}
            </EquipmentFilter>
            <EquipmentFilter id="ci" label="City" title="Select city" allLabel="Select city"
              searchLabel="Search cities" emptyLabel="No matching cities." options={CITIES}
              value={cityIsOther ? 'Other' : m.city || ''} errorId={errorId('ci')} onChange={city => {
                const other = city === 'Other';
                if (other && cityIsOther) return;
                setCityIsOther(other);
                setM(current => ({ ...current, city: other ? '' : city }));
                clearDetailError('ci', 'ci-other');
              }}>
              {fieldMessage('ci')}
              {cityIsOther && <div className="machine-custom-city">
                <label htmlFor="ci-other">City name</label>
                <input id="ci-other" value={m.city || ''} onChange={set('city')} required maxLength={100} autoComplete="address-level2" placeholder="Enter city name" {...invalidField('ci-other')} />
                {fieldMessage('ci-other')}
              </div>}
            </EquipmentFilter>
          </div>
        </section>

        <section className="machine-form-section" aria-labelledby="machine-rate-title">
          <div className="machine-form-section-heading"><h2 id="machine-rate-title"><FeatureIcon name="payment" compact />Rental rate</h2></div>
          <div>
            <label htmlFor="rt" className="small muted" style={{ fontWeight: 'var(--font-bold)' }}>Monthly rate (₹)</label>
            <input id="rt" required={requireDetails} type="number" inputMode="numeric" placeholder="e.g. 120000" value={m.monthly_rate ?? ''} onChange={set('monthly_rate')} {...invalidField('rt')} />
            {fieldMessage('rt')}
            <p className="machine-rate-note">{t('Diesel and transport excluded.')}</p>
          </div>
        </section>

        <section className="machine-form-section" aria-labelledby="machine-ownership-title">
          <div className="machine-form-section-heading"><h2 id="machine-ownership-title"><FeatureIcon name="identity" compact />Ownership details</h2></div>
          <div className="grid2">
            <div>
              <label htmlFor="rg" className="small muted" style={{ fontWeight: 'var(--font-bold)' }}>Registration no.</label>
              <input id="rg" required={requireDetails} value={m.reg_number || ''} onChange={(e) => setM({ ...m, reg_number: formatRegistration(e.target.value) })} placeholder="e.g. HR55AB1234" maxLength={15} autoCapitalize="characters" disabled={m.status === 'live'} {...invalidField('rg')} />
              {fieldMessage('rg')}
            </div>
            <div>
              <label htmlFor="sn" className="small muted" style={{ fontWeight: 'var(--font-bold)' }}>Serial / Chassis No.</label>
              <input id="sn" required={requireDetails} value={m.serial_number || ''} onChange={(e) => setM({ ...m, serial_number: formatSerial(e.target.value) })} placeholder="e.g. JCB2026A1234" maxLength={40} autoCapitalize="characters" disabled={m.status === 'live'} {...invalidField('sn')} />
              {fieldMessage('sn')}
            </div>
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="ie" className="small muted" style={{ fontWeight: 'var(--font-bold)' }}>Insurance expiry</label>
              <input id="ie" required={requireDetails} type="date" min={localDateValue()} value={m.insurance_expiry || ''} onChange={set('insurance_expiry')} {...invalidField('ie')} />
              {fieldMessage('ie')}
            </div>
          </div>
        </section>

        </fieldset>
        {onCancel && isNew && (
          <>
            <section className="stack" style={{ gap: '.75rem', borderTop: '1px solid #f1f5f9', paddingTop: '.85rem' }}>
              <h2 style={{ margin: 0, fontSize: 'var(--text-subheading)', fontWeight: 'var(--font-bold)', color: '#7c3aed' }}>
                Machine Photos <span className="small muted">({photos.length + selectedPhotos.length}/8, at least 3)</span>
              </h2>
              <div className="photo-grid">
                {photos.map(photo => <div key={photo.id} className="machine-photo-preview"><div className="photo"><Thumb path={photo.path} alt="Machine" /></div><UploadFeedback>Uploaded</UploadFeedback></div>)}
                {selectedPhotos.map((file, index) => (
                  <div key={`${file.name}-${file.size}-${index}`} className="machine-photo-preview">
                  <div className="photo" style={{ position: 'relative' }}>
                    <div className="small" style={{ padding: '.5rem', overflowWrap: 'anywhere' }}>{file.name}</div>
                    <button
                      type="button"
                      className="x"
                      aria-label={`Remove ${file.name}`}
                      disabled={!!busy}
                      onClick={() => setSelectedPhotos((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                    >
                      âœ•
                    </button>
                  </div>
                  {selectedPhotoErrors.get(file) && <UploadFeedback tone="error" busy={!!busy} onRetry={() => addForOwner()}>{selectedPhotoErrors.get(file)}</UploadFeedback>}
                  </div>
                ))}
              </div>
                {photos.length + selectedPhotos.length < 8 && (
                  <MachinePhotoPicker disabled={!!busy} onFiles={(files) => {
                        if (photos.length + selectedPhotos.length + files.length > 8) {
                          setPhotoError('You can add up to 8 photos.');
                          return;
                        }
                        setPhotoError('');
                        setSelectedPhotos((current) => [...current, ...files]);
                      }} />
                )}
              {photoError && <UploadFeedback tone="error">{photoError}</UploadFeedback>}
              <p className="hint" style={{ margin: 0 }}>Add at least 3 clear photos of the whole machine. No phone numbers.</p>
            </section>

            <OwnershipProof hasSelectedFiles={hasReplacements && !isNew} renderDocument={(kind) => {
                const label = OWNERSHIP_DOCUMENTS.find(([key]) => key === kind)[1];
                const file = proofFiles[kind];
                const saved = proofs.find(proof => proof.kind === kind);
                return (
                  <OwnershipDocument key={kind} kind={kind} status={file ? 'Selected · Not saved' : saved ? 'Uploaded' : 'Not uploaded'} statusTone={saved && !file ? 'success' : undefined} filename={file?.name || saved?.original_name}
                    feedback={proofFeedback[kind] && <UploadFeedback tone={proofFeedback[kind].tone} filename={proofFeedback[kind].file?.name}
                      busy={!!busy} onRetry={proofFeedback[kind].retry ? () => retryProof(kind) : undefined}>{proofFeedback[kind].text}</UploadFeedback>}>
                      <label className="ownership-upload">
                        <OwnershipIcon kind="upload" />
                        {file ? 'Replace' : 'Upload'}
                        <input
                          className="sr"
                          aria-label={`${file ? 'Replace' : 'Upload'} ${label}`}
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                          disabled={!!busy}
                          onChange={(event) => {
                            const next = event.currentTarget.files[0];
                            event.currentTarget.value = '';
                            if (next) {
                              try { machineDocumentOptions(next); setProofFiles((current) => ({ ...current, [kind]: next })); updateProofFeedback(kind, null); }
                              catch (error) { updateProofFeedback(kind, { tone: 'error', text: error.message, file: next }); }
                            }
                          }}
                        />
                      </label>
                      {file && (
                        <button
                          type="button"
                          className="ownership-remove"
                          aria-label={`Remove ${label}`}
                          disabled={!!busy}
                          onClick={() => clearProofFile(kind)}
                        >
                          <OwnershipIcon kind="remove" />
                        </button>
                      )}
                  </OwnershipDocument>
                );
              }} />
          </>
        )}
        {err && <div className="field-error" role="alert">{err}</div>}
        {msg && <div className="alert-ok" role="status">{msg}</div>}
      </form>

      {!isNew && (
        <>
          <section id="machine-photos" ref={photosSection} className="card stack" style={{ scrollMarginTop: '5rem' }}>
            <h2>Photos <span className="small muted">({photos.length + queuedPhotos.length}/8, at least 3)</span></h2>
            <div className="photo-grid">
              {photos.map((p) => (
                <div key={p.id} className="machine-photo-preview">
                <div className="photo">
                  <Thumb path={p.path} alt="Machine" />
                  {!p.locked && <button type="button" className="x" aria-label="Remove photo" disabled={!!busy || !!photoProgress} onClick={() => removePhoto(p)}>✕</button>}
                  {p.is_draft ? <span className="machine-photo-upload-state" role="status">Saved to draft</span> : p.flagged && <span className="chip warn">Under review</span>}
                </div>
                {photoRemovalErrors[p.id] && <UploadFeedback tone="error" busy={!!busy} onRetry={() => removePhoto(p)}>{photoRemovalErrors[p.id]}</UploadFeedback>}
                </div>
              ))}
              {photoUploads.map(job => <MachinePhotoPreview key={job.id} job={job} busy={!!busy} onRetry={() => addPhotos([job.file], job)} onRemove={() => setPhotoUploads(current => current.filter(item => item.id !== job.id))} />)}
            </div>
            {photos.length + photoUploads.length < 8 && <MachinePhotoPicker disabled={!!busy} onFiles={choosePhotos} />}
            {photoUploads.some(job => job.status === 'queued') && <p className="hint" role="status">Uploading in the background. Keep this page open until saved.</p>}
            {busy.startsWith('remove-photo-') && <p className="hint" role="status">Removing photo…</p>}
            {photoProgress && <p className="hint" role="status">{photoProgress.completed} of {photoProgress.total} photos processed</p>}
            {photoError && <UploadFeedback tone="error" busy={!!busy} onRetry={photoRefreshNeeded ? retryPhotoRefresh : undefined}>{photoError}</UploadFeedback>}
            {photoNotice && <UploadFeedback tone={photoNotice.tone}>{photoNotice.text}</UploadFeedback>}
            <p className="hint">{m.status === 'live' ? 'Photos approved by RIGR are permanent. New photos go for review and can be removed until approved.' : 'Clear photos of the whole machine. No phone numbers.'}</p>
          </section>

          <OwnershipProof hasSelectedFiles={hasReplacements && !isNew} renderDocument={(k) => {
              const label = OWNERSHIP_DOCUMENTS.find(([key]) => key === k)[1];
              const p = proofs.filter((x) => x.kind === k).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
              const pending = proofs.filter((x) => x.kind === `${k}_pending`).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
              const replacement = proofFiles[k];
              const draft = pending?.is_draft ? pending : p?.is_draft ? p : null;
              const awaitingReview = (!!pending && !pending.is_draft) || (!!p && !p.is_draft && m.status === 'pending' && !staffApprovesProofs);
              const fname = p?.original_name || p?.path?.split('/').pop() || '';

  return (
                <OwnershipDocument key={k} kind={k}
                  status={busy === k || proofUploadingKind === k ? 'Uploading…' : replacement ? 'Waiting to upload' : draft ? 'Saved to draft' : awaitingReview ? 'Awaiting review' : p ? 'Uploaded' : 'Not uploaded'}
                  statusTone={replacement ? undefined : draft ? 'success' : awaitingReview ? 'pending' : p ? 'success' : undefined}
                  filename={replacement?.name || (pending ? pending.original_name || pending.path?.split('/').pop() : fname)}
                  feedback={proofFeedback[k] && <UploadFeedback tone={proofFeedback[k].tone} filename={proofFeedback[k].file?.name}
                    busy={!!busy} onRetry={proofFeedback[k].retry ? () => retryProof(k) : undefined}>{proofFeedback[k].text}</UploadFeedback>}
                  badges={<>
                      {p && !p.is_draft && m.status === 'live' && <span className="chip ok">Locked</span>}
                      {pending && !pending.is_draft && !replacement && <span className="chip warn">Replacement under review</span>}
                  </>}>
                      <label className="ownership-upload">
                        <OwnershipIcon kind="upload" />
                        {busy === k || proofUploadingKind === k ? 'Uploading…' : (p || replacement) ? 'Replace' : 'Upload'}
                        <input
                          className="sr"
                          aria-label={`${p || replacement ? 'Replace' : 'Upload'} ${label}`}
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                          disabled={!!busy || proofUploadingKind === k}
                          onChange={(e) => { chooseProof(k, e.target.files[0]); e.target.value = ''; }}
                        />
                      </label>
                      {replacement ? (
                        <button
                          type="button"
                          className="ownership-remove"
                          aria-label={`Cancel replacement for ${label}`}
                          disabled={!!busy}
                          onClick={() => clearProofFile(k)}
                        >
                          <OwnershipIcon kind="close" />
                        </button>
                      ) : pending ? (
                        <button
                          type="button"
                          className="ownership-remove"
                          aria-label={`Remove pending ${label}`}
                          disabled={busy === `${k}_pending`}
                          onClick={() => removeProof(`${k}_pending`)}
                        >
                          <OwnershipIcon kind="remove" />
                        </button>
                      ) : p && (p.is_draft || !['live', 'pending'].includes(m.status)) && (
                        <button
                          type="button"
                          className="ownership-remove"
                          aria-label={`Remove ${label}`}
                          disabled={busy === k}
                          onClick={() => removeProof(k)}
                        >
                          <OwnershipIcon kind="remove" />
                        </button>
                      )}
                </OwnershipDocument>
              );
            }} />

          {m.status === 'live' && !hasDraftFiles ? <section className="machine-status-card" aria-labelledby="machine-status-title">
            <h2 id="machine-status-title">Machine status</h2>
            <Chip kind={machineDisabled || m.available === false ? 'warn' : 'ok'}>{m.disabled_by_admin ? 'Disabled by RIGR' : m.disabled_by_owner ? 'Disabled' : m.available === false ? 'Unavailable' : 'Live'}</Chip>
            <p>{m.disabled_by_admin ? 'This machine was disabled by RIGR.' : machineDisabled ? 'Your machine is hidden from new hire enquiries.' : m.available === false ? 'Your machine is currently unavailable for hire.' : 'Your machine is listed on RIGR.'}</p>
          </section> : <section className="machine-review-card" aria-labelledby="machine-review-title">
            <h2 id="machine-review-title">{m.status === 'pending' ? 'Under review' : r.ready ? 'Ready for review' : 'Complete these steps'}</h2>
            {needsReview && r.ready && <p className="machine-review-intro">Your machine details are complete.</p>}
            <ul className="checklist machine-checklist" aria-live="polite">
              {[
                ['photos', r.photos ? queuedPhotos.length ? 'Photos selected' : 'Photos added' : 'At least 3 photos', r.photos, 'photo'],
                ['rate', r.rate ? 'Rental rate added' : 'Monthly rate', r.rate, 'rate'],
                ['proof', r.proof ? hasReplacements ? 'Ownership proof selected' : 'Ownership proof added' : 'Ownership proof (RC, or insurance + invoice)', r.proof, 'document'],
              ].map(([key, label, complete, icon]) => <li key={key} className={complete ? 'done' : ''} data-requirement={key}>
                <span className="machine-checklist-label"><MachineFormIcon kind={icon} /><span>{label}</span></span>
                <span className={`machine-checklist-status${complete ? ' is-complete' : ''}`} role="img" aria-label={t(complete ? 'Completed' : 'Incomplete')}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" />{complete && <path d="m8 12 3 3 5-6" />}</svg>
                </span>
              </li>)}
            </ul>
            {m.status === 'pending' && <p className="small muted center" style={{ margin: 0 }}>RIGR is checking this machine. You will be told when it is live.</p>}
            {needsReview && <>
              <p className="machine-review-note"><MachineFormIcon kind="info" /><span>{isAdmin && m.added_by_admin ? 'Approve this machine to make it live for its owner.' : r.ready ? 'RIGR will review your machine before it goes live.' : 'Complete the steps above to send your machine for review.'}</span></p>
              <button type="button" className="btn machine-send-review" disabled={!canSubmit || !!busy} onClick={submit}>{busy === 'submit' || busy === 'save' ? 'Submitting…' : reviewLabel}<MachineFormIcon kind="arrow" /></button>
            </>}
          </section>}
        </>
      )}
      {isNew ? (
        <div className="row machine-form-actions">
          <button type="button" className="btn grow" disabled={!!busy} onClick={onCancel || (() => nav(backTo))}>{t('Cancel')}</button>
          <button type="submit" form="eq-form" className="btn primary grow" disabled={!!busy}>{busy === 'save' ? 'Saving…' : onCancel ? t('Save') : <>{t('Save & continue')}<span aria-hidden="true">→</span></>}</button>
        </div>
      ) : (
        <button type="submit" form="eq-form" className="btn machine-save-draft" disabled={!!busy || transfersPending} onClick={finishingNewMachine ? save : undefined}>
          <MachineFormIcon kind="save" />{busy === 'save' ? 'Saving…' : m.status === 'draft' ? 'Save draft' : 'Save changes'}
        </button>
      )}
      {!isNew && m.status === 'draft' && (!m.added_by_admin || isAdmin) && (
        <button type="button" className="machine-delete-action" disabled={!!busy} onClick={removeMachine}>
          <MachineFormIcon kind="remove" />{busy === 'delete' ? 'Deleting…' : 'Delete machine'}
        </button>
      )}
      {!isNew && m.status === 'live' && !isAdmin && (
        <section className="machine-manage-card" aria-labelledby="machine-manage-title">
        <h2 id="machine-manage-title"><MachineFormIcon kind="settings" />Manage machine</h2>
        <p>{m.disabled_by_admin ? 'Contact RIGR support to enable this machine.' : m.disabled_by_owner ? 'Make this machine available for new enquiries.' : 'Hide this machine from new enquiries.'}</p>
        {m.disabled_by_admin && <div className="alert-error" role="alert">This machine was disabled by RIGR. You cannot enable it. Please contact RIGR support.</div>}
        <button
          type="button"
          className={`btn machine-disable-action${m.disabled_by_owner ? ' is-enable' : ''}`}
          disabled={!!busy || !!m.disabled_by_admin}
          onClick={async () => {
            const next = !!m.disabled_by_owner;
            const ok = await confirm(
              next ? 'Enable this machine?' : 'Disable this machine?',
              next ? `${m.make_model || 'This machine'} will be available for hire again.` : `${m.make_model || 'This machine'} will be hidden from new hire enquiries.`,
              next ? 'Enable Machine' : 'Disable Machine',
            );
            if (!ok) return;
            setBusy('disable');
            try {
              const [updated] = await db.from('equipment').update({ disabled_by_owner: !next, available: next }, { eq: { id } });
              if (!updated) throw new Error('Machine was not updated. Please try again.');
              setM((current) => ({ ...current, ...(updated || {}), available: next }));
              setMsg(next ? 'Machine is available again.' : 'Machine is now unavailable.');
              nav(backTo, { replace: true });
            }
            catch (x) { setErr(x.message); }
            setBusy('');
          }}
        >
          <MachineFormIcon kind={m.disabled_by_owner ? 'play' : 'pause'} />{busy === 'disable' ? 'Updating…' : (m.disabled_by_owner ? t('Enable Machine') : t('Disable Machine'))}
        </button>
        {!m.disabled_by_admin && <p className="machine-manage-help">{m.disabled_by_owner ? 'You can disable it again later.' : 'You can enable it again later.'}</p>}
        </section>
      )}
      {!isNew && m.status === 'live' && isAdmin && (
        <section className="machine-manage-card" aria-labelledby="machine-staff-manage-title">
        <h2 id="machine-staff-manage-title"><MachineFormIcon kind="settings" />Manage machine</h2>
        <p>{m.disabled_by_admin ? 'Remove the RIGR restriction on this machine.' : 'Disable this machine for its owner.'}</p>
        <button
          type="button"
          className={`btn machine-disable-action${m.disabled_by_admin ? ' is-enable' : ''}`}
          disabled={!!busy}
          onClick={async () => {
            const next = !m.disabled_by_admin;
            const ok = await confirm(
              next ? 'Disable this machine?' : 'Enable this machine?',
              next ? `${m.make_model || 'This machine'} will be disabled by RIGR and cannot be marked as available.` : `${m.make_model || 'This machine'} will be enabled again.`,
              next ? 'Disable Machine' : 'Enable Machine',
            );
            if (!ok) return;
            setBusy('disable');
            try {
              await db.from('equipment').update(next ? { disabled_by_admin: true, available: false } : { disabled_by_admin: false }, { eq: { id } });
              await reload();
            } catch (x) { setErr(x.message); }
            setBusy('');
          }}
        >
          <MachineFormIcon kind={m.disabled_by_admin ? 'play' : 'pause'} />{busy === 'disable' ? 'Updating…' : (m.disabled_by_admin ? t('Enable Machine') : t('Disable Machine'))}
        </button>
        </section>
      )}
    </div>
  );
}
