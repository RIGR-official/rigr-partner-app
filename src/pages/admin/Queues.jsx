import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EquipmentForm } from '../Equipment.jsx';
import StaffVendorDocuments from '../../components/StaffVendorDocuments.jsx';
import OwnerApprovalList, { OwnerListIcon } from '../../components/admin/OwnerApprovalList.jsx';
import OwnerDocumentChecks, { OwnerReviewIcon } from '../../components/admin/OwnerDocumentChecks.jsx';
import { requiredStaffVendorDocuments, STAFF_VENDOR_DOCUMENT_LIMIT } from '../../../shared/staffVendorDocuments.js';
import { db } from '../../lib/db.js';
import { useRows } from '../../lib/auth.jsx';
import { prepareMachinePhoto } from '../../lib/machinePhoto.js';
import { uploadPhotoPool } from '../../../shared/photoUploadPool.js';
import { machineDocumentOptions } from '../../../shared/machineDocuments.js';
import { normMobile, validGstin, validPan } from '../../lib/validate.js';
import { EQUIPMENT_TYPES, CITIES } from '../../lib/config.js';
import { DEFAULT_LIMITS } from '../../../shared/health.js';
import { ACTIVE_OPERATOR_STATUSES, ACTIVE_TECHNICIAN_STATUSES, REQUEST_STATUS_LABELS } from '../../../shared/requestStatuses.js';
import { COMMUNITY_TABLES, MACHINE_CHANNELS } from '../../../shared/communityTables.js';
import { BackBtn, Chip, RequestTimestamp, Sheet, Spinner, fmtDate, fmtMoney, statusKind, useConfirm, useToast } from '../../components/ui.jsx';
import { t, useLang } from '../../lib/i18n.js';
import { createRegistrationDocumentUpload, requiredRegistrationDocuments } from '../../../shared/registrationDocuments.js';
import { businessKyc, requiresRepresentativeProof } from '../../../shared/vendorBusinessKyc.js';

const KYC_LABEL = { pan: 'PAN', gst: 'GST certificate', cheque: 'Cancelled cheque', address: 'Address proof' };

