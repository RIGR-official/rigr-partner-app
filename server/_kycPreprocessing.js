import sharp from 'sharp';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export const KYC_PREPROCESSING_VERSION = 'upright-pages-v1';
const MAX_PIXELS = 40_000_000;
const MAX_PAGES = 20;
const MAX_OUTPUT_BYTES = 12 * 1024 * 1024;
const problem = (message, code = 'EXTRACTION_PREPROCESSING', status = 503) =>
  Object.assign(new Error(message), { code, status });
const imageInput = bytes => sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'error' });

// Find page content using a small preview. Ignore only the thin scanner frame
// during detection, then add padding; never erase or reconstruct document pixels.
export async function cropBlankMargins(bytes) {
  const { data, info } = await imageInput(bytes).resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const insetX = Math.max(1, Math.floor(width * 0.02));
  const insetY = Math.max(1, Math.floor(height * 0.02));
  const columns = new Uint16Array(width);
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = insetY; y < height - insetY; y++) {
    let count = 0, rowLeft = width, rowRight = -1;
    for (let x = insetX; x < width - insetX; x++) {
      const i = (y * width + x) * channels;
      if (Math.min(data[i], data[i + 1], data[i + 2]) < 205 ||
          Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 35) {
        count++; columns[x]++; rowLeft = Math.min(rowLeft, x); rowRight = x;
      }
    }
    if (count >= Math.max(5, width * 0.006)) {
      top = Math.min(top, y); bottom = y;
      left = Math.min(left, rowLeft); right = Math.max(right, rowRight);
    }
  }
  const activeColumns = Array.from(columns.keys()).filter(x => columns[x] >= Math.max(5, height * 0.006));
  if (activeColumns.length) { left = activeColumns[0]; right = activeColumns.at(-1); }
  const metadata = await imageInput(bytes).metadata();
  if (right < left || bottom < top) return { bytes, cropped: false };
  const pad = Math.max(12, Math.ceil(Math.max(width, height) * 0.025));
  left = Math.max(0, left - pad); top = Math.max(0, top - pad);
  right = Math.min(width, right + pad + 1); bottom = Math.min(height, bottom + pad + 1);
  const region = { left: Math.floor(left * metadata.width / width), top: Math.floor(top * metadata.height / height),
    width: Math.ceil((right - left) * metadata.width / width), height: Math.ceil((bottom - top) * metadata.height / height) };
  region.width = Math.min(region.width, metadata.width - region.left);
  region.height = Math.min(region.height, metadata.height - region.top);
  // A small isolated stamp or speck must not become the entire document.
  if (region.width * region.height < metadata.width * metadata.height * 0.08 ||
      region.width * region.height > metadata.width * metadata.height * 0.96) return { bytes, cropped: false };
  return { bytes: await imageInput(bytes).extract(region).png().toBuffer(), cropped: true, region };
}

async function* documentPages(bytes, mime) {
  if (mime !== 'application/pdf') {
    const metadata = await imageInput(bytes).metadata();
    if ((metadata.pages || 1) > 1) throw problem('Please upload a still image or a PDF containing all document pages.', 'EXTRACTION_IMAGE_PAGES', 400);
    yield await imageInput(bytes).autoOrient().flatten({ background: '#ffffff' }).png().toBuffer();
    return;
  }
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = await import('@napi-rs/canvas');
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('pdfjs-dist/package.json'));
  const loading = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, useWorkerFetch: false,
    standardFontDataUrl: join(root, 'standard_fonts') + '/', cMapUrl: join(root, 'cmaps') + '/', cMapPacked: true,
    wasmUrl: join(root, 'wasm') + '/' });
  let pdf;
  try {
    pdf = await loading.promise;
    if (pdf.numPages > MAX_PAGES) throw problem('Please split this document into PDFs of at most 20 pages.', 'EXTRACTION_PAGE_LIMIT', 413);
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3500 / Math.max(base.width, base.height), Math.sqrt(12_000_000 / (base.width * base.height)));
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      try {
        await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport, background: 'rgb(255,255,255)' }).promise;
        yield canvas.toBuffer('image/png');
      } finally { page.cleanup(); canvas.width = 1; canvas.height = 1; }
    }
  } finally { await loading.destroy(); }
}

export async function prepareKycDocument(bytes, mime, detectOrientation) {
  const content = [], pages = [];
  let totalBytes = 0;
  try {
    for await (const page of documentPages(bytes, mime)) {
      const cropped = await cropBlankMargins(page);
      const preview = await imageInput(cropped.bytes).resize({ width: 1500, height: 1500, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
      const previewInput = { type: 'input_image', image_url: `data:image/jpeg;base64,${preview.toString('base64')}`, detail: 'high' };
      const candidates = [];
      for (const rotation of [0, 90, 180, 270]) {
        const candidate = await imageInput(preview).rotate(rotation).resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
        candidates.push({ type: 'input_text', text: `Candidate with ${rotation} degrees clockwise already applied:` },
          { type: 'input_image', image_url: `data:image/jpeg;base64,${candidate.toString('base64')}`, detail: 'high' });
      }
      const orientation = await detectOrientation(previewInput, candidates);
      if (!orientation || ![0, 90, 180, 270].includes(orientation.rotation) || typeof orientation.certain !== 'boolean')
        throw problem('Could not determine the document orientation. Please retry.', 'EXTRACTION_ORIENTATION');
      const rotation = orientation.certain ? orientation.rotation : 0;
      const image = await imageInput(cropped.bytes).rotate(rotation).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer();
      totalBytes += image.length;
      if (totalBytes > MAX_OUTPUT_BYTES) throw problem('This document produces too many large pages. Please split it into smaller PDFs.', 'EXTRACTION_RENDER_LIMIT', 413);
      content.push({ type: 'input_image', image_url: `data:image/jpeg;base64,${image.toString('base64')}`, detail: 'high' });
      pages.push({ page: pages.length + 1, rotation, orientationCertain: orientation.certain, cropped: cropped.cropped });
    }
    return { content, preprocessing: { version: KYC_PREPROCESSING_VERSION, pages } };
  } catch (error) {
    if (error.status) throw error;
    if (error.name === 'PasswordException') throw problem('Please upload an unlocked PDF.', 'EXTRACTION_PDF_LOCKED', 400);
    if (['InvalidPDFException', 'MissingPDFException'].includes(error.name)) throw problem('This PDF could not be opened. Please upload a readable copy.', 'EXTRACTION_PDF_INVALID', 400);
    throw problem('Could not prepare this document for reading. Please retry or upload a clear copy.');
  }
}
