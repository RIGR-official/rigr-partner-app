import { BackBtn } from '../components/ui.jsx';

// PLACEHOLDER WORDING. These pages must be replaced with text approved by RIGR's lawyer before launch.
const Page = ({ title, backTo = '/', children }) => (
  <div className="legal-page" role={backTo.startsWith('/app') ? undefined : 'main'}>
    <header className="legal-toolbar" aria-label="Page navigation">
      <BackBtn to={backTo} />
      <span>{title}</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6v20h12V6zM14 2v5h5M9 12h6M9 16h6" /></svg>
    </header>
    <article className="legal-document" aria-labelledby="legal-page-title">
      <div className="legal-intro">
        <span className="legal-document-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6v20h12V6zM14 2v5h5M9 12h6M9 16h6" /></svg></span>
        <div><span className="legal-eyebrow">RIGR policies</span><h1 id="legal-page-title">{title}</h1></div>
      </div>
      <aside className="legal-draft" role="note">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" /></svg>
        <p>Draft wording. To be reviewed and replaced by RIGR's legal counsel before launch.</p>
      </aside>
      <div className="legal-copy">{children}</div>
    </article>
  </div>
);

export function Terms({ backTo }) {
  return (
    <Page title="Terms and Conditions" backTo={backTo}>
      <p>These terms describe how equipment owners use RIGR to list machines, receive hire enquiries, request support, and participate in the Community.</p>
      <section className="card stack">
        <h2>Using the RIGR platform</h2>
        <p>RIGR manages hire enquiries, rates, renter communications, and payments. Use the RIGR app or RIGR support for these arrangements.</p>
        <p>Keep arrangements with renters, operators, and other owners introduced through RIGR on the platform. Contact RIGR support if you need help reaching someone or resolving a booking issue.</p>
      </section>
      <section className="card stack">
        <h2>Machine listings and documents</h2>
        <ul>
          <li>List machines you own or are authorised to hire out.</li>
          <li>Provide accurate machine details and keep availability current.</li>
          <li>Upload genuine ownership and business documents for verification.</li>
        </ul>
      </section>
      <section className="card stack">
        <h2>Community conduct</h2>
        <p>Use Community to ask technical questions, discuss equipment, and share helpful advice.</p>
        <ul>
          <li>Keep phone numbers, email addresses, messaging handles, payment details, and external links out of posts and replies.</li>
          <li>Keep rates, quotes, discounts, rents, and salary discussions with RIGR support.</li>
          <li>Keep messages professional. Abusive, sexual, or misleading content and business promotion to attract hire are prohibited.</li>
        </ul>
        <p>New messages and edited messages go through automated moderation before publication. RIGR may issue a warning about a message or remove content and listings that breach these terms.</p>
      </section>
      <section className="card stack">
        <h2>Operators and technician support</h2>
        <p>RIGR introduces operators. The owner and operator are responsible for agreeing on employment arrangements and wages.</p>
        <p>Technician visits and labour are free. Parts are payable separately unless RIGR agrees otherwise in writing.</p>
      </section>
      <section className="card stack">
        <h2>Parking</h2>
        <p>Parking at a RIGR-managed yard is at the owner’s own risk. RIGR is not liable for loss or damage except where the law requires it. This wording is subject to legal review.</p>
      </section>
    </Page>
  );
}

export function Privacy() {
  return (
    <Page title="Privacy policy">
      <h2>What we collect</h2>
      <p>Your mobile number, business name, PAN, GSTIN, optional email, the documents you upload, your machine details and photos, and the messages you post in the community.</p>
      <h2>Why</h2>
      <p>To verify your business, list your machines, run hires and payments, give you support, and keep the community safe.</p>
      <h2>Who sees it</h2>
      <p>Other owners see only your community name. Authorised RIGR staff can review your private documents. When automated registration checks are enabled, RIGR sends uploaded registration documents to OpenAI to read their fields and check document quality. RIGR sends the GSTIN to GSTINAPI when checking a GST registration, including when the GSTIN is read from a certificate. RIGR compares PAN and bank details using the documents you provide. A first application that passes these checks can be approved automatically. If you resubmit after a rejection, RIGR staff review the application. Message text is checked by an automated system to keep the community safe; it is sent without your real name.</p>
      <h2>Voice typing</h2>
      <p>Voice typing uses your phone's own speech recognition. RIGR does not record or store audio.</p>
      <h2>Your choices</h2>
      <p>You can switch off the weekly digest and phone notifications at any time and ask RIGR to correct or delete your data. [Retention periods, grievance officer and DPDP Act 2023 details to be completed by counsel.]</p>
    </Page>
  );
}
