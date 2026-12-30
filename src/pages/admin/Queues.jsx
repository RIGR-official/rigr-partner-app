import OwnerApplicationDetails from '../../components/admin/OwnerApplicationDetails.jsx';
import VendorAuthorLink from '../../components/admin/VendorAuthorLink.jsx';
import AdminQueueTools, { useAdminQueueTools } from '../../components/admin/AdminQueueTools.jsx';
import { useAdminQueueRows } from '../../lib/useAdminQueueRows.js';
import { loadAdminQueueRows } from '../../lib/adminQueueFilters.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { EquipmentForm } from '../Equipment.jsx';
import StaffVendorDocuments from '../../components/StaffVendorDocuments.jsx';
import FeatureIcon from '../../components/FeatureIcon.jsx';
import MachineMediaViewer from '../../components/admin/MachineMediaViewer.jsx';
import TechnicianQueue from './TechnicianQueue.jsx';
import OperatorQueue from './OperatorQueue.jsx';
import ParkingQueue from './ParkingQueue.jsx';
import { useOwnerApplications } from '../../lib/useOwnerApplications.js';
import { OWNER_APPLICATION_STATUSES, OWNER_OPERATING_AREA_OPTIONS, OWNER_REVIEW_ROLES, ownerOperatingAreas, ownerServiceAreas } from '../../lib/ownerApplications.js';
import OwnerDecisionSummary from '../../components/admin/OwnerDecisionSummary.jsx';
import OwnerApprovalList, { OwnerListIcon } from '../../components/admin/OwnerApprovalList.jsx';
import OwnerDocumentChecks, { OWNER_DOCUMENT_LABELS, OwnerReviewIcon } from '../../components/admin/OwnerDocumentChecks.jsx';
import { requiredStaffVendorDocuments, STAFF_VENDOR_DOCUMENT_LIMIT } from '../../../shared/staffVendorDocuments.js';
import { db } from '../../lib/db.js';
import { useRows } from '../../lib/auth.jsx';
import { prepareMachinePhoto } from '../../lib/machinePhoto.js';
import { uploadPhotoPool } from '../../../shared/photoUploadPool.js';
import { machineDocumentOptions } from '../../../shared/machineDocuments.js';
import { formatPhoneNumber, matchesPhoneSearch } from '../../lib/phoneDisplay.js';
import { normMobile, validGstin, validPan } from '../../lib/validate.js';
import { EQUIPMENT_TYPES, CITIES } from '../../lib/config.js';
import { DEFAULT_LIMITS } from '../../../shared/health.js';
import { COMMUNITY_TABLES, MACHINE_CHANNELS } from '../../../shared/communityTables.js';
import { BackBtn, Chip, RequestTimestamp, Sheet, Spinner, fmtDate, fmtMoney, statusKind, useConfirm, useToast } from '../../components/ui.jsx';
import { t, useLang } from '../../lib/i18n.js';
import { createRegistrationDocumentUpload, requiredRegistrationDocuments } from '../../../shared/registrationDocuments.js';
import { businessKyc, requiresRepresentativeProof } from '../../../shared/vendorBusinessKyc.js';

const KYC_LABEL = { pan: 'PAN', gst: 'GST certificate', cheque: 'Cancelled cheque', address: 'Address proof' };

const audit = (me, action, target) => db.from('audit_log').insert({ actor_id: me.id, action, target }, {returning:'id'}).catch(() => {});
const alertError = (message) => window.alert(message.replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_, prefix, letter) => prefix + letter.toUpperCase()));
const notify = (userId, text, kind = 'status', refId = null) => db.callFn('notify', { userId, text, kind, refId }).catch(() => {});
function Empty({ children }) { useLang(); return <p className="muted center card">{children || t('Nothing waiting.')}</p>; }