const audit = (me, action, target) => db.from('audit_log').insert({ actor_id: me.id, action, target }).catch(() => {});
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
  const dialog = verifyDialog || (preview && <Sheet title="Uploaded document"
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
const useOwners = () => { const { rows } = useRows('profiles'); return useMemo(() => new Map((rows || []).map((p) => [p.id, p])), [rows]); };
const who = (owners, id) => {
  const p = owners.get(id);
  const number = p?.contact_mobile || p?.mobile;
  const phone = normMobile(number) || number;
  return `${p?.business_name || 'Owner'}${phone ? ` (+${String(phone).replace(/^\+/, '')})` : ''}`;
};

// ------------------------------------------------------------------ owners
export function Owners({ me, registrationOnly = false, onRegistrationClose, highlightedRequest, onReviewed }) {
  const { rows, error: ownersError, reload } = useRows('profiles', { eq: { status: 'pending' } });
  const { rows: docs, error: documentsError, reload: reloadDocuments } = useRows('kyc_documents', { limit: 1000 });
  const { rows: alias, error: aliasError, reload: reloadAliases } = useRows('alias_pool', registrationOnly ? { eq: { status: 'free' } } : undefined);
  const [search, setSearch] = useState('');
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
      setSearch(''); setReviewId(highlightedRequest);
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
    if (deciding.current.has(p.id) || (!approve && !reason)) return;
    deciding.current.add(p.id); setDecisionBusy(p.id);
    try {
      if (approve && p.business_type && requiresRepresentativeProof(p.business_type, p.representative_role)) {
        if (!await confirmAuthority('Confirm signing authority', 'Confirm that the uploaded proof authorizes this applicant to act for the business.', 'Continue')) return;
      }
      if (db.mode !== 'demo' && !p.created_by && p.business_type && inspected[p.id] !== null) {
        const attempt = inspected[p.id];
        if (!attempt) return alertError('Open verification checks before deciding.');
        if (approve && !await confirmAuthority('Verify originals', 'Confirm that you checked the original documents, PAN and GST linkage, account ownership and resolved all flagged or missing checks.', 'Approve vendor')) return;
        await db.rpc('finish_vendor_review', { p_owner: p.id, p_attempt: attempt, p_approve: approve,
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
        <h2 ref={listHeading} tabIndex={-1}>{t('Owner approvals')} <span className="owner-count" data-no-translate>{rows?.length ?? '…'}</span></h2>
        <label className="owner-search"><OwnerListIcon kind="search" /><input type="search" aria-label={t('Search owners')} placeholder={t('Search owners')}
          value={search} onChange={event => setSearch(event.target.value)} /></label>
        {['admin', 'super_admin'].includes(me.role) && <button type="button" className="btn primary owner-new-registration"
          onClick={() => { setAddErr(''); setAdding(true); }}>+ {t('New Registration')}</button>}
      </div>}
      {addOk && <div className="alert-ok small" role="status">{addOk}</div>}
      {decisionNotice && <div className="alert-ok small" role="status">{decisionNotice}</div>}
      {registrationSheet}
      {documentsError && !selectedOwner && <div className="owner-data-warning" role="status">{t('Document status is unavailable. Open Review to check this owner.')} <button type="button" className="btn small" onClick={reloadDocuments}>{t('Retry documents')}</button></div>}
      {ownersError && <div className="field-error" role="alert">Could not load pending registrations. <button type="button" className="btn small" onClick={reload}>Retry</button></div>}
      {!selectedOwner && !ownersError && <OwnerApprovalList owners={rows || []} documents={docs} documentsError={documentsError}
        search={search} onSearch={setSearch} onReview={openReview} reviewButtons={reviewButtons} highlightedRequest={highlightedRequest} />}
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
  const required = requiredRegistrationDocuments(hasGstin || mine.some(doc => doc.kind === 'gst'), authorityRequired);
  const kinds = ['pan', 'gst', 'cheque', 'address', 'authority'].filter(kind => required.includes(kind) || mine.some(doc => doc.kind === kind) || (kind === 'authority' && authorityRequired));
  const canApprove = !!docs && !docsError && pan && !gstError && required.every(kind => mine.some(doc => doc.kind === kind));
  const assignedAlias = alias?.find(item => item.id === p.alias_id)?.alias;
  const noteId = 'owner-review-note-' + p.id;
  return (
    <article data-notification-ref={p.id} className="owner-review-card owner-review-surface">
      <header className="owner-review-identity">
        <div><h2 data-no-translate>{p.business_name || t('Name not provided')}</h2>
          <p><span data-no-translate>{p.city || t('Not provided')}</span>{businessType && <> · {t(businessType.label)}</>}</p>
        </div>
        <span className="owner-status is-pending">{t('Pending review')}</span>
      </header>
      <dl className="owner-identity-values">
        <div><dt>{t('Applicant')}</dt><dd data-no-translate>{p.representative_name || t('Not provided')}</dd></div>
        <div><dt>{t('PAN')}</dt><dd><span data-no-translate>{p.pan || t('Not provided')}</span><span className={`owner-status ${pan ? 'is-neutral' : 'is-missing'}`}>{t(pan ? 'Format valid' : 'Check PAN format')}</span></dd></div>
        <div><dt>{t('GST')}</dt><dd><span data-no-translate>{p.gstin || t(mine.some(doc => doc.kind === 'gst') ? 'Not provided' : 'Not registered')}</span>{hasGstin && <span className={`owner-status ${gstError ? 'is-missing' : 'is-neutral'}`}>{t(gstError ? 'Check GST details' : 'Format valid')}</span>}</dd></div>
      </dl>
      {gstError && <p className="owner-format-warning" role="status">{gstError}</p>}
      <details className="owner-contact-details"><summary>{t('Contact and applicant details')}<OwnerReviewIcon kind="chevron" /></summary>
        <dl className="owner-read-values">
          <div><dt>{t('Phone')}</dt><dd data-no-translate>{p.mobile || p.contact_mobile || t('Not provided')}</dd></div>
          <div><dt>{t('Community name')}</dt><dd data-no-translate>{assignedAlias || t(p.alias_id ? 'Unavailable' : 'Not assigned')}</dd></div>
          {p.email && <div><dt>{t('Email')}</dt><dd data-no-translate>{p.email}</dd></div>}
          {businessType && <div><dt>{t('Applicant role')}</dt><dd>{t(p.representative_role === 'principal' ? businessType.role : 'Authorized representative')}</dd></div>}
        </dl>
      </details>
      {docsError && <div className="field-error" role="alert">{t('Could not load owner documents.')} <button type="button" className="btn small" onClick={reloadDocs}>{t('Retry')}</button></div>}
      {!docs && !docsError && <p className="small" role="status">{t('Loading documents…')}</p>}
      <div className="owner-review-layout">
        <OwnerDocumentChecks key={p.registration_attempts} ownerId={p.id} documents={mine} kinds={kinds} documentsLoading={!docs && !docsError} documentsError={docsError}
          onChecked={id => setInspected(previous => ({ ...previous, [p.id]: id }))} onViewed={() => audit(me, 'view_verification_checks', p.id)} onOpen={openDoc} disabled={decisionBusy} />
        <section className="owner-review-decision" aria-labelledby={'decision-heading-' + p.id}>
          <h3 id={'decision-heading-' + p.id}>{t('Your decision')}</h3>
          <label htmlFor={noteId}>{t('Review note')}</label>
          <textarea id={noteId} maxLength={500} rows={4} disabled={decisionBusy} aria-describedby={noteId + '-help'} placeholder={t('Add a note or explain the correction')}
            value={rej[p.id] || ''} onChange={event => setRej(previous => ({ ...previous, [p.id]: event.target.value }))} />
          <p id={noteId + '-help'} className="owner-decision-help">{t('Required when sending back.')}</p>
          <button type="button" className="btn primary" disabled={decisionBusy || !canApprove} onClick={() => finish(p, true)}>{t('Approve')}</button>
          <button type="button" className="btn" disabled={decisionBusy || !(rej[p.id] || '').trim()} onClick={() => finish(p, false)}>{t('Send back')}</button>
          {decisionBusy && <p role="status">{t('Saving decision…')}</p>}
        </section>
      </div>
    </article>
  );
}

// ------------------------------------------------------------------ machines
function MachineCard({ m, review, photos, proofs, owners, highlightedRequest, openDoc, me, setStatus, why, setWhy, whyErr, setWhyErr, busyId, reload }) {
  const ph = (photos || []).filter((p) => p.equipment_id === m.id);
  const machineProofs = (proofs || []).filter((p) => p.equipment_id === m.id);
  const pr = m.added_by_admin ? machineProofs.filter((p, index) => machineProofs.findIndex((proof) => proof.kind === p.kind) === index) : machineProofs;
  return (
    <article data-notification-ref={m.id} className={`card adm-mc-card st-${m.status || 'draft'} ${highlightedRequest === m.id ? 'notification-highlight' : ''}`}>
      <div className="adm-mc-head">
        <div className="adm-mc-title">
          {highlightedRequest === m.id && <span className="notification-highlight-label">New machine</span>}
          <strong>{m.make_model}</strong>
          <div className="adm-mc-owner">{who(owners, m.owner_id)}</div>
          <RequestTimestamp value={m.review_submitted_at || m.created_at} label={m.review_submitted_at ? 'Submitted' : 'Machine added'} />
          {m.review_note && <div className="adm-mc-review-note"><strong>Review reason:</strong> {m.review_note}</div>}
          <div className="row wrap-r" style={{ gap: '.35rem', marginTop: '.3rem' }}><span className="adm-mc-tag">{m.type}</span><span className="adm-mc-tag">{m.city}</span></div>
        </div>
        <div className="row wrap-r" style={{ gap: '.35rem' }}><Chip kind={statusKind(m.status)}>{m.status}</Chip>{m.added_by_admin && <Chip kind="orange">Added by RIGR</Chip>}</div>
      </div>
      <div className="adm-mc-specs">
        <div className="adm-mc-spec"><span>Monthly Rate</span><strong>{fmtMoney(m.monthly_rate)}/mo</strong></div>
        <div className="adm-mc-spec"><span>Year</span><strong>{m.year || '-'}</strong></div>
        <div className="adm-mc-spec"><span>Reg No.</span><strong>{m.reg_number || '-'}</strong></div>
        <div className="adm-mc-spec"><span>Serial No.</span><strong>{m.serial_number || '-'}</strong></div>
      </div>
      {ph.length > 0 && <div className="photo-grid">{ph.map((p) => <div key={p.id} className="photo"><Img path={p.path} /></div>)}</div>}
      {pr.length > 0 && <div className="row wrap-r" style={{ gap: '.4rem' }}>{pr.map((p) => <button type="button" key={p.id} title="View uploaded document" className="btn small" onClick={() => openDoc('machine-photos', p.path)}>{p.kind.replace('_pending', ' (pending)').toUpperCase()}</button>)}</div>}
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
      <div className="adm-mc-footer">
        <FileAdder m={m} me={me} />
          {(review || m.status === 'live' || (m.status === 'draft' && m.added_by_admin) || (m.status === 'pending' && m.added_by_admin)) && <div className="stack adm-mc-actions" style={{ gap: '.45rem' }}>
          <div className="row wrap-r" style={{ gap: '.45rem' }}>
              {review && <>
              <button type="button" className="btn primary small" disabled={busyId === m.id} onClick={() => setStatus(m, 'live')}>Set live</button>
              <input aria-label="Reason" placeholder="Reason if sending back" value={why[m.id] || ''} onChange={(e) => { setWhy((current) => ({ ...current, [m.id]: e.target.value })); if (whyErr[m.id]) setWhyErr((current) => ({ ...current, [m.id]: '' })); }} style={{ flex: 1, minWidth: 150, minHeight: 40 }} />
              <button type="button" className="btn danger small" disabled={busyId === m.id} onClick={() => setStatus(m, 'rejected', why[m.id])}>Send back</button>
            </>}
              {!review && m.status === 'pending' && m.added_by_admin && <button type="button" className="btn primary small" disabled={busyId === m.id} onClick={() => setStatus(m, 'live')}>Set live</button>}
            {m.status === 'draft' && m.added_by_admin && <button type="button" className="btn small" disabled={busyId === m.id} onClick={() => db.from('equipment').update({ status: 'pending' }, { eq: { id: m.id } }).then(reload).catch((e) => alertError(e.message))}>Send to review</button>}
          </div>
          {whyErr[m.id] && <div className="field-error small" role="alert">{whyErr[m.id]}</div>}
        </div>}
      </div>
    </article>
  );
}

export function Machines({ me, highlightedRequest }) {
  const { rows: all, reload } = useRows('equipment', { order: ['created_at', false] });
  const { rows: photos } = useRows('equipment_photos');
  const { rows: proofs } = useRows('equipment_proofs', { order: ['created_at', false] });
  const owners = useOwners();
  const [openDoc, dlg] = useDocumentPreview({ openDirectly: true });
  const [why, setWhy] = useState({});
  const [whyErr, setWhyErr] = useState({});
  const [busyId, setBusyId] = useState('');
  const [adding, setAdding] = useState(false);
  const [, setToast, toastEl] = useToast();
  // Admin-created machines are approved by RIGR at creation time and never
  // belong in the owner approval queue. The migration below repairs any
  // older rows that were left pending by an interrupted/legacy flow.
  const pending = (all || []).filter((m) => m.status === 'pending' && !m.added_by_admin);
  const setStatus = async (m, status, reason = null) => {
    if (status === 'rejected' && !(reason || '').trim()) {
      setWhyErr((e) => ({ ...e, [m.id]: 'Please enter a reason before sending back.' }));
      return;
    }
    setWhyErr((e) => ({ ...e, [m.id]: '' }));
    setBusyId(m.id);
    try {
      await db.from('equipment').update({ status, reject_reason: reason ? reason.trim() : null, review_note: status === 'live' ? null : m.review_note }, { eq: { id: m.id } });
      await audit(me, `machine_${status}`, m.id);
      notify(m.owner_id, status === 'live' ? 'Your machine is now live.' : 'Your machine needs changes. Please open the app.');
      setWhy((w) => { const n = { ...w }; delete n[m.id]; return n; });
      reload();
    } catch (e) {
      setWhyErr((er) => ({ ...er, [m.id]: e.message || 'Could not update machine.' }));
    }
    setBusyId('');
  };
  if (!all) return <Spinner />;
  const Card = ({ m, review }) => {
    const ph = (photos || []).filter((p) => p.equipment_id === m.id);
    const machineProofs = (proofs || []).filter((p) => p.equipment_id === m.id);
    const pr = m.added_by_admin ? machineProofs.filter((p, index) => machineProofs.findIndex((proof) => proof.kind === p.kind) === index) : machineProofs;
    return (
      <article data-notification-ref={m.id} className={`card adm-mc-card st-${m.status || 'draft'} ${highlightedRequest === m.id ? 'notification-highlight' : ''}`}>
        <div className="adm-mc-head">
          <div className="adm-mc-title">
            {highlightedRequest === m.id && <span className="notification-highlight-label">New machine</span>}
            <strong>{m.make_model}</strong>
            <div className="adm-mc-owner">{who(owners, m.owner_id)}</div>
            <RequestTimestamp value={m.review_submitted_at || m.created_at} label={m.review_submitted_at ? 'Submitted' : 'Machine added'} />
            {m.review_note && <div className="adm-mc-review-note"><strong>Review reason:</strong> {m.review_note}</div>}
            <div className="row wrap-r" style={{ gap: '.35rem', marginTop: '.3rem' }}>
              <span className="adm-mc-tag">{m.type}</span>
              <span className="adm-mc-tag">{m.city}</span>
            </div>
          </div>
          <div className="row wrap-r" style={{ gap: '.35rem' }}>
            <Chip kind={statusKind(m.status)}>{m.status}</Chip>
            {m.added_by_admin && <Chip kind="orange">Added by RIGR</Chip>}
          </div>
        </div>

        <div className="adm-mc-specs">
          <div className="adm-mc-spec">
            <span>Monthly Rate</span>
            <strong>{fmtMoney(m.monthly_rate)}/mo</strong>
          </div>
          <div className="adm-mc-spec">
            <span>Year</span>
            <strong>{m.year || '-'}</strong>
          </div>
          <div className="adm-mc-spec">
            <span>Reg No.</span>
            <strong>{m.reg_number || '-'}</strong>
          </div>
          <div className="adm-mc-spec">
            <span>Serial No.</span>
            <strong>{m.serial_number || '-'}</strong>
          </div>
        </div>

        {ph.length > 0 && <div className="photo-grid">{ph.map((p) => <div key={p.id} className="photo"><Img path={p.path} /></div>)}</div>}
        {pr.length > 0 && <div className="row wrap-r" style={{ gap: '.4rem' }}>{pr.map((p) => <button type="button" key={p.id} title="View uploaded document" className="btn small" onClick={() => openDoc('machine-photos', p.path)}>{p.kind.replace('_pending', ' (pending)').toUpperCase()}</button>)}</div>}
        {pr.filter((p) => p.kind?.endsWith('_pending')).map((p) => {
          const baseKind = p.kind.replace('_pending', '');
          return (
            <div key={`upd-${p.id}`} className="row between" style={{ gap: '.45rem', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, padding: '.45rem .65rem', alignItems: 'center' }}>
              <span className="small"><strong>{baseKind.toUpperCase()}</strong> update pending</span>
              <div className="row" style={{ gap: '.35rem' }}>
                <button type="button" className="btn primary small" onClick={async () => { await db.from('equipment_proofs').delete({ eq: { equipment_id: m.id, kind: baseKind } }); const [updated] = await db.from('equipment_proofs').update({ kind: baseKind }, { eq: { id: p.id } }); if (!updated) return; await audit(me, 'approve_doc_update', m.id); notify(m.owner_id, 'Your machine document update was approved.'); reload?.(); }}>Approve</button>
                <button type="button" className="btn small" onClick={async () => { const [removed] = await db.from('equipment_proofs').delete({ eq: { id: p.id } }); if (!removed) return; await audit(me, 'reject_doc_update', m.id); notify(m.owner_id, 'Your machine document update was declined.'); reload?.(); }}>Reject</button>
              </div>
            </div>
          );
        })}

        <div className="adm-mc-footer">
          <FileAdder m={m} me={me} />
          {(review || m.status === 'live' || (m.status === 'draft' && m.added_by_admin)) && (
            <div className="stack adm-mc-actions" style={{ gap: '.45rem' }}>
              <div className="row wrap-r" style={{ gap: '.45rem' }}>
                {review && (
                  <>
                    <button type="button" className="btn primary small" disabled={busyId === m.id} onClick={() => setStatus(m, 'live')}>Set live</button>
                    <input
                      aria-label="Reason"
                      placeholder="Reason if sending back"
                      value={why[m.id] || ''}
                      onChange={(e) => { setWhy({ ...why, [m.id]: e.target.value }); if (whyErr[m.id]) setWhyErr({ ...whyErr, [m.id]: '' }); }}
                      style={{ flex: 1, minWidth: 150, minHeight: 40 }}
                    />
                    <button type="button" className="btn danger small" disabled={busyId === m.id} onClick={() => setStatus(m, 'rejected', why[m.id])}>Send back</button>
                  </>
                )}
                {m.status === 'draft' && m.added_by_admin && <button type="button" className="btn small" disabled={busyId === m.id} onClick={() => db.from('equipment').update({ status: 'pending' }, { eq: { id: m.id } }).then(reload).catch((e) => alertError(e.message))}>Send to review</button>}
              </div>
              {whyErr[m.id] && <div className="field-error small" role="alert">{whyErr[m.id]}</div>}
            </div>
          )}
        </div>
      </article>
    );
  };
  return (
    <div className="stack">{dlg}{toastEl}
      <div className="row between wrap-r" style={{ gap: '.5rem' }}>
        <h1 style={{ margin: 0 }}>Machine requests</h1>
        <button className="btn primary small" onClick={() => setAdding(true)}>+ Add machine for an owner</button>
      </div>
      {pending.length === 0 ? <Empty /> : pending.map((m) => <MachineCard key={m.id} m={m} review photos={photos} proofs={proofs} owners={owners} highlightedRequest={highlightedRequest} openDoc={openDoc} me={me} setStatus={setStatus} why={why} setWhy={setWhy} whyErr={whyErr} setWhyErr={setWhyErr} busyId={busyId} reload={reload} />)}
      <h2>Other machines</h2>
      {(all || []).filter((m) => m.status !== 'pending' || m.added_by_admin).slice(0, 20).map((m) => <MachineCard key={m.id} m={m} photos={photos} proofs={proofs} owners={owners} highlightedRequest={highlightedRequest} openDoc={openDoc} me={me} setStatus={setStatus} why={why} setWhy={setWhy} whyErr={whyErr} setWhyErr={setWhyErr} busyId={busyId} reload={reload} />)}
      {adding && <AddMachine me={me} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); reload(); setToast('Machine added to the vendor’s account.'); }} />}
    </div>
  );
}
function FileAdder({ m, me }) {
  const [busy, setBusy] = useState(false);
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
      if (results.some(result => result.status === 'fulfilled')) await audit(me, 'admin_add_photo', m.id);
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
        renderOwnerPicker={(ownerId, onSelect) => <AssignedVendorPicker ownerId={ownerId} onSelect={onSelect} />}
        onDraftCreated={(machine) => audit(me, 'admin_add_machine', machine.id)}
      />
    </Sheet>
  );
}

