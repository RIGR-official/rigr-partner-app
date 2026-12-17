// Offline build. None of the source archives, addresses or coordinates ship with the app.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { BUCKETS, MAGIC, MAX_WORDS, placeBucket, placeKey } from '../server/_placeKeys.js';

const [directory, places, postal] = process.argv.slice(2);
if (!directory || !places || !postal) throw new Error('Expected India-areas-CSV.zip, GeoNames India dump and postal ZIP paths');

async function* lines(zip, member) {
  const child = process.platform === 'win32'
    ? spawn('tar.exe', ['-xOf', zip, member])
    : spawn('unzip', ['-p', zip, member]);
  child.stderr.pipe(process.stderr);
  const finished = new Promise(resolve => {
    child.once('error', resolve);
    child.once('close', resolve);
  });
  for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) yield line;
  const result = await finished;
  if (result !== 0) throw new Error('Cannot read ' + zip + ': ' + result);
}

// The directory export flattens newlines before writing one CSV record per line.
function csv(line) {
  if (!line.includes('"')) return line.split(',');
  const fields = [];
  let start = 0, quoted = false;
  for (let i = 0; i <= line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    if (!quoted && (line[i] === ',' || i === line.length)) {
      const part = line.slice(start, i);
      fields.push(part.startsWith('"') ? part.slice(1, -1).replaceAll('""', '"') : part);
      start = i + 1;
    }
  }
  return fields;
}

