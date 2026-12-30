export const GST_CERTIFICATE_MIN_PAGES = 3;
export const GST_CERTIFICATE_PAGE_ERROR = 'Upload a GST certificate PDF with at least 3 pages, or add 3 page photos.';

export function requiresMultiPageGst(businessType) {
  return ['company', 'llp', 'partnership'].includes(businessType);
}

export async function validateGstCertificate(file) {
  const signature = await file.slice(0, 5).text();
  if (signature !== '%PDF-') throw new Error(GST_CERTIFICATE_PAGE_ERROR);
  const { PDFDocument } = await import('pdf-lib');
  let document;
  try {
    document = await PDFDocument.load(await file.arrayBuffer());
  } catch {
    throw new Error('The GST certificate PDF could not be read. Upload an unlocked PDF or add 3 page photos.');
  }
  if (document.getPageCount() < GST_CERTIFICATE_MIN_PAGES) throw new Error(GST_CERTIFICATE_PAGE_ERROR);
}