function AssignedVendorPicker({ ownerId, onSelect }) {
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
  const open = (x) => x.getDay() !== 0 && x.getHours() >= 9 && x.getHours() < 18;
  while (left > 0) { d.setMinutes(d.getMinutes() + 1); if (open(d)) left -= 1; }
  return d;
}

function RequestQueue({ title, rows, activeStatuses, renderRequest, error }) {
  useLang();
  const active = rows.filter((request) => activeStatuses.includes(request.status));
  const history = rows.filter((request) => !activeStatuses.includes(request.status));
  return <div className="stack">
    <h1>{t(title)}</h1>
    {error && <div className="field-error" role="alert">{error}</div>}
    {active.length ? active.map((request) => renderRequest(request, false)) : <Empty />}
    <h2>{t('History')}</h2>
    {history.length ? history.map((request) => renderRequest(request, true)) : <Empty>{t('No finished requests yet.')}</Empty>}
  </div>;
}

export function Technician({ me, highlightedRequest }) {
  const { rows, reload } = useRows('technician_requests', { order: ['created_at', false] });
  const { rows: machines } = useRows('equipment');
  const owners = useOwners();
  const [names, setNames] = useState({});
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const set = async (r, status, extra = {}) => {
    if (busy) return;
    setBusy(r.id); setError('');
    try {
      const [updated] = await db.from('technician_requests').update({ status, ...extra }, { eq: { id: r.id, status: r.status } });
      await reload();
      if (!updated) throw new Error('The request changed. Check its current status.');
      await audit(me, `tech_${status}`, r.id);
      notify(r.owner_id, {
        assigned: 'A RIGR technician is assigned to your request.',
        visited: 'Your RIGR technician visit was marked complete.',
        declined: 'Your technician request was declined.',
      }[status] || 'Your technician request was updated.');
    } catch (err) { setError(err.message); }
    finally { setBusy(null); }
  };
  if (!rows) return <Spinner />;
  return (
    <RequestQueue title="Technician requests" rows={rows} activeStatuses={ACTIVE_TECHNICIAN_STATUSES} error={error}
      renderRequest={(r, readOnly) => {
        const ack = addBusinessHours(r.created_at, 2); const visit = new Date(new Date(r.created_at).getTime() + 48 * 3600e3);
        const late = r.status === 'requested' ? ack < new Date() : visit < new Date() && r.status !== 'visited';
        return (
          <article data-notification-ref={r.id} key={r.id} className={`card stack ${highlightedRequest === r.id ? 'notification-highlight' : ''}`}>
            {highlightedRequest === r.id && <span className="notification-highlight-label">New technician request</span>}
            <div className="row between wrap-r"><strong>{machines?.find((m) => m.id === r.equipment_id)?.make_model || 'Machine'}</strong><div className="row"><Chip kind={r.urgency === 'breakdown' ? 'bad' : 'warn'}>{r.urgency}</Chip><Chip kind={r.status === 'visited' ? 'ok' : r.status === 'declined' ? 'bad' : ''}>{REQUEST_STATUS_LABELS[r.status] || r.status}</Chip></div></div>
            <div className="small muted">{who(owners, r.owner_id)} · {r.city} · {r.problem_type}</div>
            <RequestTimestamp value={r.created_at} />
            {r.details && <p>{r.details}</p>}
            {r.preferred_time && <div className="small">Preferred time: {r.preferred_time}</div>}
            {readOnly && r.technician_name && <div className="small">Technician: {r.technician_name}</div>}
            <div className="small">Acknowledge by {ack.toLocaleString('en-IN')} · Visit by {visit.toLocaleString('en-IN')} {!readOnly && late && <Chip kind="bad">Overdue</Chip>}</div>
            {!readOnly && <div className="row wrap-r">
              <input aria-label="Technician name" placeholder="Technician name" value={names[r.id] ?? r.technician_name ?? ''} onChange={(e) => setNames({ ...names, [r.id]: e.target.value })} style={{ maxWidth: 200 }} />
              <button className="btn small" disabled={!!busy || !(names[r.id] ?? r.technician_name)} onClick={() => set(r, 'assigned', { technician_name: names[r.id] ?? r.technician_name })}>Assign</button>
              <button className="btn small" disabled={!!busy} onClick={() => set(r, 'visited')}>Visited</button><button className="btn small" disabled={!!busy} onClick={() => set(r, 'declined')}>Decline</button>
            </div>}
          </article>
        );
      }} />
  );
}