// Asks for a fresh authenticator code before showing sensitive documents (trusted devices included).
function useReverify() {
  const [ask, setAsk] = useState(null);
  const ok = useRef(0);
  const need = () => new Promise((res) => {
    if (Date.now() - ok.current < 10 * 60 * 1000) { res(true); return; }
    setAsk({ res });
  });
  const dialog = ask ? <ReverifyDialog onDone={(v) => { if (v) ok.current = Date.now(); ask.res(v); setAsk(null); }} /> : null;
  return [need, dialog];
}
function ReverifyDialog({ onDone }) {
  const [code, setCode] = useState(''); const [err, setErr] = useState('');
  const go = async (e) => { e.preventDefault(); try { await db.auth.mfaVerify(code.trim()); onDone(true); } catch { setErr('That code did not work.'); } };
  return (
    <Sheet title="Confirm it is you" onClose={() => onDone(false)}>
      <form onSubmit={go} className="stack"><p className="small muted">Enter your authenticator code to open sensitive documents.</p>
        <input aria-label="6-digit code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
        {err && <div className="field-error">{err}</div>}<button className="btn primary block" disabled={code.length < 6}>Confirm</button></form>
    </Sheet>
  );
}
function useDocumentPreview({ openDirectly = false } = {}) {
  const [need, verifyDialog] = useReverify();
  const [preview, setPreview] = useState(null);
  const busy = useRef(false);
  const open = async (bucket, path) => {
    if (busy.current) return;
    if (openDirectly && /\.(jpe?g|png|webp|gif|avif|heic|heif)(?:[?#]|$)/i.test(path)) {
      setPreview({ image: { id: path, path, original_name: path }, bucket });
      return;
    }
    busy.current = true;
    let tab;
    try {
      if (openDirectly) {
        tab = window.open('about:blank', '_blank');
        if (tab) {
          tab.opener = null;
          tab.document.title = 'Opening document';
          tab.document.body.textContent = 'Preparing document…';
        }
      } else if (!(await need())) return;
      setPreview(tab ? null : { loading: true });
      const result = await db.callFn('doc-url', { bucket, path });
      if (!result?.url) throw new Error('The server did not return a document link.');
      if (tab && !tab.closed) tab.location.replace(result.url);
      else setPreview({ url: result.url });
    } catch (error) {
      tab?.close();
      setPreview({ error: error.message || 'Could not open the document.' });
    } finally {
      busy.current = false;
    }
  };
  const dialog = verifyDialog || (preview?.image ? <MachineMediaViewer items={[preview.image]} initialId={preview.image.id} bucket={preview.bucket} onClose={() => setPreview(null)} /> : preview && <Sheet title="Uploaded document"
    closeDisabled={preview.loading} onClose={() => setPreview(null)}>
    {preview.loading && <p role="status">Preparing document…</p>}
    {preview.error && <div className="field-error" role="alert">{preview.error}</div>}
    {preview.url && <a className="btn primary block" href={preview.url} target="_blank" rel="noopener noreferrer"
      onClick={() => setPreview(null)}>Open document in new tab</a>}
  </Sheet>);
  return [open, dialog];
}
function Img({ path }) {
  const [u, setU] = useState('');
  useEffect(() => { let on = true; db.url('machine-photos', path).then((x) => on && setU(x)).catch(() => {}); return () => { on = false; }; }, [path]);
  return u ? <img src={u} alt="" loading="lazy" /> : <div className="ph-img" />;
}
const useOwners = () => { const { rows } = useAdminQueueRows('profiles', {columns:'id,business_name,mobile,contact_mobile'}); return useMemo(() => new Map((rows || []).map((p) => [p.id, p])), [rows]); };
const who = (owners, id) => {
  const p = owners.get(id);
  const number = p?.contact_mobile || p?.mobile;
  const phone = formatPhoneNumber(number);
  return `${p?.business_name || 'Owner'}${phone ? ` (${phone})` : ''}`;
};

// ------------------------------------------------------------------ owners
export function Owners({ me, registrationOnly = false, onRegistrationClose, highlightedRequest, onReviewed }) {
  const { rows, error: ownersError, reload } = useOwnerApplications(!registrationOnly && OWNER_REVIEW_ROLES.includes(me.role));
  const [ownerStatus, setOwnerStatus] = useState('pending');
  const statusCounts = Object.fromEntries(OWNER_APPLICATION_STATUSES.map(status => [status, rows?.filter(owner => owner.status === status).length ?? 0]));
  const statusOwners = rows?.filter(owner => owner.status === ownerStatus) || [];
  const { rows: docs, error: documentsError, reload: reloadDocuments } = useRows('kyc_documents', { limit: 1000 });
  const { rows: alias, error: aliasError, reload: reloadAliases } = useRows('alias_pool', registrationOnly ? { eq: { status: 'free' } } : undefined);
  const ownerTools = useAdminQueueTools({
    rows: rows || [],
    fields: [
      { key: 'operating_area', label: 'Operating state or territory', allLabel: 'All operating areas', missingLabel: 'Service areas not provided', options: OWNER_OPERATING_AREA_OPTIONS },
      { key: 'city', label: 'City', allLabel: 'All cities', missingLabel: 'City not provided' },
      { key: 'business_type', label: 'Business type', allLabel: 'All business types', missingLabel: 'Business type not provided', formatLabel: value => businessKyc[value]?.label || value },
    ],
    getValue: (owner, key) => key === 'operating_area' ? ownerOperatingAreas(owner) : owner[key],
    getSearch: owner => [owner.business_name, owner.city, owner.mobile, owner.contact_mobile, owner.email, businessKyc[owner.business_type]?.label, ...ownerServiceAreas(owner)],
    getDate: owner => owner.status === 'pending' ? owner.created_at : owner.reviewed_at,
  });
  const {search,setSearch} = ownerTools;
  const visibleOwners = ownerTools.apply(statusOwners);
  const [reviewId, setReviewId] = useState(null);
  const [decisionBusy, setDecisionBusy] = useState('');
  const [decisionNotice, setDecisionNotice] = useState('');
  const reviewButtons = useRef(new Map());
  const lastNotificationOwner = useRef(null);
  const reviewHeading = useRef(null);
  const listHeading = useRef(null);
  const selectedOwner = rows?.find(owner => owner.id === reviewId);
  useEffect(() => {
    if (!highlightedRequest) { lastNotificationOwner.current = null; return; }
    if (lastNotificationOwner.current !== highlightedRequest && rows?.some(owner => owner.id === highlightedRequest)) {
      lastNotificationOwner.current = highlightedRequest;
      setInspected(previous => { const next = { ...previous }; delete next[highlightedRequest]; return next; });
      setOwnerStatus(rows.find(owner => owner.id === highlightedRequest).status);
      ownerTools.reset(); setReviewId(highlightedRequest);
    }
  }, [highlightedRequest, rows]);
  useEffect(() => {
    if (reviewId && rows && !ownersError && !selectedOwner) {
      setReviewId(null); setDecisionNotice(t('This owner is no longer awaiting review.'));
    }
  }, [reviewId, rows, ownersError, selectedOwner]);
  useEffect(() => {
    if (!reviewId || !selectedOwner) return;
    reviewHeading.current?.focus({ preventScroll: true });
    reviewHeading.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [reviewId]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeReview = () => {
    const previous = reviewId; setReviewId(null);
    requestAnimationFrame(() => (reviewButtons.current.get(previous) || listHeading.current)?.focus({ preventScroll: true }));
  };
  const openReview = ownerId => {
    setInspected(previous => { const next = { ...previous }; delete next[ownerId]; return next; });
    setDecisionNotice(''); setReviewId(ownerId);
  };
  const [availableAliases, setAvailableAliases] = useState([]);
  const [openDoc, dlg] = useDocumentPreview({ openDirectly: true });
  const [rej, setRej] = useState({});
  const [inspected, setInspected] = useState({});
  const deciding = useRef(new Set());
  const [confirmAuthority, authorityConfirmation] = useConfirm();
  const [adding, setAdding] = useState(registrationOnly);
  useEffect(() => {
    if (!adding) {
      setAvailableAliases([]);
      return;
    }
    if (!alias) return;
    const free = new Map(alias.filter((entry) => entry.status === 'free').map((entry) => [entry.id, entry]));
    setAvailableAliases((previous) => {
      const choices = previous.filter((entry) => free.has(entry.id)).map((entry) => free.get(entry.id));
      const chosen = new Set(choices.map((entry) => entry.id));
      const pool = [...free.values()].filter((entry) => !chosen.has(entry.id));
      while (choices.length < 5 && pool.length) {
        const index = Math.floor(Math.random() * pool.length);
        choices.push(pool.splice(index, 1)[0]);
      }
      return choices;
    });
  }, [adding, alias]);
  const [f, setF] = useState({ business_name: '', mobile: '', email: '', pan: '', gstin: '', city: CITIES[0], alias_id: '', digest_opt_in: true });
  const [kycFiles, setKycFiles] = useState({});
  const [hasGstCertificate, setHasGstCertificate] = useState(false);
  const requiredDocKinds = requiredStaffVendorDocuments(hasGstCertificate);
  const requiredDocsReady = requiredDocKinds.every(kind => !!kycFiles[kind]);
  const [addErr, setAddErr] = useState('');
  const [addOk, setAddOk] = useState('');
  const [addStage, setAddStage] = useState('');
  const addingVendor = useRef(false);
  const draftVendor = useRef(null);
  const finish = async (p, approve) => {
    const reason = (rej[p.id] || '').trim();
    if (!OWNER_REVIEW_ROLES.includes(me.role) || p.status !== 'pending' || deciding.current.has(p.id) || (!approve && !reason)) return;
    deciding.current.add(p.id); setDecisionBusy(p.id);
    try {
      if (approve && p.business_type && requiresRepresentativeProof(p.business_type, p.representative_role)) {
        if (!await confirmAuthority('Confirm signing authority', 'Confirm that the uploaded proof authorizes this applicant to act for the business.', 'Continue')) return;
      }
      if (db.mode !== 'demo' && !p.created_by && p.business_type && inspected[p.id] !== null) {
        const checks = inspected[p.id];
        if (checks?.attemptUnavailable) return alertError(t('Could not load the saved review. Retry checks before deciding.'));
        if (!checks?.attemptId) return alertError('Open verification checks before deciding.');
        if (approve && checks.additionalPanReadFailed) return alertError(t('The additional PAN reading is unavailable. Retry checks before approving.'));
        if (approve && !await confirmAuthority('Verify originals', 'Confirm that you checked the original documents, PAN and GST linkage, account ownership and resolved all flagged or missing checks.', 'Approve vendor')) return;
        await db.rpc('finish_vendor_review', { p_owner: p.id, p_attempt: checks.attemptId, p_approve: approve,
          p_note: reason || 'Original documents and required links verified by staff.' });
      } else {
        const [saved] = await db.from('profiles').update({
          status: approve ? 'approved' : 'rejected', role: approve && p.role === 'owner' ? 'vendor' : p.role,
          reject_reason: approve ? null : reason, rejection_source: approve ? null : 'admin',
          reviewed_by: me.id, reviewed_at: new Date().toISOString(),
        }, { eq: { id: p.id, status: 'pending' } });
        if (!saved) return reload();
      }
      await audit(me, approve ? 'approve_owner' : 'reject_owner', p.id);
      notify(p.id, approve ? 'Your RIGR account is approved. Welcome!' : 'Your RIGR account needs changes. Please open the app.');
      setReviewId(null); setDecisionNotice(t(approve ? 'Owner approved.' : 'Owner sent back for correction.'));
      reload(); onReviewed?.();
      requestAnimationFrame(() => listHeading.current?.focus({ preventScroll: true }));
    } catch (error) { alertError(error.message); }
    finally { deciding.current.delete(p.id); setDecisionBusy(''); }
  };
  const addVendor = async (e) => {
    e.preventDefault();
    if (addingVendor.current) return;
    setAddErr('');
    const mobile = normMobile(f.mobile);
    if (!f.business_name.trim()) { setAddErr('Enter business name.'); return; }
    if (!mobile) { setAddErr('Enter a valid 10-digit Indian mobile number.'); return; }
    const email = f.email.trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setAddErr('Enter a valid email address or leave it blank.'); return; }
    const pan = f.pan.trim().toUpperCase();
    if (!validPan(pan)) { setAddErr('Enter a valid PAN (e.g. ABCDE1234F).'); return; }
    if (!draftVendor.current && !availableAliases.some((entry) => entry.id === f.alias_id)) {
      setAddErr('Choose an available community name for this user.');
      return;
    }
    const gstin = f.gstin.trim().toUpperCase();
    if (gstin) {
      const gErr = validGstin(gstin);
      if (gErr) { setAddErr(gErr); return; }
    }
    const missingDocs = requiredDocKinds.filter(kind => !kycFiles[kind]);
    if (missingDocs.length) {
      setAddErr(`Upload the required documents: ${missingDocs.map((kind) => KYC_LABEL[kind]).join(', ')}.`);
      return;
    }
    const oversized = Object.values(kycFiles).find(file => file && file.size > STAFF_VENDOR_DOCUMENT_LIMIT);
    if (oversized) { setAddErr(`${oversized.name} is over 1 MB. Please choose a smaller file.`); return; }
    addingVendor.current = true;
    setAddStage('Creating vendor…');
    try {
      const registration = {
        business_name: f.business_name.trim(),
        mobile,
        email,
        pan,
        gstin: gstin || null,
        city: f.city,
        alias_id: f.alias_id,
        digest_opt_in: !!f.digest_opt_in,
      };
      if (draftVendor.current && draftVendor.current.details !== JSON.stringify(registration)) {
        throw new Error('A draft was already created. Restore its business details to retry the document upload, or edit the saved vendor registration.');
      }
      const retryingDraft = !!draftVendor.current;
      const created = draftVendor.current || await db.callFn('create-vendor', registration);
      draftVendor.current = { id: created.id, details: JSON.stringify(registration), alias: availableAliases.find(entry => entry.id === f.alias_id)?.alias || draftVendor.current?.alias };
      const selectedDocs = Object.entries(kycFiles).filter(([, file]) => !!file);
      if (selectedDocs.length) setAddStage('Uploading documents…');
      const docResults = await Promise.allSettled(selectedDocs.map(async ([kind, file]) => {
        const { path, contentType } = await createRegistrationDocumentUpload(created.id, kind, file);
        await db.upload('owner-docs', path, file, { upsert: false, minimumBytes: 1, contentType });
        return { owner_id: created.id, kind, path, original_name: file.name };
      }));
      const uploadedDocs = docResults.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      if (selectedDocs.length !== uploadedDocs.length) {
        throw new Error('The vendor is saved as a draft. Some documents could not be saved. Retry to finish registration.');
      }
      const previousDocs = retryingDraft ? await db.from('kyc_documents').select({ eq: { owner_id: created.id } }) : [];
      await db.from('kyc_documents').insert(uploadedDocs);
      await Promise.all(previousDocs.map(({ id }) =>
        db.from('kyc_documents').delete({ eq: { owner_id: created.id, id } })
      ));
      setAddStage('Completing registration…');
      await db.callFn('create-vendor', { action: 'complete', vendorId: created.id, hasGstCertificate });
      draftVendor.current = null;
      const message = 'Vendor added. They can sign in with their mobile number and WhatsApp OTP.';
      setF({ business_name: '', mobile: '', email: '', pan: '', gstin: '', city: CITIES[0], alias_id: '', digest_opt_in: true });
      setKycFiles({});
      setHasGstCertificate(false);
      setAdding(false);
      onRegistrationClose?.(message);
      setAddOk(message);
      setTimeout(() => setAddOk(''), 4000);
      reload?.();
    } catch (err) {
      setAddErr(err.message || 'Could not add vendor.');
      reloadAliases();
    } finally {
      addingVendor.current = false;
      setAddStage('');
    }
  };
  const registrationSheet = adding && createPortal(
    <Sheet title={t('Add New Registration')} closeDisabled={!!addStage} onClose={() => { setAdding(false); onRegistrationClose?.(); }}>
      <form onSubmit={addVendor} className="stack" style={{ gap: '.6rem' }} aria-busy={!!addStage}>
        <fieldset disabled={!!addStage} className="stack" style={{ border: 0, margin: 0, padding: 0, minWidth: 0, gap: '.6rem' }}>
        <input aria-label="Business name" placeholder="Business name *" value={f.business_name} onChange={(e) => setF({ ...f, business_name: e.target.value })} required />
        <input aria-label="Email (optional)" type="email" placeholder="Contact email (optional)" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input aria-label="Mobile number" type="tel" inputMode="numeric" placeholder="Mobile number *" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} required />
        <div className="grid2">
          <input aria-label="PAN" placeholder="PAN (e.g. ABCDE1234F) *" value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} maxLength={10} required />
          <input aria-label="GSTIN (optional)" placeholder="GSTIN (optional)" value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} />
        </div>
        <select aria-label="City" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })}>{CITIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        <select aria-label="Community Name" disabled={!!draftVendor.current} value={draftVendor.current || availableAliases.some((entry) => entry.id === f.alias_id) ? f.alias_id : ''} onChange={(e) => setF({ ...f, alias_id: e.target.value })} required>
          <option value="">{!alias && !aliasError ? 'Loading usernames…' : 'Choose Your User Name *'}</option>
          {draftVendor.current && !availableAliases.some(entry => entry.id === f.alias_id) && <option value={f.alias_id}>{draftVendor.current.alias || "Reserved community name"}</option>}
          {availableAliases.map((a) => <option key={a.id} value={a.id}>{a.alias}</option>)}
        </select>
        {aliasError && <button type="button" className="btn small" onClick={reloadAliases}>Retry loading usernames</button>}
        <div className="stack" style={{ gap: '.35rem' }}>
          <span className="small muted" style={{ fontWeight: 'var(--font-bold)' }}>KYC Documents</span>
          <StaffVendorDocuments files={kycFiles} setFiles={setKycFiles} onError={setAddErr}
            hasGstCertificate={hasGstCertificate} onToggleGstCertificate={() => {
              setHasGstCertificate(!hasGstCertificate);
              if (hasGstCertificate) setKycFiles(current => ({ ...current, gst: null }));
            }} />
          <p className="small muted">Maximum 1 MB per file.</p>
        </div>
        <label className="row" style={{ fontWeight: 'var(--font-regular)', fontSize: 'var(--text-label)' }}><input type="checkbox" checked={f.digest_opt_in} onChange={(e) => setF({ ...f, digest_opt_in: e.target.checked })} /> Weekly WhatsApp Update</label>
        </fieldset>
        {addErr && <div className="field-error" role="alert">{addErr}</div>}
        <button className="btn primary block" disabled={!!addStage || (!draftVendor.current && !availableAliases.length) || !requiredDocsReady}>{addStage || 'Add Vendor'}</button>
      </form>
    </Sheet>, document.body
  );
  if (registrationOnly) return registrationSheet;
  if (!rows && !ownersError) return <Spinner />;
  return (
    <div className="stack owner-approvals-workspace">{dlg}{authorityConfirmation}
      {selectedOwner ? <div className="owner-review-heading" ref={reviewHeading} tabIndex={-1} aria-label={t('Owner review')}>
        <BackBtn onClick={closeReview} disabled={!!decisionBusy} label="Owner approvals" />
      </div> : <div className="owner-approvals-toolbar">
        <h2 ref={listHeading} tabIndex={-1}>{t('Owner approvals')} <span className="owner-count" data-no-translate>{rows ? visibleOwners.length : '…'}</span></h2>
        <label className="owner-search"><OwnerListIcon kind="search" /><input type="search" aria-label={t('Search owners')} placeholder={t('Search owners')}
          value={search} onChange={event => setSearch(event.target.value)} /></label>
        {['admin', 'super_admin'].includes(me.role) && <button type="button" className="btn primary owner-new-registration"
          onClick={() => { setAddErr(''); setAdding(true); }}>+ {t('New Registration')}</button>}
      </div>}
      {!selectedOwner && <div className="owner-status-filters" role="group" aria-label={t('Owner status')}>
        {OWNER_APPLICATION_STATUSES.map(status => <button key={status} type="button" className={`btn is-${status}`} aria-pressed={ownerStatus === status}
          onClick={() => setOwnerStatus(status)}>{t({ pending: 'Pending', approved: 'Approved', rejected: 'Rejected' }[status])}<span data-no-translate>{ownersError ? '—' : statusCounts[status]}</span></button>)}
      </div>}
      {!selectedOwner && <AdminQueueTools tools={ownerTools} hideSearch shown={visibleOwners.length} total={statusOwners.length} unavailable={!!ownersError} />}
      {addOk && <div className="alert-ok small" role="status">{addOk}</div>}
      {decisionNotice && <div className="alert-ok small" role="status">{decisionNotice}</div>}
      {registrationSheet}
      {documentsError && !selectedOwner && <div className="owner-data-warning" role="status">{t('Document status is unavailable. Open Review to check this owner.')} <button type="button" className="btn small" onClick={reloadDocuments}>{t('Retry documents')}</button></div>}
      {ownersError && <div className="field-error" role="alert">{t('Could not load owner applications.')} <button type="button" className="btn small" onClick={reload}>Retry</button></div>}
      {!selectedOwner && !ownersError && <OwnerApprovalList owners={visibleOwners} ownerStatus={ownerStatus} documents={docs} documentsError={documentsError}
        search={search} onSearch={setSearch} onClear={ownerTools.reset} filtersActive={ownerTools.activeCount>0} total={statusOwners.length} onReview={openReview} reviewButtons={reviewButtons} highlightedRequest={highlightedRequest} />}
      {selectedOwner && <OwnerReviewCard key={selectedOwner.id} p={selectedOwner} alias={alias} me={me}
        rej={rej} setRej={setRej} setInspected={setInspected} finish={finish} openDoc={openDoc} decisionBusy={decisionBusy === selectedOwner.id} />}

    </div>
  );
}

