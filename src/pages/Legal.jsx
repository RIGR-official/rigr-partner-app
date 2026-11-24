import { Link } from 'react-router-dom';

// PLACEHOLDER WORDING. These pages must be replaced with text approved by RIGR's lawyer before launch.
const Page = ({ title, children }) => (
  <main className="wrap nobar stack" style={{ maxWidth: 720, margin: '0 auto' }}>
    <Link to="/" className="linkbtn">← RIGR</Link>
    <h1>{title}</h1>
    <div className="alert-error small" role="note">Draft wording. To be reviewed and replaced by RIGR's legal counsel before launch.</div>
    {children}
  </main>
);

export function Terms() {
  return (
    <Page title="Usage terms">
      <h2>Keep everything on RIGR</h2>
      <p>RIGR is a managed platform. All hire enquiries, rates, renters and payments are handled by RIGR. Owners must not try to take renters, operators or other owners off the platform.</p>
      <h2>What you must not do</h2>
      <p>Do not share phone numbers, email addresses, UPI or payment details, WhatsApp or Telegram handles, or links to other websites. Do not discuss hire rates, rents, quotes, discounts or salaries in the community. Do not post abusive, sexual or misleading content. Do not name your own business to attract hire.</p>
      <h2>How this is enforced</h2>
      <p>Messages are checked automatically before others see them. Repeated breaches lead to a warning, a 24-hour mute, and then a review by RIGR that can end in suspension or removal. RIGR may remove listings and content at its discretion.</p>
      <h2>Machines, operators and technicians</h2>
      <p>You confirm that you own, or are authorised to hire out, each machine you list and that your documents are genuine. RIGR introduces operators; the owner and the operator are responsible for their own employment arrangements and salary. Technician visits and labour are free; parts are not included unless RIGR agrees in writing.</p>
      <h2>Parking</h2>
      <p>Parking at RIGR-managed yards is at the owner's own risk. RIGR is not liable for loss or damage except where the law requires. [Wording to be confirmed by counsel.]</p>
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
      <p>Other owners see only your community name. Your documents are visible only to authorised RIGR staff, and each view is logged. Message text is checked by an automated system to keep the community safe; it is sent without your real name.</p>
      <h2>Voice typing</h2>
      <p>Voice typing uses your phone's own speech recognition. RIGR does not record or store audio.</p>
      <h2>Your choices</h2>
      <p>You can switch off the weekly digest and phone notifications at any time and ask RIGR to correct or delete your data. [Retention periods, grievance officer and DPDP Act 2023 details to be completed by counsel.]</p>
    </Page>
  );
}