// ------------------------------------------------------------------ operator
export function Operator({ me, highlightedRequest }) {
  const { rows, reload } = useRows('operator_requests', { order: ['created_at', false] });
  const { rows: machines } = useRows('equipment');
  const owners = useOwners();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const set = async (r, status) => {
    if (busy) return;
    setBusy(r.id); setError('');
    try {
      const [updated] = await db.from('operator_requests').update({ status }, { eq: { id: r.id, status: r.status } });
      await reload();
      if (!updated) throw new Error('The request changed. Check its current status.');
      await audit(me, `operator_${status}`, r.id);
      notify(r.owner_id, {
        matching: 'RIGR is matching an operator to your request.',
        provided: 'RIGR has found an operator for you. We will share the details with you.',
        declined: 'Your operator request was declined.',
      }[status] || 'Your operator request was updated.');
      if (status === 'provided' && r.show_success && !r.success_posted) {
        const m = machines?.find((x) => x.id === r.equipment_id);
        // Success story: no name, no community name, no salary, no city.
        await db.from('threads').insert({ room_id: 'general', author_id: null, kind: 'success', pinned: false, status: 'ok', title: `Operator found for a ${m?.type || 'machine'}`, body: `An owner asked RIGR for a ${m?.type || 'machine'} operator, and RIGR connected them. Need one too? Request an operator from your Equipment tab.`, reply_count: 0, last_activity: new Date().toISOString() });
        await db.from('operator_requests').update({ success_posted: true }, { eq: { id: r.id } });
      }
    } catch (err) { setError(err.message); }
    finally { setBusy(null); }
  };
  if (!rows) return <Spinner />;
  return (
    <RequestQueue title="Operator requests" rows={rows} activeStatuses={ACTIVE_OPERATOR_STATUSES} error={error}
      renderRequest={(r, readOnly) => (
        <article data-notification-ref={r.id} key={r.id} className={`card stack ${highlightedRequest === r.id ? 'notification-highlight' : ''}`}>
          {highlightedRequest === r.id && <span className="notification-highlight-label">New operator request</span>}
          <div className="row between wrap-r"><strong>{machines?.find((m) => m.id === r.equipment_id)?.make_model || 'Machine'}</strong><Chip kind={r.status === 'provided' ? 'ok' : r.status === 'declined' ? 'bad' : ''}>{REQUEST_STATUS_LABELS[r.status] || r.status}</Chip></div>
          <div className="small muted">{who(owners, r.owner_id)} · {r.city} · {r.skill} · Operators: {r.operator_count ?? 1} · {r.shift} shift · {r.duration} · {r.language}{r.start_date ? ` · from ${fmtDate(r.start_date)}` : ''}</div>
          <RequestTimestamp value={r.created_at} />
          {r.notes && <p>{r.notes}</p>}
          <div className="small">{r.show_success ? 'Owner agreed to a success story.' : 'No success story.'}</div>
          {!readOnly && <div className="row wrap-r"><button className="btn small" disabled={!!busy} onClick={() => set(r, 'matching')}>Being matched</button><button className="btn small primary" disabled={!!busy} onClick={() => set(r, 'provided')}>Operator provided</button><button className="btn small" disabled={!!busy} onClick={() => set(r, 'declined')}>Decline</button></div>}
        </article>
      )} />
  );
}

