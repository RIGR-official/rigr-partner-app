import { useEffect, useId, useRef, useState } from 'react';
import { db } from '../../lib/db.js';
import { t, useLang } from '../../lib/i18n.js';

export const OWNER_DOCUMENT_LABELS = { personal_id: 'Applicant’s PAN or masked Aadhaar', declaration: 'Legacy signed declaration', pan: 'PAN', gst: 'GST certificate', cheque: 'Cancelled cheque', address: 'Address proof', authority: 'Signing authority proof' };
export function OwnerReviewIcon({ kind = 'document' }) {
  const paths = {
    business: 'M3 21h18M5 21V6l9-3v18M14 10h5v11M8 8h2M8 12h2M8 16h2M17 13v.01M17 16v.01',
    person: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',
    document: 'M14 3H5v18h14V8zM14 3v5h5M8 12h8M8 16h6',
    bank: 'm3 9 9-6 9 6H3zm2 3v6m5-6v6m4-6v6m5-6v6M3 21h18',
    chevron: 'm9 5 7 7-7 7', open: 'M14 3h7v7m0-7L10 14M10 4H4v16h16v-6',
    refresh: 'M20 7V3l-4 4m4 0a8 8 0 1 0 1 8',
    warning: 'm12 3 10 18H2L12 3zm0 6v5m0 3h.01',
    info: 'M12 11v6m0-10h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind] || paths.document} /></svg>;
}

const readableCode = value => String(value ?? '').replaceAll('_', ' ').toLowerCase().replace(/\b(pan|gst|gstin|ifsc|llp|msme)\b/gi, word => word.toUpperCase());
const issueCopy = issue => {
  if (issue === 'document_type_mismatch') return ['Check document type', 'The uploaded file may be a different document type. Open the original to confirm.'];
  if (/unreadable|covered|missing_or_extra_page/.test(issue)) return ['Check readability', 'Some information may be unreadable, covered or incomplete. Compare with the original.'];
  if (/uncertain/.test(issue)) return ['Check uncertain text', 'Some text could not be read reliably. Compare with the original.'];
  if (/ifsc/.test(issue)) return ['Check IFSC reading', 'Compare the saved IFSC reading and its format with the original.'];
  if (/bank_account/.test(issue)) return ['Check account number reading', 'The saved reading is missing an account number. Check the original.'];
  return ['Check saved reading', readableCode(issue)];
};

function ReadValues({ result }) {
  const extracted = result.extracted || {};
  const values = [
    ['Name read', extracted.holder_name], ['Business name read', extracted.business_name],
    ['PAN read', extracted.pan], ['GSTIN read', extracted.gstin],
    ['IFSC read', extracted.ifsc], ['Account ending', extracted.account_number ? String(extracted.account_number).slice(-4) : null],
    ['Address read', extracted.address], ['Additional PAN reading', result.second?.holder_name],
  ].filter(([, value]) => value !== null && value !== undefined && value !== '');
  return <dl className="owner-read-values">{values.map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd data-no-translate>{String(value)}</dd></div>)}
    <div><dt>{t('Read status')}</dt><dd>{t(extracted.readable === true ? 'Text extracted' : extracted.readable === false ? 'Unreadable' : 'Unavailable')}</dd></div>
  </dl>;
}

