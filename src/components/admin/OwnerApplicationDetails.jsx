import { t, useLang } from '../../lib/i18n.js';
import { useRows } from '../../lib/auth.jsx';
import { ownerApplicationDetails } from '../../lib/ownerApplicationDetails.js';
import { ownerServiceAreas } from '../../lib/ownerApplications.js';
import { requiresApplicantIdentity } from '../../../shared/applicantIdentity.js';
import { OwnerReviewIcon } from './OwnerDocumentChecks.jsx';

function SavedDate({ value, missing }) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? <time dateTime={date.toISOString()}>{date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })} IST</time>
    : t(missing);
}
function Field({ label, children, literal = false }) {
  return <div><dt>{t(label)}</dt><dd data-no-translate={literal || undefined}>{children}</dd></div>;
}

export default function OwnerApplicationDetails({ owner, assignedAlias, panValid, gstError, hasGstDocument }) {
  useLang();
  const details = ownerApplicationDetails(owner);
  const serviceAreas = ownerServiceAreas(owner).map(area => t(area)).join(', ');
  // Read only the selected vendor's missing username, rather than trusting a
  // potentially truncated list of the entire username pool. Existing RLS applies.
  const username = useRows('alias_pool', { columns: 'id,alias', eq: { id: owner.alias_id }, limit: 1 }, [owner.alias_id], !!owner.alias_id && !assignedAlias, undefined, false);
  const needsDeclaration = requiresApplicantIdentity(owner.business_type);
  const declarations = useRows('vendor_identity_declarations', { columns: 'id,owner_id,version,declaration_text,accepted_at', eq: { owner_id: owner.id }, order: ['accepted_at', false], limit: 1 }, [owner.id], needsDeclaration, undefined, false);
  const alias = assignedAlias || username.rows?.find(row => row.id === owner.alias_id)?.alias;
  const declaration = declarations.rows?.[0];
  const prefix = 'owner-details-' + owner.id;
  return <div className="owner-application-details">
    <section className="owner-profile-section" aria-labelledby={prefix + '-business'}>
      <h3 id={prefix + '-business'}><OwnerReviewIcon kind="business" />{t('Business details')}</h3>
      <dl className="owner-profile-values">
        <Field label="Business name" literal><strong>{owner.business_name || t('Business name not provided')}</strong></Field>
        <Field label="Business type"><strong className="owner-business-type-label">{details.businessType ? t(details.businessType) : t('Business type not provided')}</strong></Field>
        <Field label={details.panLabel}><span data-no-translate>{details.pan || t('PAN not provided')}</span><span className={`owner-status ${panValid ? 'is-neutral' : 'is-missing'}`}>{t(panValid ? 'Format valid' : 'Check PAN format')}</span></Field>
        <Field label="GSTIN"><span data-no-translate>{details.gstin || t(hasGstDocument ? 'GSTIN not provided' : 'No GSTIN submitted')}</span>{details.gstin && <span className={`owner-status ${gstError ? 'is-missing' : 'is-neutral'}`}>{t(gstError ? 'Check GST details' : 'Format valid')}</span>}</Field>
        <Field label="City" literal>{details.city || t('City not provided')}</Field>
        <Field label="Service areas">{serviceAreas || t('Service areas not provided')}</Field>
      </dl>
      {gstError && <p className="owner-format-warning" role="status">{gstError}</p>}
    </section>
    <section className="owner-profile-section" aria-labelledby={prefix + '-applicant'}>
      <h3 id={prefix + '-applicant'}><OwnerReviewIcon kind="person" />{t('Applicant and contact')}</h3>
      <dl className="owner-profile-values">
        <Field label="Applicant’s full name" literal>{details.applicantName || t('Applicant name not provided')}</Field>
        <Field label="Role in business"><strong>{details.applicantRole ? t(details.applicantRole) : t('Applicant role not provided')}</strong></Field>
        <Field label={details.mobileLabel} literal>{details.mobile || t('Phone number not provided')}</Field>
        {details.additionalContact && <Field label="Contact mobile" literal>{details.additionalContact}</Field>}
        <Field label="Email address" literal>{details.email || t('Email address not provided')}</Field>
        <Field label="Community name"><span data-no-translate>{alias ? '@' + alias.replace(/^@/, '') : t(!owner.alias_id ? 'Community name not assigned' : username.error ? 'Community name unavailable' : username.rows === null ? 'Loading community name…' : 'Community name unavailable')}</span>{owner.alias_id && !alias && username.error && <button type="button" className="linkbtn" onClick={username.reload}>{t('Retry')}</button>}</Field>
      </dl>
    </section>
    <details className="owner-registration-history">
      <summary><OwnerReviewIcon kind="info" /><span>{t('Registration history and preferences')}</span><OwnerReviewIcon kind="chevron" /></summary>
      <dl className="owner-profile-values">
        <Field label="Account created"><SavedDate value={owner.created_at} missing="Account creation date not recorded" /></Field>
        <Field label="Registration consent date"><SavedDate value={owner.registration_consent_at} missing="Consent date not recorded" /></Field>
        <Field label="Review submissions">{Number.isInteger(owner.registration_attempts) && owner.registration_attempts >= 0 ? owner.registration_attempts : t('Submission count not recorded')}</Field>
        <Field label="Weekly WhatsApp updates">{t(details.whatsapp)}</Field>
        <Field label="App language">{t(details.language)}</Field>
        {owner.created_by && <Field label="Registration source">{t('Added by RIGR staff')}</Field>}
        {needsDeclaration && <Field label="Latest saved self-declaration">
          {declarations.error ? <><span>{t('Declaration history unavailable')}</span><button type="button" className="linkbtn" onClick={declarations.reload}>{t('Retry')}</button></>
            : declarations.rows === null ? t('Loading declaration history…')
              : declaration ? <><SavedDate value={declaration.accepted_at} missing="Declaration date not recorded" />{declaration.declaration_text && <blockquote data-no-translate>{declaration.declaration_text}</blockquote>}</>
                : t('No declaration record found')}
        </Field>}
      </dl>
    </details>
  </div>;
}