// ------------------------------------------------------------------ parking
export function Parking({ me, highlightedRequest }) {
  const { rows } = useRows('parking_requests', { eq: { status: 'requested' } });
  const { rows: assigned } = useRows('parking_requests', { eq: { status: 'approved' }, order: ['created_at', false] });
  const { rows: locs, reload: reloadLocations, error: locationError } = useRows('parking_locations');
  const { rows: machines } = useRows('equipment');
  const owners = useOwners();
  const [note, setNote] = useState({});
  const [showAddLocation, setShowAddLocation] = useState(false);
  const [, setToast, toastEl] = useToast();
  const set = async (r, status) => { await db.from('parking_requests').update({ status, admin_note: note[r.id] || null, ...(status === 'approved' ? { assigned_at: new Date().toISOString() } : {}) }, { eq: { id: r.id } }); await audit(me, `parking_${status}`, r.id); notify(r.owner_id, status === 'approved' ? 'Your parking request is approved.' : 'Your parking request was declined.'); };
  if (!rows) return <Spinner />;
  return (
    <div className="stack">{toastEl}
      <div className="row between wrap-r">
        <h1>Parking requests</h1>
        <button type="button" className="btn primary small" onClick={() => setShowAddLocation(true)}>+ Add parking location</button>
      </div>
      {showAddLocation && <Sheet title="Add free parking location" onClose={() => setShowAddLocation(false)}>
        <ParkingLocationForm onSaved={() => {
          setShowAddLocation(false);
          reloadLocations();
          setToast('Parking location added to the Free Parking list.');
        }} />
      </Sheet>}
      {rows.length === 0 ? <Empty /> : rows.map((r) => (
        <article data-notification-ref={r.id} key={r.id} className={`card stack ${highlightedRequest === r.id ? 'notification-highlight' : ''}`}>
          {highlightedRequest === r.id && <span className="notification-highlight-label">New parking request</span>}
          <strong>{r.location_id ? locs?.find((l) => l.id === r.location_id)?.name || 'Listed yard' : 'City parking request'}</strong>
          <RequestTimestamp value={r.created_at} />
          {!r.location_id && <div className="small"><strong>State:</strong> {r.state || 'Not provided'} · <strong>Pincode:</strong> {r.pincode || 'Not provided'}</div>}
          <div className="small muted">{who(owners, r.owner_id)} · {machines?.find((m) => m.id === r.equipment_id)?.make_model || 'machine not given'} · {fmtDate(r.from_date)} to {fmtDate(r.to_date)}</div>
          <div className="row wrap-r"><input aria-label="Note to owner" placeholder="Note to owner (optional)" value={note[r.id] || ''} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} style={{ flex: 1, minWidth: 160 }} /><button className="btn primary" onClick={() => set(r, 'approved')}>Approve</button><button className="btn" onClick={() => set(r, 'declined')}>Decline</button></div>
        </article>
      ))}
      <h2>Assigned parking</h2>
      {!assigned || assigned.length === 0 ? <Empty>No assigned parking yet.</Empty> : assigned.map((r) => (
        <article key={r.id} className="card stack" style={{ gap: '.35rem' }}>
          <div className="row between" style={{ alignItems: 'center' }}>
            <strong>{r.location_id ? locs?.find((l) => l.id === r.location_id)?.name || 'Listed yard' : 'City parking request'}</strong>
            <Chip kind="ok">Assigned</Chip>
          </div>
          <RequestTimestamp value={r.created_at} />
          {!r.location_id && <div className="small"><strong>State:</strong> {r.state || 'Not provided'} · <strong>Pincode:</strong> {r.pincode || 'Not provided'}</div>}
          <div className="small muted">{who(owners, r.owner_id)} · {machines?.find((m) => m.id === r.equipment_id)?.make_model || 'machine not given'}</div>
          <div className="small muted">
            <strong>Assigned on:</strong> {fmtDate(r.assigned_at || r.updated_at || r.created_at)} · <strong>Period:</strong> {fmtDate(r.from_date)} to {fmtDate(r.to_date)}
          </div>
        </article>
      ))}
      <section className="card stack">
        <h2>Free parking locations</h2>
        <ParkingLocationList rows={locs} error={locationError} reload={reloadLocations} />
      </section>
    </div>
  );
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
        const rows = await db.from(table).select({ eq: { status: 'held' }, order: ['created_at', false] });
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
  const { rows: reviewable, failed: heldFailed } = heldQueue;
  const { rows: reports } = useRows('reports', { order: ['created_at', false], limit: 30 });
  const { rows: allMsgs } = useRows('messages');
  const { rows: events, error: eventsError, reload: reloadEvents } = useRows('moderation_events', { eq: { verdict: 'block' }, order: ['created_at', false], limit: 30 });
  const owners = useOwners();
  const [, setToast, toastEl] = useToast();
  const [busyAction, setBusyAction] = useState('');
  const approve = async (table, x) => {
    try {
      if (x.parent_id) {
        const [parent] = await db.from(table).select({ eq: { id: x.parent_id }, limit: 1 });
        if (parent?.status !== 'ok') {
          setToast('Approve the parent message first.');
          return;
        }
      }
      await db.from(table).update({ status: 'ok' }, { eq: { id: x.id } });
      heldQueue.reload();
      await audit(me, 'approve_held', x.id);
    } catch (e) {
      setToast(e.message || 'Could not approve this message.');
    }
  };
  const remove = async (table, x) => {
    const actionKey = `${table}:${x.id}:delete`;
    if (busyAction) return;
    setBusyAction(actionKey);
    try {
      await db.from(table).delete({ eq: { id: x.id } });
      heldQueue.reload();
      await audit(me, 'delete_held', x.id);
    } catch (e) {
      setToast(e.message || 'Could not complete this moderation action.');
    } finally {
      setBusyAction('');
    }
  };
  const dismiss = async (r) => { await db.from('reports').delete({ eq: { id: r.id } }); };
  const Row = ({ table, x, title }) => (
    <article className="card stack">
      <div className="small muted">{who(owners, x.author_id)}</div>
      <RequestTimestamp value={x.created_at} label="Posted" />
      {title && <strong data-no-translate>{title}</strong>}<p data-no-translate>{x.body}</p>
      <div className="row wrap-r"><button type="button" className="btn primary small" disabled={!!busyAction} onClick={() => approve(table, x)}>Approve</button><button type="button" className="btn small" disabled={!!busyAction} onClick={() => remove(table, x)}>Delete</button></div>
    </article>
  );
  if (!reviewable) return <Spinner />;
  return (
    <div className="stack">{toastEl}<h1>{t('Flagged chat')}</h1>
      <h2>{t('Reported by owners')}</h2>
      {!reports || reports.length === 0 ? <Empty>{t('No reports.')}</Empty> : reports.map((r) => {
        const roomTable = r.room_id && COMMUNITY_TABLES[r.room_id]?.messages;
        const m = roomTable && r.message_id ? { id: r.message_id, author_id: r.author_id, body: r.message_body, created_at: r.message_created_at } : allMsgs?.find((x) => x.id === r.message_id);
        const messageTable = roomTable || 'messages';
        const authorId = m?.author_id || r.author_id;
        const body = m?.body || r.message_body || '(message deleted)';
        const isBlockedFeedback = r.reason === 'blocked_word_feedback';
        const authorName = who(owners, authorId);
        return (
          <article key={r.id} style={{ background: '#fff', border: '1px solid #dbdbdb', borderRadius: 12, overflow: 'hidden' }}>
            <div className="row between" style={{ padding: '.7rem .9rem', alignItems: 'center' }}>
              <div className="row" style={{ gap: '.6rem', alignItems: 'center', minWidth: 0 }}>
                <span style={{ width: 34, height: 34, borderRadius: '999px', background: 'linear-gradient(135deg, #f97316, #ec4899)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'var(--font-bold)', fontSize: 'var(--text-caption)', flexShrink: 0 }}>
                  {String(authorName).slice(0, 2).toUpperCase()}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 'var(--font-bold)', fontSize: 'var(--text-label)', color: '#262626', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{authorName}</div>
                  <RequestTimestamp value={r.created_at} label="Reported" />
                  <RequestTimestamp value={m?.created_at} label="Posted" />
                </div>
              </div>
              <span style={{ fontSize: 'var(--text-caption)', fontWeight: 'var(--font-semibold)', color: '#8e8e8e' }}>{isBlockedFeedback ? 'Blocked word' : 'Reported'}</span>
            </div>
            <div style={{ padding: '0 .9rem .75rem', fontSize: 'var(--text-label)', color: '#262626', wordBreak: 'break-word', lineHeight: 1.45 }}>
              {body}
              <div style={{ fontSize: 'var(--text-caption)', color: '#8e8e8e', marginTop: '.35rem' }}>Reported by {who(owners, r.reporter_id)}</div>
            </div>
            <div style={{ display: 'flex', borderTop: '1px solid #efefef' }}>
              <button type="button" onClick={() => dismiss(r)} style={{ flex: 1, padding: '.6rem', border: 'none', background: 'transparent', fontSize: 'var(--text-label)', fontWeight: 'var(--font-semibold)', color: '#262626', cursor: 'pointer' }}>Dismiss</button>
              {m && <button type="button" onClick={async () => { await remove(messageTable, m); await dismiss(r); }} style={{ flex: 1, padding: '.6rem', border: 'none', borderLeft: '1px solid #efefef', background: 'transparent', fontSize: 'var(--text-label)', fontWeight: 'var(--font-semibold)', color: '#262626', cursor: 'pointer' }}>Delete</button>}
            </div>
          </article>
        );
      })}
      <h2>{t('Held for review')}</h2>
      {heldFailed && <p role="alert">{t('Some Community queues couldn’t be loaded.')}</p>}
      {reviewable.length === 0 ? <Empty /> : reviewable.map((x) => <Row key={`${x.table}:${x.id}`} table={x.table} x={x} title={x.title} />)}
      <h2>{t('Blocked messages')}</h2>
      {eventsError ? <div className="field-error" role="alert">{t('Could not load blocked messages.')} <button type="button" className="btn small" onClick={reloadEvents}>{t('Retry')}</button></div>
        : !events ? <Spinner /> : events.length === 0 ? <Empty>{t('No blocked messages.')}</Empty>
        : events.map((event) => (
          <article className="card stack" key={event.id}>
            <div className="small muted">{who(owners, event.author_id)}</div>
            <RequestTimestamp value={event.created_at} label={t('Blocked')} />
            <div className="row wrap-r">
              {event.details?.severity && <Chip kind="warn">{t(event.details.severity)}</Chip>}
              {(event.details?.types || [event.category || 'other']).map((type) => <Chip key={type}>{t(type.replace(/_/g, ' '))}</Chip>)}
            </div>
            {(event.original_text || event.masked_text) && <p style={{ overflowWrap: 'anywhere' }}>{event.original_text || event.masked_text.replace(/\S/g, '*')}</p>}
          </article>
        ))}
    </div>
  );
}

// ------------------------------------------------------------------ flagged photos
export function Photos({ me }) {
  const { rows } = useRows('equipment_photos', { eq: { flagged: true } });
  const { rows: machines } = useRows('equipment');
  const owners = useOwners();
  if (!rows) return <Spinner />;
  return (
    <div className="stack"><h1>Flagged photos</h1>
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
    <div className="stack"><div className="row between"><h1>Expert questions</h1>{me.role !== 'expert' && <button className="btn" onClick={newDay}>Start today's thread</button>}</div>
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
  const upAdvice = async (o, file) => { if (!file) return; const path = await db.upload('owner-docs', `${o.owner_id}/advice/${o.order_no}-${Date.now()}.pdf`, file); await db.from('orders').update({ advice_path: path, advice_original_name: file.name }, { eq: { id: o.id } }); await audit(me, 'upload_advice', o.id); notify(o.owner_id, 'A payment advice is ready to download.'); };
  const upd = async (o, patch) => {
    const [updated] = await db.from('orders').update(patch, { eq: { id: o.id } });
    if (!updated) return;
    if (updated.order_status !== o.order_status) notify(o.owner_id, `Your order is now ${updated.order_status.replace(/_/g, ' ')}.`);
    if (updated.payment_status !== o.payment_status) notify(o.owner_id, `Your order payment is now ${updated.payment_status}.`);
  };
  if (!rows) return <Spinner />;
  return (
    <div className="stack"><div className="row between"><h1>Orders and advices</h1><button className="btn primary" onClick={() => setAdding(true)}>+ Add order</button></div>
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
      <section className="card stack staff-settings-section"><h2>Parking locations</h2>
        <ParkingLocationList rows={locs} error={locationError} reload={reloadLocations} />
        <ParkingLocationForm onSaved={() => {
          reloadLocations();
          setLocationMessage('Parking location added to the Free Parking list.');
        }} />
        {locationMessage && <div className="alert-ok" role="status">{locationMessage}</div>}
      </section>
      {!onlyParking && me.role === 'super_admin' && (
        <section className="card stack staff-settings-section"><h2>Add Admin / Super Admin</h2><p className="small muted">Create a new Admin or Super Admin account with email, password, and required mobile number.</p>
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
    const ok = await confirm('Change user role?', `Change ${p.business_name || p.mobile || p.email} to ${label}?`, 'Confirm');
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
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const removeUser = async (p) => {
    if (removalInFlight.current) return;
    const label = p.business_name || p.mobile || p.email || 'User';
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
    const label = p.business_name || p.mobile || p.email || 'User';
    const userDocs = (docs || []).filter((d) => d.owner_id === p.id);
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

        <dl className="staff-meta-grid">
          <div><dt>Mobile</dt><dd className="tabular">{p.mobile || p.contact_mobile || '—'}</dd></div>
          <div><dt>City</dt><dd>{p.city || '—'}</dd></div>
          <div className="is-full"><dt>Email</dt><dd>{p.email ? String(p.email).toLowerCase() : '—'}</dd></div>
          <div><dt>PAN</dt><dd className="tabular">{p.pan || '—'}</dd></div>
          <div><dt>GST</dt><dd className="tabular">{p.gstin || '—'}</dd></div>
          <div><dt>Joined</dt><dd className="tabular">{fmtDate(p.created_at)}</dd></div>
          <div><dt>Attempts</dt><dd className="tabular">{registrationAttempts}</dd></div>
          {p.created_by && (
            <div className="is-full">
              <dt>Added by RIGR</dt>
              <dd>{profileById.get(p.created_by)?.business_name || profileById.get(p.created_by)?.email || 'Admin'}{profileById.get(p.created_by)?.mobile ? ` · ${profileById.get(p.created_by).mobile}` : ''}</dd>
            </div>
          )}
          {p.reviewed_by && (
            <div className="is-full">
              <dt>Reviewed by</dt>
              <dd>{profileById.get(p.reviewed_by)?.business_name || profileById.get(p.reviewed_by)?.email || 'Staff member'}{profileById.get(p.reviewed_by)?.mobile ? ` · ${profileById.get(p.reviewed_by).mobile}` : ''}{p.reviewed_at ? ` · ${fmtDate(p.reviewed_at)}` : ''}</dd>
            </div>
          )}
        </dl>

        {p.status === 'rejected' && (
          <div className="staff-detail-rejection" role="note">
            <strong>{p.rejection_source === 'ai' ? 'AI verification' : p.rejection_source === 'admin' ? 'Admin review' : 'Rejection reason'}:</strong>{' '}
            {p.reject_reason || 'Reason not provided'}
          </div>
        )}

        <div className="staff-detail-docs">
          <h3>KYC Documents</h3>
          <div className="staff-docs-list">
            {Object.entries(KYC_LABEL).map(([kind, docLabel]) => {
              const doc = userDocs.find((item) => item.kind === kind);
              return (
                <div key={kind} className="staff-document-row">
                  <span>{docLabel}</span>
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
        <Sheet title={`Change role · ${activeRoleUser.business_name || activeRoleUser.mobile || activeRoleUser.email || 'User'}`} onClose={() => setRoleMenu(null)}>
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
                          const label = p.business_name || p.mobile || p.email || 'User';
                          const isSelected = rowKey === selectedKey;
                          const contactLine = [p.mobile || p.contact_mobile, p.email ? String(p.email).toLowerCase() : ''].filter(Boolean).join(' · ');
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
                      const label = p.business_name || p.mobile || p.email || 'User';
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
                            {(p.mobile || p.contact_mobile) && <span className="staff-mobile-phone tabular">{p.mobile || p.contact_mobile}</span>}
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