function ReviewDocument({ kind, doc, result, loaded, busy, disabled, documentsLoading, documentsError, checksError, onOpen }) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const issues = Array.isArray(result?.checks?.issues) ? result.checks.issues : [];
  const supportsExtraction = kind !== 'authority';
  const needsCheck = !!result && (issues.length > 0 || !result.extracted?.readable || !Array.isArray(result.checks?.issues));
  const resultVersion = JSON.stringify([result?.document_id, result?.source_path, issues, result?.extracted?.readable]);
  useEffect(() => { if (needsCheck) setExpanded(true); }, [resultVersion, needsCheck]);
  const status = documentsLoading ? 'Loading documents…' : documentsError ? 'Document status unavailable' : !doc ? 'Not uploaded'
    : !supportsExtraction ? 'Review original' : busy ? 'Loading checks…' : checksError && !needsCheck ? 'Checks unavailable' : !loaded ? 'Not checked'
      : !result ? 'Not extracted or file replaced' : needsCheck ? 'Needs a check' : 'Text extracted';
  const tone = !documentsLoading && !documentsError && !doc ? 'is-missing' : needsCheck ? 'is-pending' : 'is-neutral';
  return <section className="owner-document-row" data-review-document={kind}>
    <div className="owner-document-row-heading">
      <button type="button" className="owner-document-toggle" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded(value => !value)}>
        <OwnerReviewIcon kind={kind === 'cheque' ? 'bank' : 'document'} />
        <span className="owner-document-heading-copy"><strong>{t(OWNER_DOCUMENT_LABELS[kind] || kind)}</strong><span className={`owner-status ${tone}`}>{t(status)}</span>{doc?.original_name && <span className="owner-document-filename" data-no-translate>{doc.original_name}</span>}</span>
        <OwnerReviewIcon kind="chevron" />
      </button>
      <button type="button" className="btn owner-open-document" aria-label={`${t('Open')} ${t(OWNER_DOCUMENT_LABELS[kind] || kind)}`}
        disabled={!doc || disabled || documentsLoading || !!documentsError} onClick={() => onOpen('owner-docs', doc.path)}>{t('Open')}<OwnerReviewIcon kind="open" /></button>
    </div>
    <div id={contentId} className="owner-document-body" hidden={!expanded}>
      {documentsLoading || busy ? <p role="status">{t('Loading checks…')}</p> : documentsError ? <p>{t('Document status unavailable')}</p> : !doc ? <p>{t('No file is uploaded for this document.')}</p>
        : !supportsExtraction ? <p>{t('Check the original signing authority proof before deciding.')}</p>
          : !loaded ? <p>{t('Load verification checks to view the saved reading.')}</p>
            : checksError && !result ? <p>{t('Some checks are unavailable. Review the original documents manually.')}</p> : !result ? <p>{t('No matching extraction was found for this file. Review the original.')}</p> : <>
              {issues.map(issue => { const [heading, message] = issueCopy(String(issue)); return <div className="owner-reading-warning" key={issue}>
                <OwnerReviewIcon kind="warning" /><div><strong>{t(heading)}</strong><p>{t(message)}</p></div>
              </div>; })}
              {needsCheck && !issues.length && <div className="owner-reading-warning"><OwnerReviewIcon kind="warning" /><p>{t('Saved checks are incomplete. Review the original.')}</p></div>}
              <ReadValues result={result} />
              {!!issues.length && <p className="owner-reading-caption">{t('Flags are from extraction time. Recheck if registration details changed.')}</p>}
            </>}
    </div>
  </section>;
}

function RegistrationChecks({ report }) {
  const warnings = Array.isArray(report.reasonCodes) ? report.reasonCodes : [];
  const values = [...Object.entries(report.comparisons || {}), ...Object.entries(report.checks || {})];
  const attention = warnings.length > 0 || report.previous_issue || report.current_issue || values.some(([, value]) => /review|mismatch|uncertain|conflict|fail/i.test(String(value)));
  return <details className="owner-registration-checks" open={!!attention}>
    <summary><span>{t(report.flow === 'gst' ? 'GST application' : 'Non-GST application')}</span><span>{t('Registration checks')}</span><OwnerReviewIcon kind="chevron" /></summary>
    <div>
      {warnings.map(code => <p className="owner-registration-flag" key={code}><OwnerReviewIcon kind="warning" />{t(readableCode(code))}</p>)}
      {report.previous_issue && <p><strong>{t('Previous correction')}</strong><br /><span data-no-translate>{report.previous_issue}</span></p>}
      {report.current_issue && <p><strong>{t('Current review issue')}</strong><br /><span data-no-translate>{report.current_issue}</span></p>}
      <dl className="owner-read-values">
        {report.panRead && <div><dt>{t('Additional PAN read')}</dt><dd>{t(readableCode(report.panRead))}</dd></div>}
        {values.map(([key, value], index) => <div key={`${key}-${index}`}><dt>{t(readableCode(key))}</dt><dd>{t(readableCode(value))}</dd></div>)}
      </dl>
    </div>
  </details>;
}