function OwnerReviewCard({ p, alias, me, rej, setRej, setInspected, finish, openDoc, decisionBusy }) {
  useLang();
  const { rows: docs, error: docsError, reload: reloadDocs } = useRows('kyc_documents', { eq: { owner_id: p.id } });
  const pan = validPan(p.pan);
  const hasGstin = Boolean(String(p.gstin || '').trim());
  const gstError = hasGstin ? validGstin(p.gstin, p.pan || '') : '';
  const mine = docs || [];
  const businessType = businessKyc[p.business_type];
  const authorityRequired = requiresRepresentativeProof(p.business_type, p.representative_role);
  const required = requiredRegistrationDocuments(hasGstin || mine.some(doc => doc.kind === 'gst'), authorityRequired, p.business_type);
  const kinds = ['pan', 'gst', 'cheque', 'address', 'personal_id', 'authority', 'declaration'].filter(kind => required.includes(kind) || mine.some(doc => doc.kind === kind) || (kind === 'authority' && authorityRequired));
  const canDecide = p.status === 'pending' && OWNER_REVIEW_ROLES.includes(me.role);
  const canApprove = canDecide && !!docs && !docsError && pan && !gstError && required.every(kind => mine.some(doc => doc.kind === kind));
  const assignedAlias = alias?.find(item => item.id === p.alias_id)?.alias;
  const noteId = 'owner-review-note-' + p.id;
  const [imageId, setImageId] = useState(null);
  const images = mine.filter(doc => /\.(?:jpe?g|png|webp|gif|avif|heic|heif|bmp)$/i.test(doc.original_name || doc.path || ''))
    .map(doc => ({ ...doc, label: OWNER_DOCUMENT_LABELS[doc.kind] }));
  const openEvidence = (bucket, path) => {
    const image = images.find(item => item.path === path);
    if (image) setImageId(image.id);
    else openDoc(bucket, path);
  };
  return (
    <article data-notification-ref={p.id} className="owner-review-card owner-review-surface">
      {imageId && images.some(image => image.id === imageId) && <MachineMediaViewer items={images} initialId={imageId} gallery bucket="owner-docs" galleryTitle="Uploaded document images" onClose={() => setImageId(null)} />}
      <header className="owner-review-identity">
        <div><h2 data-no-translate>{p.business_name || t('Business name not provided')}</h2>
          <p className="owner-review-business-kind"><span>{t('Business type')}</span><strong>{t(businessType?.label || p.business_type || 'Business type not provided')}</strong></p>
        </div>
        <span className={`owner-status ${p.status === 'approved' ? 'is-approved' : p.status === 'rejected' ? 'is-missing' : 'is-pending'}`}>{t(p.status === 'approved' ? 'Approved' : p.status === 'rejected' ? 'Rejected' : 'Pending review')}</span>
      </header>
      <OwnerDecisionSummary owner={p} />
      <OwnerApplicationDetails owner={p} assignedAlias={assignedAlias} panValid={pan} gstError={gstError} hasGstDocument={mine.some(doc => doc.kind === 'gst')} />
      {docsError && <div className="field-error" role="alert">{t('Could not load owner documents.')} <button type="button" className="btn small" onClick={reloadDocs}>{t('Retry')}</button></div>}
      {!docs && !docsError && <p className="small" role="status">{t('Loading documents…')}</p>}
      <div className="owner-review-layout">
        <OwnerDocumentChecks key={p.registration_attempts} ownerId={p.id} documents={mine} kinds={kinds} documentsLoading={!docs && !docsError} documentsError={docsError}
          onChecked={checks => setInspected(previous => ({ ...previous, [p.id]: checks }))} onViewed={() => audit(me, 'view_verification_checks', p.id)} onOpen={openEvidence} disabled={decisionBusy} />
        {canDecide && <section className="owner-review-decision" aria-labelledby={'decision-heading-' + p.id}>
          <h3 id={'decision-heading-' + p.id}>{t('Your decision')}</h3>
          <label htmlFor={noteId}>{t('Review note')}</label>
          <textarea id={noteId} maxLength={500} rows={4} disabled={decisionBusy} aria-describedby={noteId + '-help'} placeholder={t('Add a note or explain the correction')}
            value={rej[p.id] || ''} onChange={event => setRej(previous => ({ ...previous, [p.id]: event.target.value }))} />
          <p id={noteId + '-help'} className="owner-decision-help">{t('Required when sending back.')}</p>
          <button type="button" className="btn primary" disabled={decisionBusy || !canApprove} onClick={() => finish(p, true)}>{t('Approve')}</button>
          <button type="button" className="btn" disabled={decisionBusy || !(rej[p.id] || '').trim()} onClick={() => finish(p, false)}>{t('Send back')}</button>
          {decisionBusy && <p role="status">{t('Saving decision…')}</p>}
        </section>}
      </div>
    </article>
  );
}

// ------------------------------------------------------------------ machines
const MACHINE_PROOF_NAMES = { rc: 'Registration certificate', insurance: 'Insurance', invoice: 'Purchase invoice' };
function MachineCard({ m, review, photos, proofs, owners, highlightedRequest, me, setStatus, why, setWhy, whyErr, setWhyErr, busyId, reload, onUploadBusy, photoError, proofError, reloadPhotos, reloadProofs }) {
  const [media, setMedia] = useState(null);
  const thumbnailRoot = useRef(null);
  const ph = (photos || []).filter(p => p.equipment_id === m.id && !p.is_draft);
  const machineProofs = (proofs || []).filter(p => p.equipment_id === m.id && !p.is_draft);
  const pr = m.added_by_admin ? machineProofs.filter((p, index) => machineProofs.findIndex(proof => proof.kind === p.kind) === index) : machineProofs;
  return <article data-notification-ref={m.id} className="machine-review-detail">
    {media && <MachineMediaViewer key={media.gallery ? 'photos' : media.item.id} items={media.gallery ? ph : [media.item]} initialId={media.item.id} gallery={media.gallery} thumbnailRoot={thumbnailRoot} onClose={() => setMedia(null)} />}
    <header className="machine-review-identity">
      <div><h2 data-no-translate>{m.make_model}</h2><p data-no-translate>{who(owners, m.owner_id)}</p><RequestTimestamp value={m.review_submitted_at || m.created_at} label={m.review_submitted_at ? 'Submitted' : 'Machine added'} /></div>
      <div className="machine-review-badges"><Chip kind={statusKind(m.status)}>{m.status === 'pending' ? t('Pending review') : m.status}</Chip>{m.added_by_admin && <Chip kind="orange">{t('Added by RIGR')}</Chip>}</div>
    </header>
    {m.review_note && <p className="machine-review-note"><strong>{t('Review reason:')}</strong> <span data-no-translate>{m.review_note}</span></p>}
    <dl className="machine-review-specs">{[['Monthly rate', fmtMoney(m.monthly_rate) + '/mo'], ['City', m.city], ['Vehicle type', m.type], ['Year', m.year], ['Registration no.', m.reg_number], ['Serial / Chassis No.', m.serial_number]].map(([label,value]) => <div key={label}><dt>{t(label)}</dt><dd data-no-translate>{value || '—'}</dd></div>)}</dl>
    <div className="machine-review-layout"><div className="machine-review-evidence">
      <section className="machine-review-section"><h3>{t('Photos')} {photos ? '(' + ph.length + ')' : ''}</h3>
        {photoError ? <p role="alert">{t('Could not load photos.')} <button type="button" className="btn small" onClick={reloadPhotos}>{t('Retry')}</button></p> : !photos ? <p role="status">{t('Loading photos…')}</p> : ph.length ? <div className="machine-review-photos" ref={thumbnailRoot}>{ph.map(p => <button type="button" key={p.id} data-photo-path={p.path} aria-label={t('Open photo')} onClick={() => setMedia({ gallery: true, item: p })}><Img path={p.path} /></button>)}</div> : <p className="muted">{t('No photos uploaded.')}</p>}
      </section>
      <section className="machine-review-section"><h3>{t('Ownership documents')} {proofs ? '(' + pr.length + ')' : ''}</h3>
        {proofError ? <p role="alert">{t('Could not load ownership documents.')} <button type="button" className="btn small" onClick={reloadProofs}>{t('Retry')}</button></p> : !proofs ? <p role="status">{t('Loading documents…')}</p> : pr.length ? <div className="machine-review-proofs">{pr.map(p => <div key={p.id}><OwnerReviewIcon kind="document" /><span>{t(MACHINE_PROOF_NAMES[p.kind.replace('_pending','')] || p.kind)}{p.kind.endsWith('_pending') && <small>{t('Update pending')}</small>}</span><button type="button" className="btn small" onClick={() => setMedia({ gallery: false, item: { ...p, label: MACHINE_PROOF_NAMES[p.kind.replace('_pending','')] || p.kind } })} aria-label={t('Open') + ' ' + t(MACHINE_PROOF_NAMES[p.kind.replace('_pending','')] || p.kind)}>{t('Open')}<OwnerReviewIcon kind="open" /></button></div>)}</div> : <p className="muted">{t('No ownership documents uploaded.')}</p>}
      {pr.filter((p) => p.kind?.endsWith('_pending')).map((p) => {
        const baseKind = p.kind.replace('_pending', '');
        return <div key={`upd-${p.id}`} className="row between" style={{ gap: '.45rem', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, padding: '.45rem .65rem', alignItems: 'center' }}>
          <span className="small"><strong>{baseKind.toUpperCase()}</strong> update pending</span>
          <div className="row" style={{ gap: '.35rem' }}>
            <button type="button" className="btn primary small" onClick={async () => { await db.from('equipment_proofs').delete({ eq: { equipment_id: m.id, kind: baseKind } }); const [updated] = await db.from('equipment_proofs').update({ kind: baseKind }, { eq: { id: p.id } }); if (!updated) return; await audit(me, 'approve_doc_update', m.id); notify(m.owner_id, 'Your machine document update was approved.'); reload?.(); }}>Approve</button>
            <button type="button" className="btn small" onClick={async () => { const [removed] = await db.from('equipment_proofs').delete({ eq: { id: p.id } }); if (!removed) return; await audit(me, 'reject_doc_update', m.id); notify(m.owner_id, 'Your machine document update was declined.'); reload?.(); }}>Reject</button>
          </div>
        </div>;
      })}

        <details className="machine-review-upload"><summary className="btn small"><span>{t('Add files')}</span><OwnerReviewIcon kind="chevron" /></summary><FileAdder m={m} me={me} onBusy={onUploadBusy} onUploaded={() => {reloadPhotos();reloadProofs();}} /></details>
      </section>
    </div><section className="machine-review-section machine-review-decision"><h3>{t('Your decision')}</h3>
      {review ? <><label htmlFor={'machine-reason-' + m.id}>{t('Review note')}</label><textarea id={'machine-reason-' + m.id} aria-label={t('Reason')} placeholder={t('Reason if sending back')} value={why[m.id] || ''} disabled={busyId === m.id} onChange={e => {setWhy(current => ({...current,[m.id]:e.target.value}));setWhyErr(current => ({...current,[m.id]:''}));}} aria-describedby={'machine-reason-help-' + m.id} /><p className="small muted" id={'machine-reason-help-' + m.id}>{t('Required when sending back.')}</p>
      <button type="button" className="btn primary" disabled={busyId === m.id} onClick={() => setStatus(m, 'live')}>{t('Set live')}</button><button type="button" className="btn" disabled={busyId === m.id} onClick={() => setStatus(m, 'rejected', why[m.id])}>{t('Send back')}</button></> : <>
      <p className="muted">{t('Status')}: {t(m.status)}</p>
      {m.status === 'pending' && m.added_by_admin && <button type="button" className="btn primary" disabled={busyId === m.id} onClick={() => setStatus(m,'live')}>{t('Set live')}</button>}
      {m.status === 'draft' && m.added_by_admin && <button type="button" className="btn" disabled={busyId === m.id} onClick={() => db.from('equipment').update({status:'pending'},{eq:{id:m.id}}).then(reload).catch(e=>alertError(e.message))}>{t('Send to review')}</button>}</>}
      {busyId === m.id && <p role="status">{t('Saving…')}</p>}{whyErr[m.id] && <p className="field-error" role="alert">{whyErr[m.id]}</p>}
    </section></div>
  </article>;
}