const buckets = Array.from({ length: BUCKETS }, () => new Set());
const stats = { rows: 0, byType: {}, unique: 0 };
const generic = /^(?:unassigned|unknown|not available|not applicable|null|none|name|ward|ward no|ward number|gram panchayat|village|district|area|urban|rural|city|town|branch|office|post office|head office|main branch|service branch|extension counter|regional office|head quarters|other|others|no name|unnamed|unnamed road|new|old|north|south|east|west|central|part|phase|वॉर्ड|वार्ड|ग्राम|गांव|गाँव|वाड|वार्ड क्रमांक|வார்டு|വാർഡ്|ওয়ার্ড|ৱাৰ্ড|వార్డు|ವಾರ್ಡ್|વોર્ડ|ਵਾਰਡ|ୱାର୍ଡ)$/u;
const wardNumber = /^(?:ward|wrd|w|वॉर्ड|वार्ड|வார்டு|വാർഡ്|ওয়ার্ড|ৱাৰ্ড|వార్డు|ವಾರ್ಡ್|વોર્ડ|ਵਾਰਡ|ୱାର୍ଡ)\s*(?:no|number|num|n|क्रमांक|संख्या|नं)?\s*(?:\p{N}+|[ivxlcdm]+)$/iu;
const address = /(?:\b(?:house|houses|hno|h no|door no|plot no|flat no|residence|from|to|s o|w o|d o)\b|मकान|के घर|के मकान|से लेकर|வீட்டு|വീട്ടിൽ|বাড়ি)/u;
function add(raw) {
  if (!raw || raw.length > 160 || /^[\s\d.#/-]+$/.test(raw)) return;
  const key = placeKey(raw);
  if (key.length < 2 || !/\p{L}.*\p{L}/u.test(key) || /\p{N}{4}/u.test(key) ||
      generic.test(key) || wardNumber.test(key) || address.test(key) ||
      key.split(' ').length > MAX_WORDS) return;
  const bucket = buckets[placeBucket(key)];
  const before = bucket.size;
  bucket.add(key);
  stats.unique += bucket.size - before;
}

let header = true;
for await (const line of lines(directory, 'India-areas.csv')) {
  const row = csv(line);
  if (row.length !== 18) throw new Error('Unexpected columns at row ' + (stats.rows + 1));
  if (header) {
    if (row[1] !== 'Record type' || row[9] !== 'Local or original name') throw new Error('Unknown directory format');
    header = false;
    continue;
  }
  const [name, type, city, district, state, , subdistrict, block, body, local] = row;
  stats.byType[type] = (stats.byType[type] || 0) + 1;
  if (++stats.rows % 1000000 === 0) console.log(stats.rows, 'rows read');
  if (type.endsWith(' ward')) {
    // Keep named wards and parent areas, never house ranges or serial numbers.
    for (const value of [name, local]) {
      if (!value || /^ward[\s.-]*(?:no\.?)?[\s.-]*\d+$/i.test(value)) continue;
      const label = value.replace(/(?:^|\s*[-,]\s*)ward\s*(?:no\.?)?\s*\d+\s*[-,.:]?\s*/ig, '').trim();
      if (!/\p{N}/u.test(label) && label.split(/\s+/).length <= 7) add(label);
    }
    add(body);
    continue;
  }
  if (type === 'Branch address') {
    // Ignore bank names, IFSC codes and complete address strings.
    if (!/\d|bank|branch|office|centre|center|loan|credit|service|cell|processing|finance|treasury|corporate|department/i.test(name)) add(name);
  } else if (type !== 'Mapped address' || !/\p{N}/u.test(name)) {
    add(name);
    // Census type suffixes and postal qualifiers aren't required in chat.
    if (name.includes('(')) add(name.replace(/\s*\([^()]*\)\s*$/g, ''));
    if (type === 'Post office') add(name.replace(/\s+(?:[bhs]\.?o\.?)$/i, ''));
  }
  add(local);
  for (const value of [city, district, subdistrict, block, body]) {
    if (value) for (const part of value.split(' / ')) add(part);
  }
  if (type === 'State' || type === 'Union territory') add(state);
}
if (stats.byType.State !== 28 || stats.byType['Union territory'] !== 8 ||
    !(stats.byType.Capital >= 36) || !(stats.byType.Village > 600000) ||
    !(stats.byType['Village panchayat'] > 200000)) throw new Error('Incomplete India directory');
stats.directoryKeys = stats.unique;
for await (const line of lines(places, 'IN.txt')) {
  const row = line.split('\t');
  if (row[8] !== 'IN' || !(['A', 'P'].includes(row[6]) || /^(LCTY|AREA|RGN|ISL|RSTN|INDQ|PARK|AIRP|PRK)$/.test(row[7]))) continue;
  add(row[1]);
  add(row[2]);
  for (const alias of row[3].split(',')) add(alias);
}
stats.additionalGeoNames = stats.unique - stats.directoryKeys;
for await (const line of lines(postal, 'IN.txt')) {
  const row = line.split('\t');
  if (row[0] !== 'IN') continue;
  for (const field of [row[2], row[3], row[5], row[7]]) add(field);
}
stats.additionalPostal = stats.unique - stats.directoryKeys - stats.additionalGeoNames;
if (!stats.additionalGeoNames || !stats.additionalPostal) throw new Error('Missing supplementary names');

const beforeAliases = stats.unique;
// Common alternate spellings, historical names, and locality shorthand.
for (const alias of [
  'Keralam', 'Asigarh', 'Sri Vijayapuram', 'Shri Vijaya Puram', 'Port Blair',
  'श्री विजयपुरम', 'श्री विजय पुरम', 'अंडमान और निकोबार द्वीपसमूह', 'अंडमान निकोबार',
  'दादरा और नगर हवेली और दमन और दीव', 'लक्षद्वीप', 'ओडिशा', 'उड़ीसा', 'पुडुचेरी',
  'गैरसैंण', 'भराड़ीसैंण', 'बेंगलुरु', 'बंगलूरू', 'बेंगलूरु', 'मानेसर', 'हांसी',
  'ব্যাঙ্গালোর', 'চাঁদনি চক', 'கோரமங்கலா', 'కోరమంగళ', 'బెంగళూరు', 'பெங்களூரு',
  'ಹೈದರಾಬಾದ್', 'ಹೊಸದಿಲ್ಲಿ', 'ଭୁବନେଶ୍ୱର', 'ଭୁବନେଶ୍ବର', 'নয়াদিল্লি', 'নতুন দিল্লি',
  'बंगलुरु', 'नवी दिल्ली', 'লক্ষদ্বীপ',
  'Delhi NCR', 'DLF Cyber Hub', 'DLF Cyberhub', 'DLF City', 'Golf Course Extn Road',
  'Huda City Centre', 'Millennium City Centre', 'IFFCO Chowk', 'South City 1', 'South City 2',
  'Sushant Lok 1', 'Sushant Lok 2', 'Sushant Lok 3', 'DLF Phase 1', 'DLF Phase 2',
  'DLF Phase 3', 'DLF Phase 4', 'DLF Phase 5', 'DLF Phase I', 'DLF Phase II',
  'DLF Phase III', 'DLF Phase IV', 'DLF Phase V',
]) add(alias);
stats.additionalAliases = stats.unique - beforeAliases;

const index = Buffer.alloc(8 + (BUCKETS + 1) * 4);
index.write(MAGIC);
let offset = index.length;
const parts = buckets.map((set, i) => {
  index.writeUInt32LE(offset, 8 + i * 4);
  const compressed = gzipSync([...set].sort().join('\n'));
  offset += compressed.length;
  return compressed;
});
index.writeUInt32LE(offset, 8 + BUCKETS * 4);
const out = new URL('../server/data/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('india-places.bin', out), Buffer.concat([index, ...parts]));
writeFileSync(new URL('india-places.json', out), JSON.stringify(stats, null, 2) + '\n');
console.log(stats, offset, 'bytes');