export default function OwnerDocumentChecks({ ownerId, documents, kinds, onChecked, onViewed, onOpen, disabled, documentsLoading, documentsError }) {
  useLang();
  const [results, setResults] = useState(null);
  const [verification, setVerification] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const callbacks = useRef({ onChecked, onViewed });
  callbacks.current = { onChecked, onViewed };
  const generation = useRef(0);
  const documentKey = JSON.stringify(documents.map(doc => [doc.id, doc.path]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  useEffect(() => {
    generation.current++;
    setResults(null); setVerification(null); setError(''); setBusy(false);
    callbacks.current.onChecked(undefined);
    return () => { generation.current++; };
  }, [ownerId, documentKey]);
  const load = async () => {
    if (busy || disabled || documentsLoading || documentsError) return;
    const request = ++generation.current;
    setBusy(true); setError(''); callbacks.current.onChecked(undefined);
    try {
      const [extraction, attempts] = await Promise.allSettled([
        db.from('kyc_document_extractions').select({ eq: { owner_id: ownerId } }),
        db.from('vendor_review_attempts').select({ columns: 'id,owner_id,submitted_at,verification_report', eq: { owner_id: ownerId }, order: ['submitted_at', false], limit: 1 }),
      ]);
      if (request !== generation.current) return;
      const rows = extraction.status === 'fulfilled' ? extraction.value.map(row => ({ ...row })) : [];
      const pan = rows.find(row => documents.some(doc => doc.kind === 'pan' && doc.id === row.document_id && doc.path === row.source_path));
      const attempt = attempts.status === 'fulfilled' ? attempts.value[0] : null;
      let additionalPanReadFailed = false;
      if (pan && attempt?.verification_report?.panRead) {
        try {
          const [second] = await db.from('vendor_pan_reads').select({ eq: { owner_id: ownerId, model: pan.model, content_hash: pan.content_hash } });
          if (second) pan.second = second;
        } catch {
          additionalPanReadFailed = true;
        }
      }
      if (request !== generation.current) return;
      setResults(rows);
      if (attempts.status === 'rejected') {
        callbacks.current.onChecked({ attemptUnavailable: true });
        setError('Could not load the saved review. Retry checks before deciding.');
      } else {
        callbacks.current.onChecked(attempt ? { attemptId: attempt.id, additionalPanReadFailed } : null);
        if (attempt) callbacks.current.onViewed();
        if (additionalPanReadFailed) setError('The additional PAN reading is unavailable. Retry checks before approving.');
        else if (extraction.status === 'rejected') setError('Some checks are unavailable. Review the original documents manually.');
      }
      setVerification(attempt?.verification_report ?? null);
    } catch { if (request === generation.current) setError('Could not load verification evidence. Retry before deciding.'); }
    finally { if (request === generation.current) setBusy(false); }
  };
  const technical = {
    registration: verification && Object.fromEntries(['flow', 'reasonCodes', 'panRead', 'comparisons', 'previous_issue', 'current_issue', 'checks'].filter(key => key in verification).map(key => [key, verification[key]])),
    documents: documents.filter(doc => doc.kind !== 'authority').map(doc => {
      const row = results?.find(result => result.document_id === doc.id && result.source_path === doc.path);
      return { kind: doc.kind, model: row?.model || null, cache_hit: row?.cache_hit ?? null, document_type: row?.extracted?.document_type || null,
        readable: row?.extracted?.readable ?? null, uncertain_fields: row?.extracted?.uncertain_fields || [], visual_issues: row?.extracted?.visual_issues || [], checks: row?.checks || null };
    }),
  };
  return <section className="owner-documents-panel" aria-labelledby={`documents-heading-${ownerId}`}>
    <header className="owner-documents-panel-heading"><h3 id={`documents-heading-${ownerId}`}>{t('Documents')}</h3>
      <button type="button" className="btn owner-checks-refresh" disabled={busy || disabled || documentsLoading || !!documentsError} onClick={load}>
        <OwnerReviewIcon kind="refresh" />{t(busy ? 'Loading checks…' : error ? 'Retry checks' : results ? 'Refresh checks' : 'Verification checks')}
      </button>
    </header>
    <p className="owner-review-advisory">{t('AI readings are advisory. Check the originals.')}</p>
    {error && <p className="owner-checks-error" role="status">{t(error)}</p>}
    {verification && <RegistrationChecks report={verification} />}
    <div className="owner-review-documents">{kinds.map(kind => {
      const doc = documents.find(item => item.kind === kind);
      const result = results?.find(row => row.document_id === doc?.id && row.source_path === doc?.path);
      return <ReviewDocument key={`${kind}-${doc?.id || 'missing'}-${doc?.path || ''}`} kind={kind} doc={doc} result={result} loaded={results !== null} busy={busy} disabled={disabled}
        documentsLoading={documentsLoading} documentsError={documentsError} checksError={!!error} onOpen={onOpen} />;
    })}</div>
    <details className="owner-technical-details"><summary><OwnerReviewIcon kind="info" /><span>{t('Technical details')}</span><OwnerReviewIcon kind="chevron" /></summary>
      <div><p>{t('Extracted text is advisory. It does not verify identity or document authenticity. PAN-holder and trade names may differ.')}</p>
        {results ? <pre data-no-translate tabIndex={0} aria-label={t('Saved extraction metadata')}>{JSON.stringify(technical, null, 2)}</pre> : <p>{t('Load verification checks to view technical details.')}</p>}
      </div>
    </details>
  </section>;
}