export function Machines({ me, highlightedRequest }) {
  const { rows: all, error: machineError, reload } = useAdminQueueRows('equipment');
  const { rows: photos, error: photoError, reload: reloadPhotos } = useRows('equipment_photos');
  const { rows: proofs, error: proofError, reload: reloadProofs } = useRows('equipment_proofs', { order: ['created_at', false] });
  const owners = useOwners();
  const [why, setWhy] = useState({});
  const [whyErr, setWhyErr] = useState({});
  const [busyId, setBusyId] = useState('');
  useLang();
  const [selectedId, setSelectedId] = useState('');
  const machineTools = useAdminQueueTools({rows:all||[],fields:[{key:'city',label:'City',allLabel:'All cities',missingLabel:'City not provided'},{key:'type',label:'Machine type',allLabel:'All machine types',missingLabel:'Machine type not provided'}],getSearch:machine=>[machine.make_model,machine.city,machine.type,machine.reg_number,machine.serial_number,who(owners,machine.owner_id),owners.get(machine.owner_id)?.mobile,owners.get(machine.owner_id)?.contact_mobile],getDate:machine=>machine.review_submitted_at||machine.created_at});
  const {search,setSearch} = machineTools;
  const [machineStatus, setMachineStatus] = useState('pending');
  const [params] = useSearchParams();
  const notificationTarget = params.get('notification_ref');
  const notificationStatus = all?.find(machine => machine.id === notificationTarget)?.status;
  useEffect(() => {
    if (!notificationStatus) return;
    setMachineStatus(notificationStatus);
    machineTools.reset();
  }, [notificationTarget, notificationStatus]);
  const [uploadBusy, setUploadBusy] = useState(false);
  const deciding = useRef(false);
  const lastNotification = useRef('');
  const detailRef = useRef(null);
  const returnButton = useRef(null);
  useEffect(() => { if (highlightedRequest && highlightedRequest !== lastNotification.current) { lastNotification.current = highlightedRequest; setSelectedId(highlightedRequest); } }, [highlightedRequest]);
  useEffect(() => { if (selectedId) detailRef.current?.focus(); }, [selectedId]);
  const [adding, setAdding] = useState(false);
  const [, setToast, toastEl] = useToast();
  const setStatus = async (m, status, reason = null) => {
    if (deciding.current || uploadBusy) return;
    if (status === 'rejected' && !(reason || '').trim()) {
      setWhyErr((e) => ({ ...e, [m.id]: 'Please enter a reason before sending back.' }));
      return;
    }
    setWhyErr((e) => ({ ...e, [m.id]: '' }));
    deciding.current = true;
    setBusyId(m.id);
    try {
      await db.from('equipment').update({ status, reject_reason: reason ? reason.trim() : null, review_note: status === 'live' ? null : m.review_note }, { eq: { id: m.id } });
      await audit(me, `machine_${status}`, m.id);
      notify(m.owner_id, status === 'live' ? 'Your machine is now live.' : 'Your machine needs changes. Please open the app.', 'machine_update', m.id);
      setWhy((w) => { const n = { ...w }; delete n[m.id]; return n; });
      reload();
    } catch (e) {
      setWhyErr((er) => ({ ...er, [m.id]: e.message || 'Could not update machine.' }));
    }
    deciding.current = false;
    setBusyId('');
  };
  if (machineError) return <p role="alert">{t('Could not load machines.')} <button type="button" className="btn small" onClick={reload}>{t('Retry')}</button></p>;
  if (!all) return <Spinner />;

  const selected = all.find(item => item.id === selectedId);
  const statusOptions = [
    ['pending', 'Pending'], ['live', 'Live'], ['rejected', 'Rejected'], ['draft', 'Draft'],
  ].map(([status, label]) => [status, label, all.filter(machine => machine.status === status).length]);
  const statusMachines = all.filter(machine => machine.status === machineStatus);
  const visibleMachines = machineTools.apply(statusMachines);
  const openReview = (machine, button) => { returnButton.current = button; setSelectedId(machine.id); };
  const closeReview = () => {setSelectedId(''); requestAnimationFrame(() => returnButton.current?.isConnected ? returnButton.current.focus() : document.getElementById('machine-search')?.focus());};
  const list = machines => <div className="machine-request-list">{machines.map(machine => {
    const photo = (photos || []).find(p => p.equipment_id === machine.id && !p.is_draft);
    return <article key={machine.id} className="machine-request-row" data-notification-ref={machine.id}>
      <div className="machine-request-thumb">{photo ? <Img path={photo.path} /> : <OwnerReviewIcon kind="document" />}</div>
      <div className="machine-request-summary"><h3 data-no-translate>{machine.make_model}</h3><p data-no-translate>{owners.get(machine.owner_id)?.business_name || t('Owner')}</p><p data-no-translate>{[machine.city,machine.type].filter(Boolean).join(' · ')}</p><RequestTimestamp value={machine.review_submitted_at || machine.created_at} label={machine.review_submitted_at ? 'Submitted' : 'Machine added'} /><Chip kind={statusKind(machine.status)}>{machine.status === 'pending' ? t('Pending review') : machine.status}</Chip>{machine.status === 'rejected' && <p className="machine-list-note is-rejected"><strong>{t('Rejection reason')}</strong>{' '}<span data-no-translate={Boolean(machine.reject_reason || machine.review_note)}>{machine.reject_reason || machine.review_note || t('No reason recorded.')}</span></p>}{machine.status !== 'rejected' && machine.review_note && <p className="machine-list-note">{t('Review reason:')} <span data-no-translate>{machine.review_note}</span></p>}</div>
      <button type="button" className="btn small machine-request-open" onClick={event => openReview(machine,event.currentTarget)} aria-label={t('Review') + ' ' + machine.make_model}>{t('Review')}<OwnerReviewIcon kind="open" /></button>
    </article>;
  })}</div>;
  return <div className="stack machine-requests-workspace">{toastEl}
    {selected ? <><div ref={detailRef} tabIndex={-1} className="machine-review-back"><button type="button" className="btn small" disabled={!!busyId || uploadBusy} onClick={closeReview}><OwnerReviewIcon kind="chevron" />{t('Machine requests')}</button></div>
    <MachineCard key={selected.id} m={selected} review={selected.status === 'pending' && !selected.added_by_admin} photos={photos} proofs={proofs} owners={owners} highlightedRequest={highlightedRequest} me={me} setStatus={setStatus} why={why} setWhy={setWhy} whyErr={whyErr} setWhyErr={setWhyErr} busyId={busyId || (uploadBusy ? selected.id : '')} reload={reload} onUploadBusy={setUploadBusy} photoError={photoError} proofError={proofError} reloadPhotos={reloadPhotos} reloadProofs={reloadProofs} /></> : <>
      <div className="machine-request-toolbar"><h2>{t('Machine requests')}</h2><button type="button" className="btn primary small" onClick={() => setAdding(true)}>{t('+ Add machine')}</button></div>
      <label className="sr" htmlFor="machine-search">{t('Search machines')}</label><input id="machine-search" type="search" placeholder={t('Search machines')} value={search} onChange={e=>setSearch(e.target.value)} />
      <QueueFilters label="Machine status" options={statusOptions} selected={machineStatus} onChange={setMachineStatus} />
      <AdminQueueTools tools={machineTools} hideSearch shown={visibleMachines.length} total={statusMachines.length} />
      {visibleMachines.length ? list(visibleMachines) : <Empty>{t(machineTools.activeCount ? 'No matching machines.' : 'No machines with this status.')}</Empty>}
    </>}
    {adding && <AddMachine me={me} onClose={() => setAdding(false)} onAdded={() => {setAdding(false);reload();setToast('Machine added to the vendor’s account.');}} />}
  </div>;
}

function FileAdder({ m, me, onBusy, onUploaded }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);
  const addPhoto = async (files) => {
    if (!files.length || busy) return;
    setBusy(true);
    try {
      const results = await uploadPhotoPool(files, async (file) => {
        const photo = await prepareMachinePhoto(file);
        const name = photo === file ? file.name.replace(/[^a-zA-Z0-9._-]/g, '_') : 'photo.jpg';
        const path = await db.upload('machine-photos', `${m.owner_id}/${m.id}/${crypto.randomUUID()}-${name}`, photo, { upsert: false, minimumBytes: 1, contentType: photo.type || file.type });
        await db.from('equipment_photos').insert({ equipment_id: m.id, path, original_name: file.name });
      });
      if (results.some(result => result.status === 'fulfilled')) { await audit(me, 'admin_add_photo', m.id); onUploaded?.(); }
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
    } catch (e) { alertError(e.message); }
    finally { setBusy(false); }
  };
  const addProof = async (kind, file) => {
    if (!file || busy) return;
    setBusy(true);
    try {
      const options = machineDocumentOptions(file);
      const path = await db.upload('machine-photos', `${m.owner_id}/${m.id}/proof-${kind}-${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`, file, options);
      await db.from('equipment_proofs').insert({ equipment_id: m.id, kind, path, original_name: file.name });
      onUploaded?.();
    } catch (e) { alertError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div className="adm-mc-files small">
      <label className="btn small">{busy ? '...' : '+ Photos'}<input className="sr" type="file" accept="image/*" multiple disabled={busy} onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; void addPhoto(files); }} /></label>
      {['rc', 'insurance', 'invoice'].map((k) => <label key={k} className="btn small">+ {k.toUpperCase()}<input className="sr" type="file" accept="image/*,application/pdf" disabled={busy} onChange={(e) => { const file = e.target.files[0]; e.target.value = ''; void addProof(k, file); }} /></label>)}
    </div>
  );
}
function AddMachine({ me, onClose, onAdded }) {
  const [submitting, setSubmitting] = useState(false);
  return (
    <Sheet title="Add machine for an owner" className="machine-create-sheet" onClose={onClose} closeDisabled={submitting}>
      <EquipmentForm
        onCancel={onClose}
        onSubmitting={setSubmitting}
        onAdded={onAdded}
        renderOwnerPicker={(ownerId, onSelect, triggerValidation) => <AssignedVendorPicker ownerId={ownerId} onSelect={onSelect} triggerValidation={triggerValidation} />}
        onDraftCreated={(machine) => audit(me, 'admin_add_machine', machine.id)}
      />
    </Sheet>
  );
}

