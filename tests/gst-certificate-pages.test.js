import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { GST_CERTIFICATE_PAGE_ERROR, requiresMultiPageGst, validateGstCertificate } from '../shared/gstCertificate.js';
import { submitVendorVerification } from '../server/_vendorVerification.js';

async function pdfWithPages(count) {
  const pdf = await PDFDocument.create();
  for (let index = 0; index < count; index++) pdf.addPage();
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

test('GST minimum applies to companies, LLPs and partnerships', async () => {
  assert.equal(requiresMultiPageGst('proprietor'), false);
  for (const type of ['company', 'llp', 'partnership']) assert.equal(requiresMultiPageGst(type), true);
  await assert.rejects(validateGstCertificate(await pdfWithPages(2)), { message: GST_CERTIFICATE_PAGE_ERROR });
  await assert.doesNotReject(validateGstCertificate(await pdfWithPages(3)));
  await assert.doesNotReject(validateGstCertificate(await pdfWithPages(4)));
});

test('server rejects a short GST certificate from a non-proprietor before verification', async () => {
  const file = await pdfWithPages(2);
  const docQuery = { select: () => docQuery, eq: () => docQuery, order: () => docQuery,
    then: resolve => resolve({ data: [{ id: 'gst', kind: 'gst', path: 'owner/gst.pdf' }] }) };
  const db = {
    from: table => { assert.equal(table, 'kyc_documents'); return docQuery; },
    rpc: async name => { assert.equal(name, 'registration_identity_status'); return { data: true }; },
    storage: { from: () => ({ download: async () => ({ data: file }) }) },
  };
  await assert.rejects(submitVendorVerification(db, { id: 'owner', status: 'draft', business_type: 'company' }), {
    status: 400, code: 'GST_CERTIFICATE_PAGES', message: GST_CERTIFICATE_PAGE_ERROR,
  });
});
