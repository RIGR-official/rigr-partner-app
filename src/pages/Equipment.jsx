import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db } from '../lib/db.js';
import { EQUIPMENT_TYPES, CITIES } from '../lib/config.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { compressImage } from '../lib/img.js';
import { t, useLang } from '../lib/i18n.js';
import { BackBtn, Chip, Sheet, Spinner, fmtMoney, statusKind, useConfirm, useToast } from '../components/ui.jsx';

const STATUS_LABEL = { draft: 'Draft', pending: 'In review', live: 'Live', paused: 'Paused', rejected: 'Needs changes' };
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

function useUrl(bucket, path) {
  const [u, setU] = useState('');
  useEffect(() => { let on = true; if (path) db.url(bucket, path).then((x) => on && setU(x)).catch(() => {}); return () => { on = false; }; }, [bucket, path]);
  return u;
}
function Thumb({ path, alt = '' }) { const u = useUrl('machine-photos', path); return u ? <img src={u} alt={alt} loading="lazy" /> : <div className="ph-img" />; }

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
  const { profile, isAdmin } = useAuth();
  const { rows: machines } = useRows('equipment', isAdmin ? { eq: { status: 'live' }, order: ['created_at', false], limit: 100 } : { eq: { owner_id: profile.id }, order: ['created_at', false], limit: 100 });
  const machineIds = useMemo(() => (machines || []).map((m) => m.id), [machines]);
  const { rows: photos } = useRows('equipment_photos', machineIds.length ? { eq: { equipment_id: machineIds }, limit: 400 } : { limit: 0 }, [machineIds.join(',')]);
  const { rows: tech } = useRows('technician_requests', { eq: { owner_id: profile.id } });
  const { rows: ops } = useRows('operator_requests', { eq: { owner_id: profile.id } });
  const [, setToast, toastEl] = useToast();
  const [confirm, confirmEl] = useConfirm();
  const [sheet, setSheet] = useState(null); // {kind:'tech'|'op', machine}
  const [preview, setPreview] = useState(null);
  const [fullPhoto, setFullPhoto] = useState(null);
  const [disabledPopup, setDisabledPopup] = useState(null);

  const [opt, setOpt] = useState({});
  const toggle = async (m) => {
    if (m.disabled_by_admin && !isAdmin) {
      setDisabledPopup(m);
      return;
    }
    const next = !(opt[m.id] ?? m.available);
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
  if (!machines) return <div className="stack"><Spinner /><Spinner /></div>;

  const open = (list, id) => list?.find((r) => r.equipment_id === id && ['requested', 'assigned', 'visited', 'matching'].includes(r.status));
  if (preview) {
    const previewPhotos = (photos || []).filter((p) => p.equipment_id === preview.id);
    const hero = previewPhotos.find((p) => p.path === fullPhoto) || previewPhotos[0];
    const specs = [
      ['Type', preview.type || '—'],
      ['Model Year', preview.year || '—'],
      ['City', preview.city || '—'],
      ['Monthly Rate', preview.monthly_rate ? `${fmtMoney(preview.monthly_rate)}/mo` : '—'],
      ['Status', STATUS_LABEL[preview.status] || preview.status || '—'],
      ['Availability', preview.disabled_by_admin ? 'Disabled by RIGR' : (preview.available ? 'Available' : 'Not available')],
    ];
    return (
      <div className="stack" style={{ gap: '.9rem', paddingBottom: '5.5rem' }}>
        <div className="row between" style={{ alignItems: 'center' }}>
          <button type="button" className="btn small" onClick={() => { setPreview(null); setFullPhoto(null); }}>← Back</button>
          <Link to={`/app/equipment/${preview.id}`} className="btn small primary" style={{ textDecoration: 'none' }}>Edit Machine</Link>
        </div>

        {hero && (
          <div className="stack" style={{ gap: '.5rem' }}>
            <div style={{ width: '100%', aspectRatio: '16/10', borderRadius: 16, overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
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
                      <Thumb path={p.path} alt={preview.make_model} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="card stack" style={{ gap: '.65rem' }}>
          <div className="row between" style={{ alignItems: 'flex-start', gap: '.5rem' }}>
            <div>
              <h1 style={{ margin: 0, fontSize: '1.25rem' }}>{preview.make_model || preview.type || 'Machine'}</h1>
              <p className="small muted" style={{ margin: '.2rem 0 0' }}>{[preview.type, preview.city].filter(Boolean).join(' · ') || 'Equipment'}</p>
            </div>
            {preview.monthly_rate && (
              <span style={{ background: '#fff7ed', color: '#ea580c', border: '1px solid #fed7aa', borderRadius: 999, padding: '.3rem .75rem', fontWeight: 700, fontSize: '.85rem', whiteSpace: 'nowrap' }}>
                {fmtMoney(preview.monthly_rate)}/mo
              </span>
            )}
          </div>
          <div className="row wrap-r" style={{ gap: '.4rem' }}>
            <Chip kind={statusKind(preview.status)}>{STATUS_LABEL[preview.status] || preview.status}</Chip>
            {preview.disabled_by_admin
              ? <Chip kind="red">Disabled by RIGR</Chip>
              : <Chip kind={preview.available ? 'green' : 'gray'}>{preview.available ? 'Available' : 'Not available'}</Chip>}
          </div>
        </div>

        <div className="card stack" style={{ gap: '.65rem' }}>
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Specifications</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '.55rem' }}>
            {specs.map(([label, val]) => (
              <div key={label} style={{ background: '#f8fafc', border: '1px solid #eef2f6', borderRadius: 12, padding: '.6rem .75rem' }}>
                <div className="small muted" style={{ fontSize: '.75rem' }}>{label}</div>
                <div style={{ fontWeight: 700, fontSize: '.92rem', color: 'var(--navy)', marginTop: 2 }}>{val}</div>
              </div>
            ))}
          </div>
        </div>
        {fullPhoto && (
          <div
            onClick={() => setFullPhoto(null)}
            style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          >
            <button
              type="button"
              aria-label="Close image"
              onClick={() => setFullPhoto(null)}
              style={{ position: 'fixed', top: 16, right: 16, width: 40, height: 40, borderRadius: '999px', border: '1px solid rgba(255,255,255,0.35)', background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: '1.2rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              ✕
            </button>
            <div onClick={(e) => e.stopPropagation()} style={{ maxWidth: '94vw', maxHeight: '88vh' }}>
              <Thumb path={fullPhoto} alt={preview.make_model} />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="stack">
      {toastEl}
      {confirmEl}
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
      <div className="row between wrap-r">
        <h1 style={{ margin: 0 }}>{t('Equipment')}</h1>
        <Link className="btn primary small" to="/app/equipment/new">+ {t('Add machine')}</Link>
      </div>
      {machines.length === 0 && (
        <div className="card center stack"><p><strong>No machines yet.</strong></p><p className="muted small">Add a machine. Needs 3 photos, a monthly rate and proof of ownership.</p><Link className="btn primary" to="/app/equipment/new">{t('Add machine')}</Link></div>
      )}
      {machines.map((m) => {
        const ph = (photos || []).filter((p) => p.equipment_id === m.id);
        const live = m.status === 'live';
        const isAvail = opt[m.id] ?? m.available;
        const techOpen = open(tech, m.id); const opOpen = open(ops, m.id);
        if (preview) {
    const previewPhotos = (photos || []).filter((p) => p.equipment_id === preview.id);
    const hero = previewPhotos.find((p) => p.path === fullPhoto) || previewPhotos[0];
    const specs = [
      ['Type', preview.type || '—'],
      ['Model Year', preview.year || '—'],
      ['City', preview.city || '—'],
      ['Monthly Rate', preview.monthly_rate ? `${fmtMoney(preview.monthly_rate)}/mo` : '—'],
      ['Status', STATUS_LABEL[preview.status] || preview.status || '—'],
      ['Availability', preview.disabled_by_admin ? 'Disabled by RIGR' : (preview.available ? 'Available' : 'Not available')],
    ];
    return (
      <div className="stack" style={{ gap: '.9rem', paddingBottom: '5.5rem' }}>
        <div className="row between" style={{ alignItems: 'center' }}>
          <button type="button" className="btn small" onClick={() => { setPreview(null); setFullPhoto(null); }}>← Back</button>
          <Link to={`/app/equipment/${preview.id}`} className="btn small primary" style={{ textDecoration: 'none' }}>Edit Machine</Link>
        </div>

        {hero && (
          <div className="stack" style={{ gap: '.5rem' }}>
            <div style={{ width: '100%', aspectRatio: '16/10', borderRadius: 16, overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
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
                      <Thumb path={p.path} alt={preview.make_model} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="card stack" style={{ gap: '.65rem' }}>
          <div className="row between" style={{ alignItems: 'flex-start', gap: '.5rem' }}>
            <div>
              <h1 style={{ margin: 0, fontSize: '1.25rem' }}>{preview.make_model || preview.type || 'Machine'}</h1>
              <p className="small muted" style={{ margin: '.2rem 0 0' }}>{[preview.type, preview.city].filter(Boolean).join(' · ') || 'Equipment'}</p>
            </div>
            {preview.monthly_rate && (
              <span style={{ background: '#fff7ed', color: '#ea580c', border: '1px solid #fed7aa', borderRadius: 999, padding: '.3rem .75rem', fontWeight: 700, fontSize: '.85rem', whiteSpace: 'nowrap' }}>
                {fmtMoney(preview.monthly_rate)}/mo
              </span>
            )}
          </div>
          <div className="row wrap-r" style={{ gap: '.4rem' }}>
            <Chip kind={statusKind(preview.status)}>{STATUS_LABEL[preview.status] || preview.status}</Chip>
            {preview.disabled_by_admin
              ? <Chip kind="red">Disabled by RIGR</Chip>
              : <Chip kind={preview.available ? 'green' : 'gray'}>{preview.available ? 'Available' : 'Not available'}</Chip>}
          </div>
        </div>

        <div className="card stack" style={{ gap: '.65rem' }}>
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Specifications</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '.55rem' }}>
            {specs.map(([label, val]) => (
              <div key={label} style={{ background: '#f8fafc', border: '1px solid #eef2f6', borderRadius: 12, padding: '.6rem .75rem' }}>
                <div className="small muted" style={{ fontSize: '.75rem' }}>{label}</div>
                <div style={{ fontWeight: 700, fontSize: '.92rem', color: 'var(--navy)', marginTop: 2 }}>{val}</div>
              </div>
            ))}
          </div>
        </div>
        {fullPhoto && (
          <div
            onClick={() => setFullPhoto(null)}
            style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          >
            <button
              type="button"
              aria-label="Close image"
              onClick={() => setFullPhoto(null)}
              style={{ position: 'fixed', top: 16, right: 16, width: 40, height: 40, borderRadius: '999px', border: '1px solid rgba(255,255,255,0.35)', background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: '1.2rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              ✕
            </button>
            <div onClick={(e) => e.stopPropagation()} style={{ maxWidth: '94vw', maxHeight: '88vh' }}>
              <Thumb path={fullPhoto} alt={preview.make_model} />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
          <article key={m.id} className="eq-card stack">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setPreview(m)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPreview(m); } }}
              className="row"
              style={{ color: 'inherit', textDecoration: 'none', alignItems: 'flex-start', gap: '.85rem', cursor: 'pointer' }}
            >
              <div className="eq-thumb" style={{ position: 'relative' }}>
                {ph[0] ? <Thumb path={ph[0].path} alt={m.make_model} /> : <div className="ph-img" />}
                <span style={{ position: 'absolute', left: 4, bottom: 4, pointerEvents: 'none' }}>
                  <Chip kind={live && !isAvail ? 'bad' : statusKind(m.status)}>{STATUS_LABEL[m.status]}</Chip>
                </span>
              </div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row between wrap-r" style={{ gap: '.35rem' }}>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--navy)' }}>{m.make_model}</strong>
                  {m.monthly_rate ? <span className="eq-rate">{fmtMoney(m.monthly_rate)}/mo</span> : <span className="small muted">No rate yet</span>}
                </div>
                <div className="small muted" style={{ marginTop: '.15rem' }}>{m.type}{m.year ? ` · ${m.year}` : ''}{m.city ? ` · ${m.city}` : ''}</div>
                {m.added_by_admin && (
                  <div className="row wrap-r" style={{ marginTop: '.4rem', gap: '.35rem' }}>
                    <Chip kind="orange">Added by RIGR</Chip>
                  </div>
                )}
              </div>
            </div>
            <div className="eq-bar">
              <label className="row" style={{ marginBottom: 0 }}>
                <span className="switch"><input type="checkbox" role="switch" checked={isAvail} onChange={() => toggle(m)} aria-label={`${m.make_model} available`} /><i /></span>
                <span className="small" style={{ fontWeight: 700, color: 'var(--navy)' }}>{m.disabled_by_admin ? 'Disabled by RIGR' : t('Available')}</span>
              </label>
              <div className="row" style={{ gap: '.5rem', alignItems: 'center' }}>
                {isAdmin && (
                  <button type="button" className={`btn small ${m.disabled_by_admin ? '' : 'danger'}`} onClick={() => toggleAdminDisable(m)}>
                    {m.disabled_by_admin ? 'Enable' : 'Disable'}
                  </button>
                )}
                <Link to={`/app/equipment/${m.id}`} className="small" style={{ fontWeight: 700, textDecoration: 'none', color: 'var(--muted)' }}>Edit →</Link>
              </div>
            </div>
            {!isAvail && (
              <div className="row between" style={{ gap: '.5rem', background: '#fff8f6', border: '1px solid #fecdd3', borderRadius: 10, padding: '.45rem .65rem' }}>
                <label htmlFor={`nad-${m.id}`} className="small" style={{ margin: 0, color: 'var(--error)', fontWeight: 700 }}>Next available date</label>
                <input
                  id={`nad-${m.id}`}
                  type="date"
                  min={new Date().toISOString().slice(0, 10)}
                  value={m.next_available_date || ''}
                  onChange={async (e) => {
                    const val = e.target.value || null;
                    try { await db.from('equipment').update({ next_available_date: val }, { eq: { id: m.id } }); } catch { setToast('Could not save date.'); }
                  }}
                  style={{ width: 'auto', minHeight: 34, height: 34, padding: '0 .5rem', fontSize: '.82rem' }}
                />
              </div>
            )}
            {m.status === 'rejected' && <div className="small field-error">{m.reject_reason}</div>}
            {m.owner_id === profile.id && !isAdmin && (
              <>
                <div className="eq-actions">
                  <button className="btn small" disabled={!live || !!techOpen} onClick={() => setSheet({ kind: 'tech', machine: m })}>{techOpen ? 'Technician requested' : t('Request technician')}</button>
                  <button className="btn small" disabled={!live || !!opOpen} onClick={() => setSheet({ kind: 'op', machine: m })}>{opOpen ? 'Operator requested' : t('Request operator')}</button>
                </div>
                {!live && <p className="small muted" style={{ margin: 0 }}>These buttons work once the machine is live.</p>}
              </>
            )}
            {(tech || []).filter((r) => r.equipment_id === m.id && r.status !== 'closed').slice(0, 1).map((r) => <RequestLine key={r.id} label="Technician" r={r} />)}
            {(ops || []).filter((r) => r.equipment_id === m.id && r.status === 'provided').slice(0, 1).map((r) => (<div key={r.id} className="row"><span className="tick" aria-hidden="true">✔</span><Chip kind="ok">Operator provided</Chip></div>))}
            {(ops || []).filter((r) => r.equipment_id === m.id && ['requested', 'matching'].includes(r.status)).slice(0, 1).map((r) => <RequestLine key={r.id} label="Operator" r={r} />)}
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
  return <p className="small"><strong>{label}:</strong> {text}{r.technician_name ? ` (${r.technician_name})` : ''}</p>;
}

// ------------------------------------------------------------------ technician request
const PROBLEMS = ['Engine', 'Hydraulics', 'Electrical', 'Undercarriage / tyres', 'Boom / arm / attachment', 'Routine service', 'Other'];
function TechSheet({ machine, onClose }) {
  const { profile, isAdmin } = useAuth();
  const [f, setF] = useState({ problem_type: PROBLEMS[0], details: '', urgency: 'planned', preferred_time: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const send = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      await db.from('technician_requests').insert({ owner_id: profile.id, equipment_id: machine.id, city: machine.city, ...f });
      setDone(true);
    } catch (x) { setErr(/open|policy|row-level/i.test(x.message) ? 'There is already an open request for this machine.' : x.message); }
    setBusy(false);
  };
  if (preview) {
    const previewPhotos = (photos || []).filter((p) => p.equipment_id === preview.id);
    const hero = previewPhotos.find((p) => p.path === fullPhoto) || previewPhotos[0];
    const specs = [
      ['Type', preview.type || '—'],
      ['Model Year', preview.year || '—'],
      ['City', preview.city || '—'],
      ['Monthly Rate', preview.monthly_rate ? `${fmtMoney(preview.monthly_rate)}/mo` : '—'],
      ['Status', STATUS_LABEL[preview.status] || preview.status || '—'],
      ['Availability', preview.disabled_by_admin ? 'Disabled by RIGR' : (preview.available ? 'Available' : 'Not available')],
    ];
    return (
      <div className="stack" style={{ gap: '.9rem', paddingBottom: '5.5rem' }}>
        <div className="row between" style={{ alignItems: 'center' }}>
          <button type="button" className="btn small" onClick={() => { setPreview(null); setFullPhoto(null); }}>← Back</button>
          <Link to={`/app/equipment/${preview.id}`} className="btn small primary" style={{ textDecoration: 'none' }}>Edit Machine</Link>
        </div>

        {hero && (
          <div className="stack" style={{ gap: '.5rem' }}>
            <div style={{ width: '100%', aspectRatio: '16/10', borderRadius: 16, overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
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
                      <Thumb path={p.path} alt={preview.make_model} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="card stack" style={{ gap: '.65rem' }}>
          <div className="row between" style={{ alignItems: 'flex-start', gap: '.5rem' }}>
            <div>
              <h1 style={{ margin: 0, fontSize: '1.25rem' }}>{preview.make_model || preview.type || 'Machine'}</h1>
              <p className="small muted" style={{ margin: '.2rem 0 0' }}>{[preview.type, preview.city].filter(Boolean).join(' · ') || 'Equipment'}</p>
            </div>
            {preview.monthly_rate && (
              <span style={{ background: '#fff7ed', color: '#ea580c', border: '1px solid #fed7aa', borderRadius: 999, padding: '.3rem .75rem', fontWeight: 700, fontSize: '.85rem', whiteSpace: 'nowrap' }}>
                {fmtMoney(preview.monthly_rate)}/mo
              </span>
            )}
          </div>
          <div className="row wrap-r" style={{ gap: '.4rem' }}>
            <Chip kind={statusKind(preview.status)}>{STATUS_LABEL[preview.status] || preview.status}</Chip>
            {preview.disabled_by_admin
              ? <Chip kind="red">Disabled by RIGR</Chip>
              : <Chip kind={preview.available ? 'green' : 'gray'}>{preview.available ? 'Available' : 'Not available'}</Chip>}
          </div>
        </div>

        <div className="card stack" style={{ gap: '.65rem' }}>
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Specifications</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '.55rem' }}>
            {specs.map(([label, val]) => (
              <div key={label} style={{ background: '#f8fafc', border: '1px solid #eef2f6', borderRadius: 12, padding: '.6rem .75rem' }}>
                <div className="small muted" style={{ fontSize: '.75rem' }}>{label}</div>
                <div style={{ fontWeight: 700, fontSize: '.92rem', color: 'var(--navy)', marginTop: 2 }}>{val}</div>
              </div>
            ))}
          </div>
        </div>
        {fullPhoto && (
          <div
            onClick={() => setFullPhoto(null)}
            style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          >
            <button
              type="button"
              aria-label="Close image"
              onClick={() => setFullPhoto(null)}
              style={{ position: 'fixed', top: 16, right: 16, width: 40, height: 40, borderRadius: '999px', border: '1px solid rgba(255,255,255,0.35)', background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: '1.2rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              ✕
            </button>
            <div onClick={(e) => e.stopPropagation()} style={{ maxWidth: '94vw', maxHeight: '88vh' }}>
              <Thumb path={fullPhoto} alt={preview.make_model} />
            </div>
          </div>
        )}
      </div>
    );
  }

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
    try { await db.from('operator_requests').insert({ owner_id: profile.id, equipment_id: machine.id, city: machine.city, ...f, start_date: f.start_date || null }); setDone(true); }
    catch (x) { setErr(/open|policy|row-level/i.test(x.message) ? 'There is already an open request for this machine.' : x.message); }
    setBusy(false);
  };
  if (preview) {
    const previewPhotos = (photos || []).filter((p) => p.equipment_id === preview.id);
    const hero = previewPhotos.find((p) => p.path === fullPhoto) || previewPhotos[0];
    const specs = [
      ['Type', preview.type || '—'],
      ['Model Year', preview.year || '—'],
      ['City', preview.city || '—'],
      ['Monthly Rate', preview.monthly_rate ? `${fmtMoney(preview.monthly_rate)}/mo` : '—'],
      ['Status', STATUS_LABEL[preview.status] || preview.status || '—'],
      ['Availability', preview.disabled_by_admin ? 'Disabled by RIGR' : (preview.available ? 'Available' : 'Not available')],
    ];
    return (
      <div className="stack" style={{ gap: '.9rem', paddingBottom: '5.5rem' }}>
        <div className="row between" style={{ alignItems: 'center' }}>
          <button type="button" className="btn small" onClick={() => { setPreview(null); setFullPhoto(null); }}>← Back</button>
          <Link to={`/app/equipment/${preview.id}`} className="btn small primary" style={{ textDecoration: 'none' }}>Edit Machine</Link>
        </div>

        {hero && (
          <div className="stack" style={{ gap: '.5rem' }}>
            <div style={{ width: '100%', aspectRatio: '16/10', borderRadius: 16, overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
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
                      <Thumb path={p.path} alt={preview.make_model} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="card stack" style={{ gap: '.65rem' }}>
          <div className="row between" style={{ alignItems: 'flex-start', gap: '.5rem' }}>
            <div>
              <h1 style={{ margin: 0, fontSize: '1.25rem' }}>{preview.make_model || preview.type || 'Machine'}</h1>
              <p className="small muted" style={{ margin: '.2rem 0 0' }}>{[preview.type, preview.city].filter(Boolean).join(' · ') || 'Equipment'}</p>
            </div>
            {preview.monthly_rate && (
              <span style={{ background: '#fff7ed', color: '#ea580c', border: '1px solid #fed7aa', borderRadius: 999, padding: '.3rem .75rem', fontWeight: 700, fontSize: '.85rem', whiteSpace: 'nowrap' }}>
                {fmtMoney(preview.monthly_rate)}/mo
              </span>
            )}
          </div>
          <div className="row wrap-r" style={{ gap: '.4rem' }}>
            <Chip kind={statusKind(preview.status)}>{STATUS_LABEL[preview.status] || preview.status}</Chip>
            {preview.disabled_by_admin
              ? <Chip kind="red">Disabled by RIGR</Chip>
              : <Chip kind={preview.available ? 'green' : 'gray'}>{preview.available ? 'Available' : 'Not available'}</Chip>}
          </div>
        </div>

        <div className="card stack" style={{ gap: '.65rem' }}>
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Specifications</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '.55rem' }}>
            {specs.map(([label, val]) => (
              <div key={label} style={{ background: '#f8fafc', border: '1px solid #eef2f6', borderRadius: 12, padding: '.6rem .75rem' }}>
                <div className="small muted" style={{ fontSize: '.75rem' }}>{label}</div>
                <div style={{ fontWeight: 700, fontSize: '.92rem', color: 'var(--navy)', marginTop: 2 }}>{val}</div>
              </div>
            ))}
          </div>
        </div>
        {fullPhoto && (
          <div
            onClick={() => setFullPhoto(null)}
            style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          >
            <button
              type="button"
              aria-label="Close image"
              onClick={() => setFullPhoto(null)}
              style={{ position: 'fixed', top: 16, right: 16, width: 40, height: 40, borderRadius: '999px', border: '1px solid rgba(255,255,255,0.35)', background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: '1.2rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              ✕
            </button>
            <div onClick={(e) => e.stopPropagation()} style={{ maxWidth: '94vw', maxHeight: '88vh' }}>
              <Thumb path={fullPhoto} alt={preview.make_model} />
            </div>
          </div>
        )}
      </div>
    );
  }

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
export function EquipmentForm() {
  useLang();
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const nav = useNavigate();
  const { profile, isAdmin } = useAuth();
  const [m, setM] = useState(null);
  const [make, setMake] = useState(EQUIPMENT_BRANDS[0]);
  const [customMake, setCustomMake] = useState('');
  const [photos, setPhotos] = useState([]);
  const [proofs, setProofs] = useState([]);
  const [proofNames, setProofNames] = useState({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [step, setStep] = useState(0);
  const [confirm, confirmEl] = useConfirm();
  const blank = { type: EQUIPMENT_TYPES[0], make_model: '', capacity: null, capacity_unit: 't', year: MODEL_YEARS[0], city: 'Delhi', monthly_rate: '', reg_number: '', serial_number: '', insurance_expiry: '', fitness_expiry: '' };

  const reload = async () => {
    if (isNew) { setM(blank); setMake(EQUIPMENT_BRANDS[0]); setCustomMake(''); return; }
    const [row] = await db.from('equipment').select({ eq: { id } });
    if (!row) { nav('/app/equipment', { replace: true }); return; }
    setM(row);
    const rawMake = String(row.make_model || '').replace(/\s*\(\d{4}\)\s*$/, '').trim();
    const matched = EQUIPMENT_BRANDS.find((b) => b !== 'Other' && rawMake.toLowerCase().startsWith(b.toLowerCase()));
    if (matched) { setMake(matched); setCustomMake(''); }
    else if (rawMake) { setMake('Other'); setCustomMake(rawMake); }
    setPhotos(await db.from('equipment_photos').select({ eq: { equipment_id: id } }));
    setProofs(await db.from('equipment_proofs').select({ eq: { equipment_id: id } }));
  };
  useEffect(() => { reload(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return <Spinner />;

  const set = (k) => (e) => setM({ ...m, [k]: e.target.value });
  const brandVehicles = BRAND_VEHICLES[make] || BRAND_VEHICLES.Other;
  const brandName = () => (make === 'Other' ? customMake.trim() : make);
  const clean = () => {
    const b = brandName();
    return {
      type: m.type,
      make_model: m.year ? `${b} (${m.year})` : b,
      capacity: null,
      capacity_unit: 't',
      year: m.year === '' ? null : Number(m.year),
      city: m.city,
      monthly_rate: m.monthly_rate === '' ? null : Number(m.monthly_rate),
      reg_number: m.reg_number || null,
      serial_number: m.serial_number || null,
      insurance_expiry: m.insurance_expiry || null,
      fitness_expiry: m.fitness_expiry || null,
    };
  };
  const valid = () => {
    if (!brandName()) return 'Select or enter the machine make.';
    if (!m.year) return 'Select the model year.';
    if (m.monthly_rate !== '' && !(Number(m.monthly_rate) > 0)) return 'Enter the monthly rate as a number.';
    return '';
  };
  const save = async (e, skipConfirm = false) => {
    e?.preventDefault(); const v = valid(); if (v) { setErr(v); return null; }
    const label = `${brandName()}${m.year ? ` (${m.year})` : ''}`;
    if (!skipConfirm) {
      const ok = await confirm(
        isNew ? 'Save new machine?' : 'Save machine details?',
        isNew ? `Add ${label} to your fleet?` : `Update details for ${label}?`,
        isNew ? 'Save machine' : 'Save changes',
      );
      if (!ok) return null;
    }
    setBusy('save'); setErr(''); setMsg('');
    try {
      let row;
      if (isNew) { [row] = await db.from('equipment').insert({ owner_id: profile.id, status: isAdmin ? 'live' : 'draft', available: true, ...clean() }); nav(`/app/equipment/${row.id}`, { replace: true }); }
      else { [row] = await db.from('equipment').update(clean(), { eq: { id } }); setM(row || m); setMsg(m.status === 'live' ? 'Saved. RIGR will check the changes before it shows as live again.' : 'Saved.'); await reload(); }
      setBusy(''); return row;
    } catch (x) { setErr(x.message); setBusy(''); return null; }
  };

  const addPhotos = async (files) => {
    const list = [...files]; if (!list.length) return;
    if (photos.length + list.length > 8) { setErr('You can add up to 8 photos.'); return; }
    setBusy('photo'); setErr('');
    try {
      for (const f of list) {
        const blob = await compressImage(f, 1600, 0.8);
        const path = await db.upload('machine-photos', `${profile.id}/${id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`, blob);
        const [row] = await db.from('equipment_photos').insert({ equipment_id: id, path });
        const chk = await db.callFn('photo-check', { photoId: row.id }).catch(() => ({}));
        if (chk.rejected) setErr('One photo was removed. Upload a normal machine photo.');
      }
      await reload();
    } catch (x) { setErr(x.message); }
    setBusy('');
  };
  const removePhoto = async (p) => { await db.from('equipment_photos').delete({ eq: { id: p.id } }); reload(); };
  const addProof = async (kind, file) => {
    if (!file) return; setBusy(kind); setErr('');
    try {
      const blob = file.type === 'application/pdf' ? file : await compressImage(file, 2000, 0.85);
      const path = await db.upload('machine-photos', `${profile.id}/${id}/proof-${kind}-${Date.now()}`, blob);
      await db.from('equipment_proofs').delete({ eq: { equipment_id: id, kind } });
      await db.from('equipment_proofs').insert({ equipment_id: id, kind, path });
      setProofNames((n) => ({ ...n, [kind]: file.name }));
      await reload();
    } catch (x) { setErr(x.message); }
    setBusy('');
  };
  const removeProof = async (kind) => {
    setBusy(kind); setErr('');
    try {
      await db.from('equipment_proofs').delete({ eq: { equipment_id: id, kind } });
      setProofNames((n) => { const c = { ...n }; delete c[kind]; return c; });
      await reload();
    } catch (x) { setErr(x.message); }
    setBusy('');
  };
  const submit = async () => {
    const ok = await confirm('Send machine for review?', `Publish ${m.make_model.trim()} to RIGR for approval?`, 'Send for review');
    if (!ok) return;
    const row = await save(null, true); if (isNew || !row) return;
    setBusy('submit');
    try { await db.from('equipment').update({ status: 'pending' }, { eq: { id } }); setMsg('Sent to RIGR for review.'); await reload(); }
    catch (x) { setErr(x.message); }
    setBusy('');
  };

  const removeMachine = async () => {
    if (isNew) return;
    const ok = await confirm(
      'Delete this machine?',
      `Remove ${m.make_model.trim() || 'this machine'} from your listings? This cannot be undone.`,
      'Delete machinery',
    );
    if (!ok) return;
    setBusy('delete'); setErr('');
    try {
      await db.from('equipment').delete({ eq: { id } });
      nav('/app/equipment', { replace: true });
    } catch (x) {
      setErr(x.message);
      setBusy('');
    }
  };

  const r = isNew ? { photos: false, rate: false, proof: false, ready: false } : readiness(m, photos, proofs);
  const has = (k) => proofs.some((p) => p.kind === k);
  const canSubmit = !isNew && r.ready && ['draft', 'rejected', 'paused'].includes(m.status);


  return (
    <div className="stack">
      {confirmEl}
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
      <div className="row" style={{ gap: '.5rem', alignItems: 'center', marginBottom: '-.25rem' }}>
        <BackBtn to="/app/equipment" />
        <h1 style={{ margin: 0 }}>{isNew ? t('Add machine') : m.make_model || 'Machine'}</h1>
      </div>
      {m.status === 'rejected' && <div className="alert-error">{m.reject_reason}</div>}
      <form id="eq-form" onSubmit={save} className="card stack" style={{ gap: '1.15rem', borderRadius: 20, padding: '1.25rem', boxShadow: '0 10px 30px rgba(13,27,46,0.07)', border: '1px solid #e2e8f0' }} noValidate>
        <div className="stack" style={{ gap: '.75rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#ea580c' }}>Machine Details</h2>
          <div className="grid2">
            <div>
              <label htmlFor="mk" className="small muted" style={{ fontWeight: 700 }}>Brand (Make)</label>
              <select
                id="mk"
                value={make}
                onChange={(e) => {
                  const nextBrand = e.target.value;
                  setMake(nextBrand);
                  const list = BRAND_VEHICLES[nextBrand] || BRAND_VEHICLES.Other;
                  if (!list.includes(m.type)) setM({ ...m, type: list[0] });
                }}
              >
                {EQUIPMENT_BRANDS.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ty" className="small muted" style={{ fontWeight: 700 }}>Vehicle type</label>
              <select id="ty" value={brandVehicles.includes(m.type) ? m.type : brandVehicles[0]} onChange={set('type')}>
                {brandVehicles.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </div>
          </div>
          {make === 'Other' && (
            <div>
              <label htmlFor="mk-other" className="small muted" style={{ fontWeight: 700 }}>Brand name</label>
              <input id="mk-other" value={customMake} onChange={(e) => setCustomMake(e.target.value)} placeholder="Enter brand name" maxLength={80} />
            </div>
          )}
          <div className="grid2">
            <div>
              <label htmlFor="yr" className="small muted" style={{ fontWeight: 700 }}>Model (Year)</label>
              <select id="yr" value={String(m.year || '')} onChange={set('year')}>
                <option value="">Select year</option>
                {MODEL_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ci" className="small muted" style={{ fontWeight: 700 }}>City</label>
              <select id="ci" value={m.city || ''} onChange={set('city')}>{CITIES.map((x) => <option key={x}>{x}</option>)}</select>
            </div>
          </div>
        </div>

        <div className="stack" style={{ gap: '.6rem', borderTop: '1px solid #f1f5f9', paddingTop: '.85rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#059669' }}>Rental Rate</h2>
          <div>
            <label htmlFor="rt" className="small muted" style={{ fontWeight: 700 }}>Monthly rate (₹)</label>
            <input id="rt" type="number" inputMode="numeric" placeholder="e.g. 120000" value={m.monthly_rate ?? ''} onChange={set('monthly_rate')} />
            <p className="hint" style={{ margin: '.25rem 0 0' }}>Diesel and transport excluded.</p>
          </div>
        </div>

        <div className="stack" style={{ gap: '.75rem', borderTop: '1px solid #f1f5f9', paddingTop: '.85rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#2563eb' }}>Ownership Details</h2>
          <div className="grid2">
            <div><label htmlFor="rg" className="small muted" style={{ fontWeight: 700 }}>Registration no.</label><input id="rg" value={m.reg_number || ''} onChange={set('reg_number')} disabled={m.status === 'live'} /></div>
            <div><label htmlFor="sn" className="small muted" style={{ fontWeight: 700 }}>Serial no.</label><input id="sn" value={m.serial_number || ''} onChange={set('serial_number')} disabled={m.status === 'live'} /></div>
          </div>
          <div className="grid2">
            <div><label htmlFor="ie" className="small muted" style={{ fontWeight: 700 }}>Insurance expiry</label><input id="ie" type="date" value={m.insurance_expiry || ''} onChange={set('insurance_expiry')} /></div>
            <div><label htmlFor="fe" className="small muted" style={{ fontWeight: 700 }}>Fitness expiry</label><input id="fe" type="date" value={m.fitness_expiry || ''} onChange={set('fitness_expiry')} /></div>
          </div>
        </div>

        {err && <div className="field-error" role="alert">{err}</div>}
        {msg && <div className="alert-ok" role="status">{msg}</div>}
      </form>

      {!isNew && (
        <>
          <section className="card stack">
            <h2>Photos <span className="small muted">({photos.length}/8, at least 3)</span></h2>
            <div className="photo-grid">
              {photos.map((p) => (
                <div key={p.id} className="photo">
                  <Thumb path={p.path} alt="Machine" />
                  {m.status !== 'live' && <button type="button" className="x" aria-label="Remove photo" onClick={() => removePhoto(p)}>✕</button>}
                  {p.flagged && <span className="chip warn">Under review</span>}
                </div>
              ))}
              {photos.length < 8 && (<label className="photo add">{busy === 'photo' ? '...' : '+ Add'}<input className="sr" type="file" accept="image/*" multiple onChange={(e) => addPhotos(e.target.files)} /></label>)}
            </div>
            <p className="hint">{m.status === 'live' ? 'Approved photos are locked. You can still add new photos.' : 'Clear photos of the whole machine. No phone numbers.'}</p>
          </section>

          <section className="card stack">
            <h2>Proof of ownership</h2>
            <p className="small muted">RC, or insurance plus purchase invoice.</p>
            {[['rc', 'Registration certificate (RC)'], ['insurance', 'Insurance copy (business name)'], ['invoice', 'Purchase invoice']].map(([k, label]) => {
              const p = proofs.find((x) => x.kind === k);
              const fname = proofNames[k] || (p?.path ? p.path.split('/').pop() : '');

  return (
                <div key={k} className="stack" style={{ gap: '.4rem', padding: '.6rem 0', borderBottom: k === 'invoice' ? 'none' : '1px solid #eef2f6' }}>
                  <div style={{ fontWeight: 700, fontSize: '.92rem', color: 'var(--navy)' }}>{label}</div>
                  <div className="row between" style={{ gap: '.5rem' }}>
                    <div className="small" style={{ minWidth: 0, color: p ? 'var(--ok)' : 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {p ? `● ${fname || 'Uploaded'}` : 'Not added'}
                    </div>
                    <div className="row" style={{ gap: '.35rem', flex: 'none' }}>
                      {p && m.status === 'live' ? (
                        <span className="chip ok">Locked</span>
                      ) : (
                        <>
                          <label
                            className="btn small"
                            style={{
                              marginBottom: 0,
                              minHeight: 34,
                              padding: '0 .7rem',
                              fontSize: '.8rem',
                              borderRadius: 10,
                              border: '1px solid #d7deea',
                              background: '#f1f5f9',
                              color: 'var(--navy)',
                            }}
                          >
                            {busy === k ? '...' : p ? (
                              <>
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" /><path d="M16 16h5v5" /></svg>
                                Replace
                              </>
                            ) : (
                              <>
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                                Upload
                              </>
                            )}
                            <input className="sr" type="file" accept="image/*,application/pdf" onChange={(e) => addProof(k, e.target.files[0])} />
                          </label>
                          {p && (
                            <button
                              type="button"
                              aria-label={`Remove ${label}`}
                              disabled={busy === k}
                              onClick={() => removeProof(k)}
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 10,
                                border: '1px solid #fecdd3',
                                background: '#fff1f2',
                                color: '#be123c',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              ✕
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </section>

          <section className="card stack">
            <h2>Go live checklist</h2>
            <ul className="checklist">
              <li className={r.photos ? 'done' : ''}>At least 3 photos</li>
              <li className={r.rate ? 'done' : ''}>Monthly rate</li>
              <li className={r.proof ? 'done' : ''}>Proof of ownership</li>
            </ul>
            {m.status === 'pending' && <p className="small muted center" style={{ margin: 0 }}>RIGR is checking this machine. You will be told when it is live.</p>}
            {m.status === 'live' && <p className="small muted center" style={{ margin: 0 }}>Changes need a quick RIGR check.</p>}
            {canSubmit && <button className="btn primary block" disabled={!!busy} onClick={submit}>Send for review</button>}
            {!r.ready && m.status !== 'live' && <p className="small muted">Finish the checklist to send this machine for review.</p>}
          </section>
        </>
      )}
      <button type="submit" form="eq-form" className="btn primary block" disabled={!!busy}>
        {busy === 'save' ? '...' : isNew ? 'Save and add photos' : t('Save')}
      </button>
      {!isNew && (
        <button type="button" className="btn danger block" disabled={!!busy} onClick={removeMachine}>
          {busy === 'delete' ? '...' : 'Delete machinery'}
        </button>
      )}
    </div>
  );
}