function AssignedVendorPicker({ ownerId, onSelect, triggerValidation }) {
  const [ownerSearch, setOwnerSearch] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef(null);
  const triggerRef = useRef(null);
  const [vendors, setVendors] = useState([]);
  const [vendorLoad, setVendorLoad] = useState('loading');
  const [vendorRetry, setVendorRetry] = useState(0);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const options = [];
        for (let offset = 0; active; offset += 500) {
          const page = await db.rpc('machine_vendor_usernames', { page_offset: offset });
          options.push(...page);
          if (page.length < 500) break;
        }
        if (active) {
          setVendors(options);
          setVendorLoad('ready');
        }
      } catch {
        if (active) setVendorLoad('error');
      }
    };
    load();
    return () => { active = false; };
  }, [vendorRetry]);
  const selectedVendor = vendors.find((vendor) => vendor.id === ownerId);
  const query = ownerSearch.trim().toLowerCase().replace(/^@+/, '');
  const matches = vendors.filter((vendor) => vendor.username.toLowerCase().includes(query));
  useEffect(() => {
    if (!pickerOpen) return;
    const closeOutside = (event) => {
      if (!pickerRef.current?.contains(event.target)) setPickerOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [pickerOpen]);
  return (
    <div ref={pickerRef} className="machine-owner-picker" onKeyDown={(event) => {
      if (event.key === 'Escape' && pickerOpen) {
        event.stopPropagation();
        setPickerOpen(false);
        triggerRef.current?.focus();
      }
    }}>
      <label htmlFor="ao">Assign to vendor</label>
      <button id="ao" ref={triggerRef} type="button" className="machine-owner-trigger" aria-expanded={pickerOpen}
        {...triggerValidation}
        onClick={() => { setOwnerSearch(''); setPickerOpen(!pickerOpen); }}>
        <span>{selectedVendor ? `@${selectedVendor.username}` : 'Select a vendor'}</span>
        <svg className={pickerOpen ? 'machine-owner-chevron is-open' : 'machine-owner-chevron'} viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {pickerOpen && <div className="machine-owner-menu">
        <div className="machine-owner-search-wrap">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
          <input type="search" aria-label="Search by @username" placeholder="Search by @username" autoFocus
            value={ownerSearch} onChange={(event) => setOwnerSearch(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} />
        </div>
        <div className="machine-owner-options" role="group" aria-label="Assigned vendor usernames">
          {vendorLoad === 'loading' ? <p className="machine-owner-empty" role="status">Loading assigned usernames…</p>
            : vendorLoad === 'error' ? <div className="machine-owner-empty" role="alert">
              Could not load assigned usernames. <button type="button" className="btn small" onClick={() => {
                setVendorLoad('loading');
                setVendorRetry((attempt) => attempt + 1);
              }}>Retry</button>
            </div> : matches.length ? matches.map((vendor) => (
            <button key={vendor.id} type="button" className="machine-owner-option" aria-pressed={vendor.id === ownerId}
              onClick={() => {
                onSelect(vendor.id);
                setPickerOpen(false);
                triggerRef.current?.focus();
              }}>@{vendor.username}</button>
          )) : <p className="machine-owner-empty">{vendors.length ? 'No matching usernames.' : 'No vendors with assigned usernames.'}</p>}
        </div>
      </div>}
    </div>

  );
}

// ------------------------------------------------------------------ technician
// 2 business hours = Monday to Saturday, 9:00 to 18:00 (editable here).
export function addBusinessHours(start, hours) {
  const d = new Date(start); let left = hours * 60;
  if (!Number.isFinite(d.getTime())) return d;
  const open = (x) => x.getDay() !== 0 && x.getHours() >= 9 && x.getHours() < 18;
  while (left > 0) { d.setMinutes(d.getMinutes() + 1); if (open(d)) left -= 1; }
  return d;
}

function QueueFilters({ label, options, selected, onChange }) {
  return <div className="admin-service-filters" role="group" aria-label={t(label)}>
    {options.map(([key, title, count]) => <button key={key} type="button" className="btn small" data-filter={key} aria-pressed={selected === key} onClick={() => onChange(key)}>{t(title)}{count != null && <span data-no-translate>{count}</span>}</button>)}
  </div>;
}

function RequestQueue({ title, rows, activeStatuses, renderRequest, loadError, onRetry, error, tools }) {
  useLang();
  const [view, setView] = useState('active');
  const [params] = useSearchParams();
  const target = params.get('notification_ref');
  const active = (rows || []).filter(request => activeStatuses.includes(request.status));
  const history = (rows || []).filter(request => !activeStatuses.includes(request.status));
  const targetView = history.some(request => request.id === target) ? 'history' : active.some(request => request.id === target) ? 'active' : null;
  useEffect(() => { if (targetView) { setView(targetView); tools?.reset(); } }, [target, targetView]);
  const scope = view === 'active' ? active : history;
  const visible = tools ? tools.apply(scope) : scope;
  return <section className="admin-service-queue stack">
    <h1>{t(title)}</h1>
    <QueueFilters label="Request status" selected={view} onChange={setView} options={[[ 'active', 'Active', rows ? active.length : null ], [ 'history', 'History', rows ? history.length : null ]]} />
    {tools && <AdminQueueTools tools={tools} searchLabel={title === 'Technician requests' ? 'Search technician requests' : 'Search operator requests'} shown={visible.length} total={scope.length} loading={!rows&&!loadError} unavailable={!!loadError} />}
    {loadError && <div className="field-error" role="alert">{t('Could not load requests.')} <button type="button" className="btn small" onClick={onRetry}>{t('Retry')}</button></div>}
    {error && <p className="field-error" role="alert">{error}</p>}
    {!rows && !loadError ? <Spinner /> : visible.length ? visible.map(request => renderRequest(request, view === 'history')) : rows && !loadError && <Empty>{t(tools?.activeCount ? 'No requests match these filters.' : view === 'active' ? 'No active requests.' : 'No finished requests yet.')}{tools?.activeCount > 0 && <button type="button" className="btn small" onClick={tools.reset}>{t('Clear filters')}</button>}</Empty>}
  </section>;
}

function RequestMachinePhotos({ equipmentId }) {
  return equipmentId ? <MachinePhotoEvidence key={equipmentId} equipmentId={equipmentId} /> : null;
}

function MachinePhotoEvidence({ equipmentId }) {
  const [visible, setVisible] = useState(false);
  const [initialId, setInitialId] = useState(null);
  const sectionRef = useRef(null);
  const thumbnailRoot = useRef(null);
  useEffect(() => {
    if (!('IntersectionObserver' in window)) { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: '200px' });
    observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, []);
  const { rows, error, reload } = useRows('equipment_photos', { eq: { equipment_id: equipmentId } }, [], visible);
  const images = rows?.filter(photo => photo.equipment_id === equipmentId && !photo.is_draft && photo.path) || [];
  return <section className="admin-service-media" aria-label={t('Machine photos')} ref={sectionRef}>
    <h4>{t('Machine photos')}</h4>
    {error ? <p role="alert">{t('Could not load photos.')} <button type="button" className="btn small" onClick={reload}>{t('Retry')}</button></p> : !rows ? <p className="small muted" role="status">{t('Loading photos…')}</p> : images.length ?
      <div className="machine-review-photos" ref={thumbnailRoot}>
        {images.map((photo, index) => <button key={photo.id} data-photo-path={photo.path} type="button" aria-label={t('Open photo') + ' ' + (index + 1)} onClick={() => setInitialId(photo.id)}><Img path={photo.path} /></button>)}
      </div> : <p className="small muted">{t('No photos uploaded.')}</p>}
    {initialId && images.some(photo => photo.id === initialId) && <MachineMediaViewer items={images} initialId={initialId} gallery thumbnailRoot={thumbnailRoot} onClose={() => setInitialId(null)} />}
  </section>;
}

export function Technician(props) {
  return <TechnicianQueue {...props} {...{ RequestQueue, useOwners, who, audit, notify, addBusinessHours, RequestMachinePhotos }} />;
}

export function Operator(props) {
  return <OperatorQueue {...props} {...{ RequestQueue, useOwners, who, audit, notify, RequestMachinePhotos }} />;
}

export function Parking(props) {
  return <ParkingQueue {...props} {...{ useOwners, who, audit, notify, ParkingLocationForm, ParkingLocationList, RequestMachinePhotos }} />;
}

function ParkingLocationForm({ onSaved }) {
  const [location, setLocation] = useState({ name: '', address: '', map_url: '', slots: 10, max_days: 7 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const change = (field) => (event) => setLocation((current) => ({ ...current, [field]: event.target.value }));

  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    const { name, address, map_url } = Object.fromEntries(
      ['name', 'address', 'map_url'].map((key) => [key, location[key].trim()])
    );
    const slots = Number(location.slots);
    const max_days = Number(location.max_days);
    if (!name || !address || !Number.isInteger(slots) || slots < 1 || !Number.isInteger(max_days) || max_days < 1) {
      setError('Enter a yard name, address, and positive whole numbers for slots and days.');
      return;
    }
    if (map_url && !/^https?:\/\//i.test(map_url)) {
      setError('Enter a map link starting with https:// or http://.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const [saved] = await db.from('parking_locations').insert({ name, address, map_url: map_url || null, slots, max_days, active: true });
      if (!saved?.id) throw new Error('Could not confirm the parking location was saved.');
      setLocation({ ...location, name: '', address: '', map_url: '' });
      onSaved?.();
    } catch (err) {
      setError(err.message || 'Could not save the parking location.');
    } finally {
      setBusy(false);
    }
  };

  return <form onSubmit={save} className="stack">
    <input aria-label="Yard name" placeholder="Yard name" value={location.name} onChange={change('name')} required />
    <input aria-label="Address" placeholder="Address" value={location.address} onChange={change('address')} required />
    <input aria-label="Map link" type="url" placeholder="Map link (optional)" value={location.map_url} onChange={change('map_url')} />
    <div className="grid2">
      <label>Parking slots<input type="number" min={1} max={2147483647} value={location.slots} onChange={change('slots')} required /></label>
      <label>Maximum stay (days)<input type="number" min={1} max={2147483647} value={location.max_days} onChange={change('max_days')} required /></label>
    </div>
    {error && <div className="field-error" role="alert">{error}</div>}
    <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Add yard'}</button>
  </form>;
}

function ParkingLocationList({ rows, error, reload }) {
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');
  const toggle = async (location) => {
    setBusyId(location.id);
    setActionError('');
    try {
      const [saved] = await db.from('parking_locations').update({ active: !location.active }, { eq: { id: location.id } });
      if (!saved?.id) throw new Error('Could not confirm the parking location was updated.');
      await reload();
    } catch (err) {
      setActionError(err.message || 'Could not update the parking location.');
    } finally {
      setBusyId(null);
    }
  };
  return <>
    {(error || actionError) && <div className="field-error" role="alert">{actionError || error}</div>}
    {!rows && !error && <Spinner />}
    {rows?.length === 0 && <p className="small muted">No parking locations yet.</p>}
    {rows?.map((location) => <div key={location.id} className="row between wrap-r">
      <div><strong>{location.name}</strong><div className="small muted">{location.address} · {location.slots} slots · {location.active ? 'Open' : 'Closed'}</div></div>
      <button type="button" className="btn small" disabled={busyId !== null} onClick={() => toggle(location)}>
        {busyId === location.id ? 'Saving…' : location.active ? 'Close yard' : 'Reopen yard'}
      </button>
    </div>)}
  </>;
}

// ------------------------------------------------------------------ flagged chat
const moderationTables = [
  { threads: 'threads', messages: 'messages' },
  ...Object.values(COMMUNITY_TABLES),
].flatMap(({ threads, messages }) => [threads, messages]);

export function useHeldCommunityContent(reviewerId) {
  const reload = useRef(null);
  const [result, setResult] = useState({ rows: null, failed: false });
  useEffect(() => {
    let active = true;
    if (!reviewerId) return;
    let generation = 0;
    let timer = null;
    const refresh = async () => {
      const request = ++generation;
      const results = await Promise.allSettled(moderationTables.map(async (table) => {
        const rows = await loadAdminQueueRows(db, table, { eq: { status: 'held' } });
        return rows.map((row) => ({ ...row, table }));
      }));
      if (!active || request !== generation) return;
      const rows = results.flatMap((entry) => entry.status === 'fulfilled' ? entry.value : []);
      const reviewable = rows.filter((row) => !(row.room_id === 'general' && MACHINE_CHANNELS.includes(row.title) && row.body === `${row.title} discussion` && row.reply_count === 0));
      setResult({ reviewerId, rows: reviewable, failed: results.some((entry) => entry.status === 'rejected') });
    };
    refresh();
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; refresh(); }, 250);
    };
    reload.current = scheduleRefresh;
    const unsubscribe = db.subscribe(moderationTables, scheduleRefresh);
    return () => { active = false; reload.current = null; clearTimeout(timer); unsubscribe(); };
  }, [reviewerId]);
  return { rows: reviewerId && result.reviewerId === reviewerId ? result.rows : null, failed: result.failed, reload: () => reload.current?.() };
}

export function Chat({ me, heldQueue }) {
  useLang();
  const { rows: reports, error: reportsError, reload: reloadReports } = useAdminQueueRows('reports');
  const { rows: allMsgs, error: messagesError } = useAdminQueueRows('messages');
  const { rows: events, error: eventsError, reload: reloadEvents } = useAdminQueueRows('moderation_events', { eq: { verdict: 'block' } });
  const owners = useOwners();
  const [confirm, confirmation] = useConfirm();
  const [view, setView] = useState('reported');
  const [busyAction, setBusyAction] = useState(false);
  const actionLock = useRef(false);
  const [error, setError] = useState('');
  const canDismissReport = ['admin', 'super_admin'].includes(me.role);
  const canDeleteMessage = item => Boolean(item && (canDismissReport || item.author_id === me.id));
  const perform = async (action) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusyAction(true);
    setError('');
    try { await action(); }
    catch (err) { setError(err.message || t('Could not complete this moderation action.')); }
    finally { actionLock.current = false; setBusyAction(false); }
  };
  const approve = (table, item) => perform(async () => {
    if (item.parent_id) {
      const [parent] = await db.from(table).select({ eq: { id: item.parent_id }, limit: 1 });
      if (parent?.status !== 'ok') throw new Error(t('Approve the parent message first.'));
    }
    const [saved] = await db.from(table).update({ status: 'ok' }, { eq: { id: item.id, status: 'held' } });
    if (!saved) throw new Error(t('The message changed. Refresh and try again.'));
    await audit(me, 'approve_held', item.id);
    heldQueue.reload();
  });
  const dismiss = (report) => perform(async () => {
    if (!canDismissReport) return;
    const [removed] = await db.from('reports').delete({ eq: { id: report.id } });
    if (!removed) throw new Error(t('Could not dismiss this report. Refresh and try again.'));
    await reloadReports();
  });
  const remove = (table, item, report) => perform(async () => {
    if (!canDeleteMessage(item) || !await confirm('Delete message?', 'This removes the message from Community.', 'Delete message')) return;
    const [removed] = await db.from(table).delete({ eq: { id: item.id } });
    if (!removed) throw new Error(t('Could not delete this message. Refresh and try again.'));
    await audit(me, 'delete_held', item.id);
    heldQueue.reload();
    if (report) {
      // A legacy report might already be removed by the message foreign key.
      try { if (canDismissReport) await db.from('reports').delete({ eq: { id: report.id } }); }
      finally { await reloadReports(); }
    }
  });
  const visibleRows = view === 'reported' ? reports : view === 'held' ? heldQueue.rows : events;
  const roomLabels = {general:'General community','delhi-ncr':'Delhi NCR','breakdown-support':'Breakdown support','excavator-technical':'Excavator technical'};
  const chatTools = useAdminQueueTools({rows:visibleRows||[],fields:[{key:'room',label:'Community',allLabel:'All communities',missingLabel:'Community not provided'},{key:'kind',label:'Content type',allLabel:'All content types'}],getValue:(item,key)=>key==='room'?(roomLabels[item.room_id] || roomLabels[Object.keys(COMMUNITY_TABLES).find(room=>Object.values(COMMUNITY_TABLES[room]).includes(item.table))] || (['threads','messages'].includes(item.table)?'General community':null)):key==='kind'?(view==='reported'?'Reports':view==='blocked'?'Blocked messages':item.table?.endsWith('threads')?'Posts':'Replies'):item[key],getSearch:item=>[who(owners,item.author_id||allMsgs?.find(message=>message.id===item.message_id)?.author_id),who(owners,item.reporter_id),item.title,item.body,item.message_body,allMsgs?.find(message=>message.id===item.message_id)?.body,item.original_text,item.reason,item.category,...(item.details?.types||[]),item.id]});
  const filteredChat = chatTools.apply(visibleRows||[]);
  const loadError = view === 'reported' ? reportsError : view === 'held' ? heldQueue.failed : eventsError;
  const retry = view === 'reported' ? reloadReports : view === 'held' ? heldQueue.reload : reloadEvents;
  return <section className="admin-service-queue stack">{confirmation}
    <h1>{t('Flagged chat')}</h1>
    <QueueFilters label="Moderation queue" selected={view} onChange={next => { setView(next); setError(''); }}
      options={[[ 'reported', 'Reported', reports?.length ], [ 'held', 'Held', heldQueue.rows?.length ], [ 'blocked', 'Blocked', events?.length ]]} />
    {error && <p className="field-error" role="alert">{error}</p>}
    {loadError && <div className="field-error" role="alert">{t('Some Community records could not be loaded.')} <button type="button" className="btn small" onClick={retry}>{t('Retry')}</button></div>}
    <AdminQueueTools tools={chatTools} searchLabel="Search flagged chat" shown={filteredChat.length} total={visibleRows?.length||0} loading={!visibleRows&&!loadError} unavailable={!!loadError} />
    {view === 'reported' && messagesError && <p className="small muted" role="status">{t('Original messages are unavailable. Saved report text is shown where available.')}</p>}
    {!visibleRows && !loadError ? <Spinner /> : visibleRows && filteredChat.length === 0 && !loadError && <Empty>{t(chatTools.activeCount ? 'No Community records match these filters.' : view === 'reported' ? 'No reports.' : view === 'held' ? 'No messages held for review.' : 'No blocked messages.')}</Empty>}
    {view === 'reported' && filteredChat.map(report => {
      const roomTable = report.room_id && COMMUNITY_TABLES[report.room_id]?.messages;
      const message = roomTable && report.message_id
        ? { id: report.message_id, author_id: report.author_id, body: report.message_body, created_at: report.message_created_at }
        : allMsgs?.find(item => item.id === report.message_id);
      return <article key={report.id} className="admin-service-card admin-moderation-card">
        <header className="admin-service-heading">
          <div><h2 data-no-translate><VendorAuthorLink authorId={message?.author_id || report.author_id}>{who(owners, message?.author_id || report.author_id)}</VendorAuthorLink></h2><RequestTimestamp value={report.created_at} label="Reported" /></div>
          <Chip kind="warn">{t(report.reason === 'blocked_word_feedback' ? 'Blocked word' : 'Reported')}</Chip>
        </header>
        <div className="admin-service-body">
          <p className="admin-moderation-message" data-no-translate>{message?.body || report.message_body || t('(message deleted)')}</p>
          <dl className="admin-service-fields">
            <div><dt>{t('Reported by')}</dt><dd data-no-translate>{who(owners, report.reporter_id)}</dd></div>
            {message?.created_at && <div><dt>{t('Original message')}</dt><dd><RequestTimestamp value={message.created_at} label="Posted" /></dd></div>}
            {report.reason && report.reason !== 'blocked_word_feedback' && <div><dt>{t('Reason')}</dt><dd data-no-translate>{report.reason}</dd></div>}
          </dl>
        </div>
        {(canDismissReport || canDeleteMessage(message)) && <footer className="admin-service-actions">
          {canDismissReport && <button type="button" className="btn" disabled={busyAction} onClick={() => dismiss(report)}>{t('Dismiss report')}</button>}
          {canDeleteMessage(message) && <button type="button" className="btn danger" disabled={busyAction} onClick={() => remove(roomTable || 'messages', message, report)}>{t('Delete message')}</button>}
        </footer>}
      </article>;
    })}
    {view === 'held' && filteredChat.map(item => <article key={item.table + ':' + item.id} className="admin-service-card admin-moderation-card">
      <header className="admin-service-heading"><div><h2 data-no-translate>{item.title || <VendorAuthorLink authorId={item.author_id}>{who(owners, item.author_id)}</VendorAuthorLink>}</h2>
        {item.title && <p className="muted" data-no-translate><VendorAuthorLink authorId={item.author_id}>{who(owners, item.author_id)}</VendorAuthorLink></p>}
        <RequestTimestamp value={item.created_at} label="Posted" /></div><Chip kind="warn">{t('Held for review')}</Chip></header>
      <div className="admin-service-body"><p className="admin-moderation-message" data-no-translate>{item.body}</p></div>
      <footer className="admin-service-actions">
        <button type="button" className="btn primary" disabled={busyAction} onClick={() => approve(item.table, item)}>{t('Approve')}</button>
        {canDeleteMessage(item) && <button type="button" className="btn danger" disabled={busyAction} onClick={() => remove(item.table, item)}>{t('Delete message')}</button>}
      </footer>
    </article>)}
    {view === 'blocked' && filteredChat.map(event => <article key={event.id} className="admin-service-card admin-moderation-card">
      <header className="admin-service-heading"><div><h2 data-no-translate><VendorAuthorLink authorId={event.author_id}>{who(owners, event.author_id)}</VendorAuthorLink></h2><RequestTimestamp value={event.created_at} label="Blocked" /></div>
        <Chip kind="bad">{t('Blocked')}</Chip></header>
      <div className="admin-service-body">
        <div className="admin-service-badges">
          {event.details?.severity && <Chip kind="warn">{t(event.details.severity)}</Chip>}
          {(event.details?.types || [event.category || 'other']).map(type => <Chip key={type}>{t(type.replace(/_/g, ' '))}</Chip>)}
        </div>
        {(event.original_text || event.masked_text) && <p className="admin-moderation-message" data-no-translate>{event.original_text || event.masked_text.replace(/\S/g, '*')}</p>}
      </div>
    </article>)}
  </section>;
}

