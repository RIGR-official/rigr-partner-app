import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createCanvas } from '@napi-rs/canvas';
import { prepareKycDocument, cropBlankMargins } from '../server/_kycPreprocessing.js';
import { extractKycDocument, kycExtractionVersion } from '../server/_kycExtraction.js';

process.env.KYC_PREPROCESSING_ENABLED = 'true';
const decode = item => Buffer.from(item.image_url.split(',')[1], 'base64');
function documentImage() {
  const canvas = createCanvas(500, 700), ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 500, 700);
  ctx.fillStyle = '#112255'; ctx.fillRect(75, 85, 350, 530);
  ctx.fillStyle = 'white'; ctx.font = '24px sans-serif';
  ctx.fillText('DOCUMENT HEADER', 90, 125); ctx.fillText('FOOTER 123', 90, 580);
  return canvas.toBuffer('image/png');
}
function pdfPages(count, rotate = 0) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', ''];
  const kids = [];
  for (let i = 0; i < count; i++) {
    const pageId = objects.length + 1, streamId = pageId + 1;
    kids.push(`${pageId} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Rotate ${rotate} /Contents ${streamId} 0 R >>`);
    const stream = '0.1 0.2 0.6 rg 25 35 150 230 re f';
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Count ${count} /Kids [${kids.join(' ')}] >>`;
  let pdf = '%PDF-1.7\n', offsets = [0];
  for (let i = 0; i < objects.length; i++) { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

test('real images rotate upright in all quarter-turn orientations without forcing portrait to landscape', async () => {
  for (const rotation of [0, 90, 180, 270]) {
    const source = await sharp(documentImage()).rotate((360 - rotation) % 360).png().toBuffer();
    const copy = Buffer.from(source);
    const result = await prepareKycDocument(source, 'image/png', async () => ({ rotation, certain: true }));
    const meta = await sharp(decode(result.content[0])).metadata();
    assert.ok(meta.height > meta.width, 'upright portrait document stays portrait');
    assert.equal(result.preprocessing.pages[0].rotation, rotation);
    assert.deepEqual(source, copy, 'original input is unchanged');
  }
});

test('JPEG PNG and WEBP all use the same geometric preprocessing', async () => {
  for (const format of ['jpeg', 'png', 'webp']) {
    const input = await sharp(documentImage()).toFormat(format).toBuffer();
    const result = await prepareKycDocument(input, `image/${format}`, async () => ({ rotation: 0, certain: true }));
    assert.equal(result.content.length, 1); assert.equal(result.content[0].detail, 'high');
    assert.ok(result.content[0].image_url.startsWith('data:image/jpeg;base64,'));
  }
});

test('EXIF orientation is applied before text orientation detection', async () => {
  const input = await sharp(documentImage()).rotate(270).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const result = await prepareKycDocument(input, 'image/jpeg', async preview => {
    const meta = await sharp(decode(preview)).metadata();
    assert.ok(meta.height > meta.width); return { rotation: 0, certain: true };
  });
  assert.equal(result.preprocessing.pages[0].rotation, 0);
});

test('blank pages remain intact and uncertain orientation does not guess a rotation', async () => {
  const input = await sharp({ create: { width: 600, height: 400, channels: 3, background: 'white' } }).png().toBuffer();
  const result = await prepareKycDocument(input, 'image/png', async () => ({ rotation: 90, certain: false }));
  const meta = await sharp(decode(result.content[0])).metadata();
  assert.equal(meta.width, 600); assert.equal(meta.height, 400);
  assert.equal(result.preprocessing.pages[0].cropped, false);
  assert.equal(result.preprocessing.pages[0].rotation, 0);
});

test('blank-margin crop retains header and footer with padding', async () => {
  const result = await cropBlankMargins(documentImage());
  assert.equal(result.cropped, true);
  assert.ok(result.region.left < 75); assert.ok(result.region.top < 85);
  assert.ok(result.region.left + result.region.width > 425);
  assert.ok(result.region.top + result.region.height > 615);
});

test('grayscale scans use RGB channels for margin detection', async () => {
  const gray = await sharp(documentImage()).greyscale().png().toBuffer();
  const result = await cropBlankMargins(gray);
  assert.equal(result.cropped, true);
  assert.ok(result.region.left < 75); assert.ok(result.region.top < 85);
  assert.ok(result.region.top + result.region.height > 615);
});

test('real multi-page PDF renderer keeps every page in order and honors PDF rotation', async () => {
  let calls = 0;
  const result = await prepareKycDocument(pdfPages(2, 90), 'application/pdf', async () => {
    calls++; return { rotation: 270, certain: true };
  });
  assert.equal(calls, 2); assert.equal(result.content.length, 2);
  assert.deepEqual(result.preprocessing.pages.map(x => x.page), [1, 2]);
  for (const image of result.content) { const meta = await sharp(decode(image)).metadata(); assert.ok(meta.height > meta.width); }
});

test('invalid PDFs page limits and orientation failures are explicit and never silently drop pages', async () => {
  await assert.rejects(prepareKycDocument(Buffer.from('%PDF-1.7 broken'), 'application/pdf', async () => assert.fail()), e => e.code === 'EXTRACTION_PDF_INVALID');
  await assert.rejects(prepareKycDocument(pdfPages(21), 'application/pdf', async () => assert.fail()), e => e.code === 'EXTRACTION_PAGE_LIMIT');
  await assert.rejects(prepareKycDocument(documentImage(), 'image/png', async () => ({ rotation: 45, certain: true })), e => e.code === 'EXTRACTION_ORIENTATION');
  await assert.rejects(prepareKycDocument(documentImage(), 'image/png', async () => { throw Object.assign(new Error('service unavailable'), { status: 503, code: 'EXTRACTION_PROVIDER_UNAVAILABLE' }); }), e => e.code === 'EXTRACTION_PROVIDER_UNAVAILABLE');
});

test('all registration document categories send prepared upright images to extraction', async t => {
  process.env.OPENAI_API_KEY = 'fixture';
  for (const [kind, document_type] of [['pan','pan'], ['gst','gst'], ['cheque','bank'], ['address','electricity_bill'], ['authority','authorization']]) {
    let orientations = 0, extractions = 0;
    const mock = t.mock.method(globalThis, 'fetch', async (_, options) => {
      const request = JSON.parse(options.body);
      const respond = value => Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }] });
      if (request.text.format.name === 'kyc_page_orientation') { orientations++; return respond({ rotation: 90, certain: true }); }
      extractions++;
      const image = request.input[0].content[1]; assert.equal(image.type, 'input_image');
      const meta = await sharp(decode(image)).metadata(); assert.ok(meta.height > meta.width);
      return respond({ document_type, readable: true, pan: null, gstin: null, holder_name: 'Example Holder', business_name: null,
        account_number: '000012345678', ifsc: 'TEST0001234', address: null, pincode: null, date_of_birth: null,
        uncertain_fields: [], visual_issues: [], pan_holder_lines: ['Example Holder'], pan_holder_certain: true,
        ...(kind==='gst'?{gst_people_section:'missing',gst_people_complete:false,gst_people:[]}:{}), bank_marking: 'none', authorized_representatives: ['Example Holder'], authority_granted: true, authority_basis: 'authorization_letter', valid_until: null });
    });
    const input = await sharp(documentImage()).rotate(270).png().toBuffer();
    const result = await extractKycDocument(input, kind);
    assert.equal(orientations, 1); assert.equal(extractions, 1);
    assert.equal(result.preprocessing.version, 'upright-pages-v1');
    assert.ok(kycExtractionVersion(kind).includes(':upright-pages-v1:'));
    mock.mock.restore();
  }
});

test('focused bank IFSC reread reuses prepared pixels without another orientation request', async t => {
  process.env.OPENAI_API_KEY = 'fixture';
  let orientations = 0, preparedImage;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const request = JSON.parse(options.body);
    const respond = value => Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }] });
    if (request.text.format.name === 'kyc_page_orientation') { orientations++; return respond({ rotation: 0, certain: true }); }
    const image = request.input[0].content[1];
    if (request.text.format.name === 'kyc_ifsc') {
      assert.equal(image.image_url, preparedImage);
      return respond({ ifsc: 'TEST0001234', uncertain: false });
    }
    preparedImage = image.image_url;
    return respond({ document_type: 'bank', readable: true, pan: null, gstin: null, holder_name: 'Example Holder',
      business_name: null, account_number: '000012345678', ifsc: null, address: null, pincode: null, date_of_birth: null,
      uncertain_fields: ['ifsc'], visual_issues: [], bank_marking: 'none' });
  });
  const result = await extractKycDocument(documentImage(), 'cheque');
  assert.equal(orientations, 1); assert.equal(result.ifsc, 'TEST0001234');
  assert.deepEqual(result.uncertain_fields, []);
});
