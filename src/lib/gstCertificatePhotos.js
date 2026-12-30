import { GST_CERTIFICATE_MIN_PAGES } from '../../shared/gstCertificate.js';
import { prepareRegistrationCameraPhoto } from './registrationCameraPhoto.js';

export async function combineGstCertificatePhotos(photos, maximumBytes) {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const pageBudget = Math.floor((maximumBytes - 8192) / GST_CERTIFICATE_MIN_PAGES);
  for (const photo of photos) {
    const jpeg = await prepareRegistrationCameraPhoto(photo, pageBudget, { forceJpeg: true });
    if (jpeg.size > pageBudget || jpeg.type !== 'image/jpeg') {
      throw new Error('A GST page photo could not fit the upload limit. Retake it or choose a PDF.');
    }
    const image = await pdf.embedJpg(await jpeg.arrayBuffer());
    const { width, height } = image.scale(595 / Math.max(image.width, image.height));
    pdf.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
  }
  return new File([await pdf.save()], 'GST-certificate.pdf', { type: 'application/pdf' });
}