// ------------------------------------------------------------------ flagged photos
export function Photos({ me }) {
  const { rows } = useRows('equipment_photos', { eq: { flagged: true } });
  const { rows: machines } = useRows('equipment');
  const owners = useOwners();
  if (!rows) return <Spinner />;
  return (
    <div className="stack"><h1 className="feature-heading"><FeatureIcon name="equipment" compact />Flagged photos</h1>
      <p className="small muted">Photos that may show a phone number or contact details. Nude or abusive images are rejected automatically and never appear here.</p>
      {rows.length === 0 ? <Empty /> : rows.map((p) => { const m = machines?.find((x) => x.id === p.equipment_id); return (
        <article key={p.id} className="card stack"><div className="small muted">{m?.make_model} · {who(owners, m?.owner_id)} · {p.flag_reason}</div><div className="photo-grid"><div className="photo"><Img path={p.path} /></div></div>
          <div className="row"><button className="btn primary small" onClick={async () => { await db.from('equipment_photos').update({ flagged: false }, { eq: { id: p.id } }); await audit(me, 'photo_ok', p.id); }}>Looks fine</button>
            <button className="btn small" onClick={async () => { await db.from('equipment_photos').delete({ eq: { id: p.id } }); await audit(me, 'photo_removed', p.id); notify(m.owner_id, 'A photo was removed from your machine. Please add another.'); }}>Remove photo</button></div></article>); })}
    </div>
  );
}

// ------------------------------------------------------------------ expert questions
export function Expert({ me }) {
  const { rows: threads } = useRows('threads', { eq: { kind: 'expert' } });
  const { rows: msgs } = useRows('messages');
  const { rows: all } = useRows('profiles');
  const [text, setText] = useState({}); const [err, setErr] = useState('');
  const isStaffId = (id) => (all || []).some((p) => p.id === id && ['admin', 'expert'].includes(p.role));
  const open = useMemo(() => {
    const ids = new Set((threads || []).map((t) => t.id));
    const inThreads = (msgs || []).filter((m) => ids.has(m.thread_id) && m.status === 'ok');
    return inThreads.filter((m) => !isStaffId(m.author_id) && !inThreads.some((r) => r.parent_id === m.id && isStaffId(r.author_id)));
  }, [threads, msgs, all]); // eslint-disable-line react-hooks/exhaustive-deps
  const reply = async (m) => {
    setErr(''); const body = (text[m.id] || '').trim(); if (!body) return;
    const res = await db.callFn('post', { threadId: m.thread_id, parentId: m.id, text: body, autoTag: m.author_id });
    if (res.ok === false) { setErr('This reply was blocked by the rules (for example it mentions a rate or contact detail).'); return; }
    setText({ ...text, [m.id]: '' });
  };
  const newDay = async () => {
    const old = (threads || []).filter((t) => t.pinned); for (const t of old) await db.from('threads').update({ pinned: false }, { eq: { id: t.id } });
    await db.from('threads').insert({ room_id: 'breakdown-support', author_id: me.id, kind: 'expert', pinned: true, status: 'ok', title: `Ask an expert: ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`, body: 'Post your breakdown question here. A RIGR technician answers the same business day.', reply_count: 0, last_activity: new Date().toISOString() });
  };
  if (!threads || !msgs) return <Spinner />;
  return (
    <div className="stack"><div className="row between wrap-r"><h1 className="feature-heading"><FeatureIcon name="service" compact />Expert questions</h1>{me.role !== 'expert' && <button className="btn" onClick={newDay}>Start today's thread</button>}</div>
      <p className="small muted">Your replies show a “RIGR Expert” badge. Rates and contact details are still blocked.</p>
      {err && <div className="field-error">{err}</div>}
      {open.length === 0 ? <Empty>No unanswered questions.</Empty> : open.map((m) => (
        <article key={m.id} className="card stack"><p data-no-translate>{m.body}</p>
          <textarea aria-label="Your answer" rows={3} maxLength={500} value={text[m.id] || ''} onChange={(e) => setText({ ...text, [m.id]: e.target.value })} />
          <div className="row"><button className="btn primary small" onClick={() => reply(m)}>Reply as RIGR Expert</button></div></article>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ orders and advices
export function Orders({ me }) {
  const { rows } = useRows('orders', { order: ['created_at', false], limit: 50 });
  const { rows: machines } = useRows('equipment');
  const owners = useOwners();
  const [adding, setAdding] = useState(false);
  const upAdvice = async (o, file) => { if (!file) return; const path = await db.upload('owner-docs', `${o.owner_id}/advice/${o.order_no}-${Date.now()}.pdf`, file); await db.from('orders').update({ advice_path: path, advice_original_name: file.name }, { eq: { id: o.id } }); await audit(me, 'upload_advice', o.id); notify(o.owner_id, 'A payment advice is ready to download.', 'order_update', o.id); };
  const upd = async (o, patch) => {
    const [updated] = await db.from('orders').update(patch, { eq: { id: o.id } });
    if (!updated) return;
    if (updated.order_status !== o.order_status) notify(o.owner_id, `Your order is now ${updated.order_status.replace(/_/g, ' ')}.`, 'order_update', o.id);
    if (updated.payment_status !== o.payment_status) notify(o.owner_id, `Your order payment is now ${updated.payment_status}.`, 'order_update', o.id);
  };
  if (!rows) return <Spinner />;
  return (
    <div className="stack"><div className="row between wrap-r"><h1 className="feature-heading"><FeatureIcon name="payment" compact />Orders and advices</h1><button className="btn primary" onClick={() => setAdding(true)}>+ Add order</button></div>
      <p className="small muted">Once the ERPNext link is switched on, orders and advices arrive automatically (ERP reference). Until then, add them here.</p>
      {rows.length === 0 ? <Empty>No orders.</Empty> : rows.map((o) => (
        <article key={o.id} className="card stack">
          <div className="row between"><strong>{o.order_no}</strong><strong>{fmtMoney(o.amount)}</strong></div>
          <div className="small muted">{who(owners, o.owner_id)} · {machines?.find((m) => m.id === o.equipment_id)?.make_model} · {o.site_city} · {fmtDate(o.start_date)} to {fmtDate(o.end_date)}</div>
          <div className="row wrap-r">
            <select aria-label="Order status" value={o.order_status} onChange={(e) => upd(o, { order_status: e.target.value })} style={{ width: 'auto' }}>{['confirmed', 'in_progress', 'completed', 'cancelled'].map((s) => <option key={s}>{s}</option>)}</select>
            <select aria-label="Payment status" value={o.payment_status} onChange={(e) => upd(o, { payment_status: e.target.value })} style={{ width: 'auto' }}><option>pending</option><option>paid</option></select>
            <label className="btn small">{o.advice_path ? 'Replace advice PDF' : 'Upload advice PDF'}<input className="sr" type="file" accept="application/pdf" onChange={(e) => upAdvice(o, e.target.files[0])} /></label>
          </div>
        </article>
      ))}
      {adding && <AddOrder me={me} owners={[...owners.values()].filter((p) => p.role === 'owner' && p.status === 'approved')} machines={machines || []} onClose={() => setAdding(false)} />}
    </div>
  );
}
function AddOrder({ me, owners, machines, onClose }) {
  const [f, setF] = useState({ owner_id: owners[0]?.id || '', equipment_id: '', order_no: '', site_city: '', site_type: '', start_date: '', end_date: '', amount: '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const mine = machines.filter((m) => m.owner_id === f.owner_id);
  const save = async (e) => { e.preventDefault(); if (!f.owner_id || !f.order_no.trim()) { setErr('Choose an owner and enter the order number.'); return; }
    try { const [row] = await db.from('orders').insert({ ...f, equipment_id: f.equipment_id || null, start_date: f.start_date || null, end_date: f.end_date || null, amount: f.amount ? Number(f.amount) : null }); await audit(me, 'add_order', row.id); notify(row.owner_id, 'A new order was added to your account.'); onClose(); } catch (x) { setErr(x.message); } };
  return (
    <Sheet title="Add order" onClose={onClose}>
      <form onSubmit={save} className="stack">
        <div><label htmlFor="oo">Owner</label><select id="oo" value={f.owner_id} onChange={set('owner_id')}>{owners.map((o) => <option key={o.id} value={o.id}>{o.business_name}</option>)}</select></div>
        <div><label htmlFor="om">Machine</label><select id="om" value={f.equipment_id} onChange={set('equipment_id')}><option value="">Not linked</option>{mine.map((m) => <option key={m.id} value={m.id}>{m.make_model}</option>)}</select></div>
        <div className="grid2"><div><label htmlFor="on1">Order no</label><input id="on1" value={f.order_no} onChange={set('order_no')} /></div><div><label htmlFor="oa">Amount (₹)</label><input id="oa" type="number" value={f.amount} onChange={set('amount')} /></div></div>
        <div className="grid2"><div><label htmlFor="oc">Site city</label><input id="oc" value={f.site_city} onChange={set('site_city')} /></div><div><label htmlFor="ost">Site type</label><input id="ost" value={f.site_type} onChange={set('site_type')} placeholder="e.g. Highway" /></div></div>
        <div className="grid2"><div><label htmlFor="os1">From</label><input id="os1" type="date" value={f.start_date} onChange={set('start_date')} /></div><div><label htmlFor="oe">To</label><input id="oe" type="date" value={f.end_date} onChange={set('end_date')} /></div></div>
        <p className="small muted">Do not enter the renter's name anywhere. Owners never see it.</p>
        {err && <div className="field-error">{err}</div>}<button className="btn primary block">Add</button>
      </form>
    </Sheet>
  );
}

// ------------------------------------------------------------------ settings
export function Settings({ me, onlyParking = true }) {
  const { rows: locs, reload: reloadLocations, error: locationError } = useRows('parking_locations');
  const { rows: enq } = useRows('enquiry_weekly', { order: ['week_start', false], limit: 30 });
  const { rows: pool } = useRows('alias_pool');
  const { rows: staff } = useRows('profiles');
  const [need, dlg] = useReverify();
  const { rows: lim } = useRows('app_settings');
  const saveLimit = async (k, v) => { const n = String(Math.max(0, Number(v) || 0)); await db.from('app_settings').delete({ eq: { key: k } }); await db.from('app_settings').insert({ key: k, value: n }); await audit(me, 'set_limit', `${k}=${n}`); };
  const [msg, setMsg] = useState('');
  const [locationMessage, setLocationMessage] = useState('');
  const [e, setE] = useState({ category: EQUIPMENT_TYPES[0], week_start: new Date().toISOString().slice(0, 10), total: '' });

  // Two columns: every word in column A is joined to every word in column B (200 x 200 = 40,000 names).
  // One column: each line is a full name. Names that already exist, taken or not, are skipped, never changed.
  const importCsv = async (file) => {
    if (!file || !(await need())) return;
    const text = await file.text();
    const clean = (v) => String(v || '').replace(/^"|"$/g, '').replace(/[^\p{L}\p{N}]/gu, '');
    const a = new Set(); const b = new Set(); const single = new Set();
    for (const line of text.split(/\r?\n/)) {
      const cells = line.split(',').map(clean);
      if (cells[0]) (cells.length > 1 && cells[1] ? a.add(cells[0]) : single.add(cells[0]));
      if (cells.length > 1 && cells[1]) b.add(cells[1]);
    }
    const wanted = new Set(single);
    for (const x of a) for (const y of b) wanted.add(x + y);
    if (wanted.size > 100000) { setMsg('That would make over 100,000 names. Please upload fewer words.'); return; }
    const have = new Set((await db.from('alias_pool').select({})).map((p) => p.alias.toLowerCase()));
    const rows = []; let skipped = 0;
    for (const n of wanted) { if (n.length < 4 || n.length > 30 || have.has(n.toLowerCase())) { skipped++; continue; } have.add(n.toLowerCase()); rows.push({ alias: n, status: 'free' }); }
    for (let i = 0; i < rows.length; i += 2000) await db.from('alias_pool').insert(rows.slice(i, i + 2000));
    await audit(me, 'import_aliases', `${rows.length}`);
    setMsg(`${a.size && b.size ? `${a.size} x ${b.size} words. ` : ''}Added ${rows.length} new names. Skipped ${skipped} that already exist or are invalid. Names already taken by owners were not touched.`);
  };
  const saveEnq = async (ev) => { ev.preventDefault(); if (e.total === '') return; await db.from('enquiry_weekly').delete({ eq: { category: e.category, week_start: e.week_start } }); await db.from('enquiry_weekly').insert({ category: e.category, week_start: e.week_start, total: Number(e.total) }); await audit(me, 'set_enquiries', e.category); setE({ ...e, total: '' }); };
  const [newAdm, setNewAdm] = useState({ email: '', password: '', mobile: '', role: 'admin' });
  const [admMsg, setAdmMsg] = useState('');
  const addAdmin = async (ev) => {
    ev.preventDefault();
    setAdmMsg('');
    if (!newAdm.email.trim() || newAdm.password.length < 8 || !normMobile(newAdm.mobile)) {
      setAdmMsg('Enter a valid email, mobile number, and at least an 8-character password.');
      return;
    }
    if (!(await need())) return;
    try {
      await db.callFn('create-admin', {
        email: newAdm.email.trim().toLowerCase(),
        password: newAdm.password,
        mobile: newAdm.mobile.trim(),
        role: newAdm.role,
      });
      setNewAdm({ email: '', password: '', mobile: '', role: 'admin' });
      setAdmMsg('Admin account created.');
    } catch (err) {
      setAdmMsg(err.message || 'Could not create admin.');
    }
  };
  const setRole = async (p, role) => { if (!(await need())) return; await db.from('profiles').update({ role }, { eq: { id: p.id } }); await audit(me, `role_${role}`, p.id); };
  return (
    <div className="stack staff-settings-forms">{dlg}{onlyParking && <h1>Settings</h1>}
      {!onlyParking && (
        <section className="card stack staff-settings-section"><h2>Community names</h2><p className="small muted"><strong>{(pool || []).filter((p) => p.status === 'free').length.toLocaleString('en-IN')}</strong> free, {(pool || []).filter((p) => p.status === 'held').length} being held during sign-up, {(pool || []).filter((p) => p.status === 'taken').length} taken for good. A name that an owner has taken can never be given to anyone else, even if that owner stops using the app. Upload a CSV with two columns: every word in column A is joined to every word in column B (like your nicknames sheet). With one column, each line is a full name.</p>
          <label className="btn">Upload names CSV<input className="sr" type="file" accept=".csv,text/csv" onChange={(ev) => importCsv(ev.target.files[0])} /></label>{msg && <div className="alert-ok">{msg}</div>}</section>
      )}
      <section className="card stack staff-settings-section"><h2 className="feature-heading"><FeatureIcon name="parking" compact />Parking locations</h2>
        <ParkingLocationList rows={locs} error={locationError} reload={reloadLocations} />
        <ParkingLocationForm onSaved={() => {
          reloadLocations();
          setLocationMessage('Parking location added to the Free Parking list.');
        }} />
        {locationMessage && <div className="alert-ok" role="status">{locationMessage}</div>}
      </section>
      {!onlyParking && me.role === 'super_admin' && (
        <section className="card stack staff-settings-section"><h2 className="feature-heading"><FeatureIcon name="person" compact />Add Admin / Super Admin</h2><p className="small muted">Create a new Admin or Super Admin account with email, password, and required mobile number.</p>
          <form onSubmit={addAdmin} className="stack" style={{ gap: '.45rem' }}>
            <div className="grid2">
              <input aria-label="Admin email" type="email" placeholder="Admin email" value={newAdm.email} onChange={(x) => setNewAdm({ ...newAdm, email: x.target.value })} required />
              <input aria-label="Admin password" type="password" minLength={8} placeholder="Password (8+ chars)" value={newAdm.password} onChange={(x) => setNewAdm({ ...newAdm, password: x.target.value })} required />
            </div>
            <div className="grid2">
              <input aria-label="Admin mobile" type="tel" inputMode="numeric" placeholder="Mobile number *" value={newAdm.mobile} onChange={(x) => setNewAdm({ ...newAdm, mobile: x.target.value })} required />
              <RoleSelect value={newAdm.role} onChange={(role) => setNewAdm({ ...newAdm, role })} />
            </div>
            <button className="btn small primary">Add Admin</button>
            {admMsg && <div className="small muted">{admMsg}</div>}
          </form>
        </section>
      )}
    </div>
  );
}

function RoleSelect({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const opts = [['admin', 'Admin'], ['super_admin', 'Super Admin']];
  const label = (opts.find(([v]) => v === value) || opts[1])[1];
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" aria-label="New admin role" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '.55rem .85rem', borderRadius: 10, border: `1px solid ${open ? '#f97316' : '#cbd5e1'}`, background: '#fff', color: '#0f172a', fontWeight: 'var(--font-semibold)', fontSize: 'var(--text-label)', cursor: 'pointer', transition: 'border-color .15s ease' }}>
        <span>{label}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform .2s ease' }}><path d="M6 8l4 4 4-4" /></svg>
      </button>
      {open && createPortal(
        <Sheet title="Select role" onClose={() => setOpen(false)}>
          <div className="stack" style={{ gap: '.5rem' }}>
            {opts.map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className={`btn block ${val === value ? 'primary' : ''}`}
                onClick={() => { onChange(val); setOpen(false); }}
              >
                {lbl}
              </button>
            ))}
          </div>
        </Sheet>,
        document.body
      )}
    </div>
  );
}

function EditVendorSheet({ me, profile, documents, onClose, onSaved }) {
  const [f, setF] = useState(() => ({
    business_name: profile.business_name || '',
    mobile: profile.contact_mobile || profile.mobile || '',
    email: String(profile.email || '').toLowerCase(),
    pan: profile.pan || '',
    gstin: profile.gstin || '',
    city: profile.city || CITIES[0],
  }));
  const [files, setFiles] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  const save = async (event) => {
    event.preventDefault();
    setErr('');
    const email = f.email.trim().toLowerCase();
    const mobile = normMobile(f.mobile);
    const pan = f.pan.trim().toUpperCase();
    const gstin = f.gstin.trim().toUpperCase();
    if (!f.business_name.trim()) return setErr('Enter business name.');
    if (!mobile) return setErr('Enter a valid 10-digit Indian mobile number.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr('Enter a valid email address for vendor sign-in.');
    if (!validPan(pan)) return setErr('Enter a valid PAN.');
    if (gstin && validGstin(gstin, pan)) return setErr(validGstin(gstin, pan));
    setBusy('Saving vendor details…');
    try {
      await db.callFn('update-vendor', {
        id: profile.id, business_name: f.business_name.trim(), mobile, email,
        pan, gstin: gstin || null, city: f.city,
      });
      const selected = Object.entries(files).filter(([, file]) => file);
      for (const [kind, file] of selected) {
        setBusy(`Saving ${KYC_LABEL[kind]}…`);
        const { path, contentType } = await createRegistrationDocumentUpload(profile.id, kind, file);
        await db.upload('owner-docs', path, file, { upsert: false, contentType });
        const existing = documents.find((doc) => doc.kind === kind);
        const record = { owner_id: profile.id, kind, path, original_name: file.name };
        if (existing) await db.from('kyc_documents').update(record, { eq: { id: existing.id, owner_id: profile.id } });
        else await db.from('kyc_documents').insert(record);
      }
      await audit(me, 'edit_vendor_details', profile.id);
      onSaved();
    } catch (error) {
      setErr(error.message || 'Could not update the vendor.');
    } finally {
      setBusy('');
    }
  };

  return createPortal(
    <Sheet title="Edit Vendor Registration" closeDisabled={!!busy} onClose={onClose}>
      <form onSubmit={save} className="stack" style={{ gap: '.6rem' }} aria-busy={!!busy}>
        <fieldset disabled={!!busy} className="stack" style={{ border: 0, margin: 0, padding: 0, minWidth: 0, gap: '.6rem' }}>
          <input aria-label="Business name" placeholder="Business name *" value={f.business_name} onChange={(e) => setF({ ...f, business_name: e.target.value })} required />
          <input aria-label="Email" type="email" placeholder="Vendor email address *" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
          <input aria-label="Mobile number" type="tel" inputMode="numeric" placeholder="Mobile number *" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} required />
          <div className="grid2">
            <input aria-label="PAN" placeholder="PAN *" value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} maxLength={10} required />
            <input aria-label="GSTIN" placeholder="GSTIN (optional)" value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} />
          </div>
          <select aria-label="City" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })}>{CITIES.map((city) => <option key={city} value={city}>{city}</option>)}</select>
          <div className="stack" style={{ gap: '.35rem' }}>
            <span className="small muted" style={{ fontWeight: 'var(--font-bold)' }}>KYC Documents</span>
            {Object.entries(KYC_LABEL).map(([kind, label]) => {
              const existing = documents.find((doc) => doc.kind === kind);
              return <label key={kind} className="row between" style={{ fontSize: 'var(--text-label)', fontWeight: 'var(--font-medium)', padding: '.35rem .6rem', border: '1px solid #e2e8f0', borderRadius: 10, cursor: 'pointer' }}>
                <span>{files[kind] ? `✓ ${files[kind].name}` : existing ? `${label} · Replace` : `${label} · Add`}</span>
                <input type="file" accept="image/*,.pdf" className="sr" onChange={(e) => setFiles((current) => ({ ...current, [kind]: e.target.files?.[0] || null }))} />
                <span className="small muted">{existing ? 'Replace' : 'Upload'}</span>
              </label>;
            })}
          </div>
        </fieldset>
        {err && <div className="field-error" role="alert">{err}</div>}
        <button className="btn primary block" disabled={!!busy}>{busy || 'Save Changes'}</button>
      </form>
    </Sheet>, document.body
  );
}

export function Users({ me }) {
  const { rows: fetchedProfiles, reload: reloadProfiles } = useRows('profiles', { order: ['created_at', false], limit: 100 });
  const [removedIds, setRemovedIds] = useState(() => new Set());
  const [removingId, setRemovingId] = useState(null);
  const removalInFlight = useRef(false);
  const profiles = useMemo(() => fetchedProfiles?.filter((person) => !removedIds.has(person.id)), [fetchedProfiles, removedIds]);
  const { rows: docs, reload: reloadDocs } = useRows('kyc_documents', { limit: 200 });
  const profileById = useMemo(() => new Map((profiles || []).map((profile) => [profile.id, profile])), [profiles]);
  const [openDoc, dlg] = useDocumentPreview({ openDirectly: true });
  const [selected, setSelected] = useState(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [roleMenu, setRoleMenu] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [staffFilter, setStaffFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editing, setEditing] = useState(null);
  const [confirm, confirmEl] = useConfirm();

  const changeRole = async (p, nextRole) => {
    if (p.id === me.id && nextRole !== me.role) return;
    const label = nextRole === 'super_admin' ? 'Super Admin' : nextRole === 'admin' ? 'Admin' : 'Vendor';
    const ok = await confirm('Change user role?', `Change ${p.business_name || formatPhoneNumber(p.mobile || p.contact_mobile) || p.email} to ${label}?`, 'Confirm');
    if (!ok) return;
    await db.from('profiles').update({ role: nextRole }, { eq: { id: p.id } });
    await audit(me, `role_${nextRole}`, p.id);
    reloadProfiles();
  };

  if (!profiles) return <Spinner />;
  const groupedProfiles = [...profiles].sort((a, b) => {
    const rank = (p) => ['super_admin', 'admin'].includes(p.role) ? 0 : 1;
    return rank(a) - rank(b);
  });
  const adminCount = groupedProfiles.filter((p) => ['super_admin', 'admin'].includes(p.role)).length;
  const rejectedCount = groupedProfiles.filter((p) => p.status === 'rejected').length;
  const vendorCount = groupedProfiles.filter((p) => !['super_admin', 'admin'].includes(p.role) && p.status !== 'rejected').length;
  const q = searchQuery.trim().toLowerCase();
  const visibleProfiles = groupedProfiles.filter((p) => {
    if (staffFilter === 'admins' && !['super_admin', 'admin'].includes(p.role)) return false;
    if (staffFilter === 'rejected' && p.status !== 'rejected') return false;
    if (staffFilter === 'vendors' && ['super_admin', 'admin'].includes(p.role)) return false;
    if (q) {
      const hay = [p.business_name, p.mobile, p.contact_mobile, p.email, p.city, p.pan, p.gstin]
        .filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q) && ![p.mobile, p.contact_mobile].some(number => matchesPhoneSearch(number, q))) return false;
    }
    return true;
  });

  const removeUser = async (p) => {
    if (removalInFlight.current) return;
    const label = p.business_name || formatPhoneNumber(p.mobile || p.contact_mobile) || p.email || 'User';
    const ok = await confirm('Remove user?', `Permanently remove ${label}? They will be logged out immediately and cannot log in again.`, 'Remove');
    if (!ok) return;
    removalInFlight.current = true;
    setRemovingId(p.id);
    try {
      await db.callFn('remove-user', { user_id: p.id });
      setRemovedIds((current) => new Set([...current, p.id]));
      setSelected(null);
      setMobileDetailOpen(false);
      setRoleMenu(null);
      setEditing((current) => current?.id === p.id ? null : current);
      void reloadProfiles();
      void reloadDocs();
    } catch (e) {
      alertError(e.message || 'Could not remove user.');
    } finally {
      removalInFlight.current = false;
      setRemovingId(null);
    }
  };

  const activeRoleUser = roleMenu ? profiles?.find((p) => p.id === roleMenu) : null;
  const selectedKey = selected && visibleProfiles.some((p, i) => (p.id || `u-${i}`) === selected)
    ? selected
    : (visibleProfiles[0] ? (visibleProfiles[0].id || 'u-0') : null);
  const selectedProfile = selectedKey
    ? visibleProfiles.find((p, i) => (p.id || `u-${i}`) === selectedKey) || null
    : null;

  const selectMember = (rowKey) => {
    setSelected(rowKey);
    setMobileDetailOpen(true);
    reloadProfiles();
    reloadDocs();
  };

  const renderRoleBadge = (p, rowKey) => {
    const curRole = p.role === 'owner' ? 'vendor' : (p.role || 'vendor');
    const roleLabel = curRole === 'super_admin' ? 'Super Admin' : curRole === 'admin' ? 'Admin' : 'Vendor';
    return (
      <button
        type="button"
        className={`staff-role-pill is-${curRole}`}
        aria-expanded={roleMenu === rowKey}
        onClick={(e) => { e.stopPropagation(); setRoleMenu(roleMenu === rowKey ? null : rowKey); }}
      >
        <span>{roleLabel}</span>
        <svg className="staff-role-chevron" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
      </button>
    );
  };

  const renderStatusBadge = (status) => {
    const state = status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'pending';
    const label = state === 'approved' ? 'Approved' : state === 'rejected' ? 'Rejected' : 'Pending';
    return (
      <span className={`staff-status-badge is-${state}`}>
        <span className="staff-status-dot" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  };

  const renderDetailPanel = (p, rowKey) => {
    if (!p) {
      return (
        <aside className="staff-detail-panel is-empty" aria-label="Member details">
          <p className="muted small">Select a member to view contact details, access level, and KYC documents.</p>
        </aside>
      );
    }
    const label = p.business_name || formatPhoneNumber(p.mobile || p.contact_mobile) || p.email || 'User';
    const userDocs = (docs || []).filter((d) => d.owner_id === p.id);
    const isVendor = ['owner', 'vendor'].includes(p.role);
    const registrationAttempts = Number(p.registration_attempts || 0) || (['pending', 'approved', 'rejected'].includes(p.status) && ['owner', 'vendor'].includes(p.role) && !p.created_by ? 1 : 0);
    return (
      <aside className="staff-detail-panel" aria-label={`Details for ${label}`}>
        <div className="staff-detail-head">
          <div className="staff-detail-identity">
            <span className="staff-avatar is-lg" aria-hidden="true">{String(label).slice(0, 2).toUpperCase()}</span>
            <div className="staff-detail-title-wrap">
              <h2>{label}</h2>
              <div className="staff-detail-badges">
                {renderStatusBadge(p.status)}
                {renderRoleBadge(p, rowKey)}
              </div>
            </div>
          </div>
          <button type="button" className="staff-detail-close" onClick={() => setMobileDetailOpen(false)} aria-label="Back to staff list">×</button>
        </div>

        {isVendor && <OwnerApplicationDetails key={p.id} owner={p} panValid={validPan(p.pan)} gstError={p.gstin?.trim() ? validGstin(p.gstin, p.pan || '') : ''} hasGstDocument={userDocs.some(doc => doc.kind === 'gst')} />}
        {(!isVendor || p.created_by || p.reviewed_by) && <dl className="staff-meta-grid">
          {!isVendor && <>
          <div><dt>Mobile</dt><dd className="tabular">{formatPhoneNumber(p.mobile || p.contact_mobile) || '—'}</dd></div>
          <div><dt>City</dt><dd>{p.city || '—'}</dd></div>
          <div className="is-full"><dt>Email</dt><dd>{p.email ? String(p.email).toLowerCase() : '—'}</dd></div>
          <div><dt>PAN</dt><dd className="tabular">{p.pan || '—'}</dd></div>
          <div><dt>GST</dt><dd className="tabular">{p.gstin || '—'}</dd></div>
          <div><dt>Joined</dt><dd className="tabular">{fmtDate(p.created_at)}</dd></div>
          <div><dt>Attempts</dt><dd className="tabular">{registrationAttempts}</dd></div>
          </>}
          {p.created_by && (
            <div className="is-full">
              <dt>Added by RIGR</dt>
              <dd>{profileById.get(p.created_by)?.business_name || profileById.get(p.created_by)?.email || 'Admin'}{profileById.get(p.created_by)?.mobile ? ` · ${formatPhoneNumber(profileById.get(p.created_by).mobile)}` : ''}</dd>
            </div>
          )}
          {p.reviewed_by && (
            <div className="is-full">
              <dt>Reviewed by</dt>
              <dd>{profileById.get(p.reviewed_by)?.business_name || profileById.get(p.reviewed_by)?.email || 'Staff member'}{profileById.get(p.reviewed_by)?.mobile ? ` · ${formatPhoneNumber(profileById.get(p.reviewed_by).mobile)}` : ''}{p.reviewed_at ? ` · ${fmtDate(p.reviewed_at)}` : ''}</dd>
            </div>
          )}
        </dl>}

        {p.status === 'rejected' && (
          <div className="staff-detail-rejection" role="note">
            <strong>{p.rejection_source === 'ai' ? 'AI verification' : p.rejection_source === 'admin' ? 'Admin review' : 'Rejection reason'}:</strong>{' '}
            {p.reject_reason || 'Reason not provided'}
          </div>
        )}

        <div className="staff-detail-docs">
          <h3>KYC Documents</h3>
          <div className="staff-docs-list">
            {Object.entries({ ...KYC_LABEL, personal_id: OWNER_DOCUMENT_LABELS.personal_id }).filter(([kind]) => kind !== 'personal_id' || userDocs.some(doc => doc.kind === kind)).map(([kind, docLabel]) => {
              const doc = userDocs.find((item) => item.kind === kind);
              return (
                <div key={kind} className="staff-document-row">
                  <span className="staff-document-description"><span>{docLabel}</span>{doc?.original_name && <span className="owner-document-filename" data-no-translate>{doc.original_name}</span>}</span>
                  {doc ? (
                    <button type="button" className="btn small staff-doc-view-btn" onClick={() => openDoc('owner-docs', doc.path)}>View</button>
                  ) : (
                    <span className="staff-doc-missing">Missing</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {me.role === 'super_admin' && p.id !== me.id && (
          <div className="staff-detail-actions">
            {['owner', 'vendor'].includes(p.role) && (
              <button type="button" className="btn primary small" onClick={() => setEditing(p)}>Edit vendor</button>
            )}
            <button type="button" className="staff-remove-link" disabled={!!removingId} onClick={() => removeUser(p)}>
              {removingId === p.id ? 'Removing…' : 'Remove'}
            </button>
          </div>
        )}
      </aside>
    );
  };

  return (
    <div className="staff-workspace">
      {confirmEl}{dlg}
      {editing && <EditVendorSheet me={me} profile={editing} documents={(docs || []).filter((doc) => doc.owner_id === editing.id)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reloadProfiles(); reloadDocs(); }} />}
      {activeRoleUser && (
        <Sheet title={`Change role · ${activeRoleUser.business_name || formatPhoneNumber(activeRoleUser.mobile || activeRoleUser.contact_mobile) || activeRoleUser.email || 'User'}`} onClose={() => setRoleMenu(null)}>
          <div className="stack" style={{ gap: '.5rem' }}>
            {[['vendor', 'Vendor'], ['admin', 'Admin'], ['super_admin', 'Super Admin']].map(([val, lbl]) => {
              const cur = activeRoleUser.role === 'owner' ? 'vendor' : (activeRoleUser.role || 'vendor');
              return (
                <button
                  key={val}
                  type="button"
                  className={`btn block ${cur === val ? 'primary' : ''}`}
                  disabled={activeRoleUser.id === me.id && val !== cur}
                  onClick={() => { setRoleMenu(null); if (val !== cur) changeRole(activeRoleUser, val); }}
                >
                  {lbl}
                </button>
              );
            })}
          </div>
        </Sheet>
      )}

      <div className="staff-page-heading">
        <div>
          <h1>{showSettings ? 'Staff Settings' : 'Staff'}</h1>
          {!showSettings && <p className="staff-page-subtitle">Manage admins, vendors, access levels, and KYC records</p>}
        </div>
        {showSettings ? (
          <BackBtn onClick={() => setShowSettings(false)} label="Back to Staff" />
        ) : (
          <button type="button" className="btn small staff-settings-btn" onClick={() => setShowSettings(true)}>
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
            <span>Settings</span>
          </button>
        )}
      </div>

      {showSettings ? (
        <div key="settings" className="tw-node stack staff-settings-wrap"><Settings me={me} onlyParking={false} /></div>
      ) : (
        <>
          <div className="staff-kpi-strip" role="group" aria-label="Filter staff by group">
            {[
              ['all', 'Total Staff', profiles.length],
              ['admins', 'Admins', adminCount],
              ['vendors', 'Vendors', vendorCount],
              ['rejected', 'Rejected', rejectedCount],
            ].map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                className={`staff-kpi-card ${staffFilter === key ? 'is-selected' : ''}`}
                aria-pressed={staffFilter === key}
                onClick={() => { setStaffFilter(key); setMobileDetailOpen(false); }}
              >
                <span className="staff-kpi-label">{label}</span>
                <strong className="staff-kpi-value tabular">{count}</strong>
              </button>
            ))}
          </div>

          <div className={`staff-master-detail ${mobileDetailOpen ? 'is-mobile-detail' : ''}`}>
            <section className="staff-directory-panel" aria-label="Staff directory">
              <div className="staff-toolbar">
                <label className="staff-search-box">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, mobile, email, GST…"
                    aria-label="Search staff members"
                  />
                </label>
                <span className="staff-result-count tabular">{visibleProfiles.length} shown</span>
              </div>

              {visibleProfiles.length === 0 ? (
                <div className="staff-empty-state">
                  <strong>No matching members</strong>
                  <span>{searchQuery ? 'Try clearing your search or choosing another filter.' : 'No members match the selected filter.'}</span>
                  {(searchQuery || staffFilter !== 'all') && (
                    <button type="button" className="btn small" onClick={() => { setSearchQuery(''); setStaffFilter('all'); }}>Reset filters</button>
                  )}
                </div>
              ) : (
                <>
                  {/* Desktop scannable table */}
                  <div className="staff-table-wrap">
                    <table className="staff-table">
                      <thead>
                        <tr>
                          <th>Member</th>
                          <th>Role</th>
                          <th>Status</th>
                          <th>Joined</th>
                          <th className="is-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleProfiles.map((p, idx) => {
                          const rowKey = p.id || `u-${idx}`;
                          const label = p.business_name || formatPhoneNumber(p.mobile || p.contact_mobile) || p.email || 'User';
                          const isSelected = rowKey === selectedKey;
                          const contactLine = [formatPhoneNumber(p.mobile || p.contact_mobile), p.email ? String(p.email).toLowerCase() : ''].filter(Boolean).join(' · ');
                          return (
                            <tr
                              key={rowKey}
                              className={isSelected ? 'is-selected' : ''}
                              onClick={() => selectMember(rowKey)}
                            >
                              <td>
                                <div className="staff-cell-member">
                                  <span className="staff-avatar" aria-hidden="true">{String(label).slice(0, 2).toUpperCase()}</span>
                                  <div className="staff-cell-text">
                                    <strong>{label}</strong>
                                    {contactLine && <span>{contactLine}</span>}
                                  </div>
                                </div>
                              </td>
                              <td>{renderRoleBadge(p, rowKey)}</td>
                              <td>{renderStatusBadge(p.status)}</td>
                              <td className="tabular staff-cell-date">{fmtDate(p.created_at)}</td>
                              <td className="is-right">
                                <button type="button" className="staff-row-view-btn" onClick={(e) => { e.stopPropagation(); selectMember(rowKey); }}>View</button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile unified hairline list */}
                  <div className="staff-mobile-list">
                    {visibleProfiles.map((p, idx) => {
                      const rowKey = p.id || `u-${idx}`;
                      const label = p.business_name || formatPhoneNumber(p.mobile || p.contact_mobile) || p.email || 'User';
                      return (
                        <button
                          key={rowKey}
                          type="button"
                          className="staff-mobile-row"
                          onClick={() => selectMember(rowKey)}
                        >
                          <span className="staff-avatar" aria-hidden="true">{String(label).slice(0, 2).toUpperCase()}</span>
                          <span className="staff-mobile-row-body">
                            <strong>{label}</strong>
                            {(p.mobile || p.contact_mobile) && <span className="staff-mobile-phone tabular">{formatPhoneNumber(p.mobile || p.contact_mobile)}</span>}
                            <span className="staff-mobile-badges">
                              {renderStatusBadge(p.status)}
                              <span className="staff-mobile-role-text">{(p.role === 'owner' ? 'vendor' : (p.role || 'vendor')) === 'super_admin' ? 'Super Admin' : (p.role === 'admin' ? 'Admin' : 'Vendor')}</span>
                            </span>
                          </span>
                          <span className="staff-mobile-chevron" aria-hidden="true">›</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </section>

            <div className="staff-detail-column">
              <button type="button" className="staff-mobile-back" onClick={() => setMobileDetailOpen(false)}>← Back to Staff</button>
              {renderDetailPanel(selectedProfile, selectedKey)}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
