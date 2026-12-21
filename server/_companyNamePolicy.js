import { isCommonChatWord } from './_placeDirectory.js';
import { isEquipmentWord, isOrdinaryChatVocabulary } from './_chatVocabulary.js';
import { companyNameEndings, companyNamePrefixes } from './data/company-name-patterns.js';

// Additive company-name policy. Existing keyword/location dictionaries are not
// modified. Short names use explicit aliases; fuzzy matches are bounded to long
// names to avoid treating normal words such as "data" as a typo of "Tata".
const aliases = [
  'tata', 'taata', 'tataa', 'tatta', 'tahta', 'tatamotors', 'tatamoters',
  'rigr', 'rigar', 'riger', 'riggr', 'reegar', 'reegur',
  'google', 'googal', 'googul', 'gugal', 'googel', 'tcs', 'infosys', 'infy',
  'amazon', 'amzn', 'microsoft', 'wipro', 'reliance', 'mahindra',
  'hitachi', 'sany', 'komatsu', 'volvo', 'hyundai', 'kobelco',
  'caterpillar', 'liebherr', 'doosan', 'bobcat', 'xcmg', 'schwing', 'stetter',
  'larsen', 'toubro', 'lnt', 'aisensy', 'cashfree', 'facebook', 'instagram',
];
const legalForm = /(?:^|\s)(?:pvt|ltd|llp|llc|plc|inc|incorporated|corporation|corp|pvtltd|privatelimited)(?:\s|$)|\bprivate\s+limited\b/iu;
const companyContext = /\b(?:(?:my|our|your|which|mera|meri|aapki|apni)\s+(?:company|business|firm|agency|shop|employer)|(?:company|business|employer)\s+(?:name|is)|i\s+work\s+(?:at|for)|where\s+do\s+you\s+work)\b/iu;
const ambiguous = new Set(['rigger', 'cat', 'case', 'shell', 'apple']);
const ordinary = new Set('engine pump filter hydraulic oil air seal gear box brake clutch battery injector alternator pressure sensor speed rpm hp kw ecu ecm pdf rc gps ac dc pto led abs excavator escalator escalators crane tipper operator technician repair service problem issue help support question data metadata hello thanks okay yes no'.split(' '));
ordinary.add('jcb');
const key = value => value.replace(/[^\p{L}\p{N}]/gu, '');
function companyView(raw) {
  return String(raw || '').normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase()
    .replace(/[аɑ]/gu, 'a').replace(/[е]/gu, 'e').replace(/[о]/gu, 'o').replace(/[і]/gu, 'i')
    .replace(/[013457@$!]/g, c => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', '$': 's', '!': 'i' })[c])
    .replace(/(?:\b[a-z][\s._-]+){1,}[a-z]\b/giu, run => run.replace(/[\s._-]/g, ''))
    .replace(/[^\p{L}\p{M}\p{N}&]+/gu, ' ').trim();
}

const readPatterns = group => group.split('|').map(companyView).filter(Boolean);
const endings = new Map();
const endingWords = new Set();
for (const phrase of Object.values(companyNameEndings).flatMap(readPatterns)) {
  const tokens = phrase.split(' ');
  const first = tokens[0];
  if (!endings.has(first)) endings.set(first, []);
  endings.get(first).push(tokens);
  tokens.forEach(token => endingWords.add(token));
}
for (const options of endings.values()) options.sort((a, b) => b.length - a.length);

const firmPrefixes = new Set(readPatterns(companyNamePrefixes.firm));
const supportingPrefixes = new Set(readPatterns(companyNamePrefixes.supporting));
const legalEndings = new Set(readPatterns(companyNameEndings.legal));
// A few common names also appear in the ordinary-chat place exceptions. They
// are name signals here only when attached to a business descriptor.
const commonNameParts = new Set('sharma sharmma sharam gupta verma patel mehta agarwal agrawal singh kumar khan reddy nair shah das roy joshi yadav pandey mishra raj ravi ganesh sai राम राज शर्मा वर्मा गुप्ता पटेल सिंह कुमार खान শর্মা શર્મા ਸ਼ਰਮਾ சர்மா శర్మ ಶರ್ಮಾ ശർമ شرما'.split(' '));
const qualifiers = new Set('heavy light hydraulic industrial mechanical electrical electronics electric digital civil construction commercial precision technical mobile auto agricultural food water oil gas cnc epc it agriculture medical engineering machinery equipment escalator escalators'.split(' '));
const grammarWords = new Set((
  'a an i you he she it we they me him her them us my our their his its your the this that these those and or of to is am are was were be been being has have had ' +
  'does did can could may might would should will shall at in by on as than about into out with without using used looking working doing wanting needs wants ' +
  'need uses provides recommends offers checks seems sounds looks makes gives means fits keeps comes runs installs includes works supplies services supports ' +
  'buy bought buying sell sold selling repairs repairing changing useful practical possible better best different simpler simple multiple other similar ' +
  'common modern local daily basic advanced creative innovative affordable cheap lasting reliable quick effective new updated available general spare ' +
  'specific permanent temporary more less long short proper alternative regular efficient applicable reference compatible manufacturer authorised authorized ' +
  'ordinary field rapid routine specialised specialized independent experienced combined integrated complete partial maximum minimum limited excess ' +
  'ensure improve improving consider try inspect contact recommend provide finding found available slower faster safer secure portable onshore offshore hypothetical ' +
  'standard specialist external internal customer client vendor dealer supplier certified after today yesterday tomorrow ' +
  'between together separate clear possible filter repair pump engine brake part pressure voltage load stress fluid seal connection connector cable wire ' +
  'power battery model operator technician contractor mechanics machine truck vehicle equipment hydraulic machinery onsite remote maintenance technical ' +
  'ke ka ki ko se me mai apna apne apni mera meri wala wale kaam karta karte chahiye batao mila mile rha hai h hain ' +
  'का की के को से ने में हम आप यह वह चाहिए करता करती हमारे अपनी अच्छा नया बेहतर मशीन पंप काम'
).split(/\s+/u));
const verbEndings = new Set('works supplies services designs exports imports trades hires groups supports rents repairs'.split(' '));
const nounAfterName = new Set('is are was were has have can should could will says said told sent closed opened confirmed replied makes sells refused asked ke ki ka ne ko'.split(' '));
const attachedEndings = /^(.*?)(solutions|solution|solushns|solushn|solns|technologies|technology|infotech|infratech|enterprises|engineering|traders|industries|systems|institute|instt|inst|tech|works)$/u;
const businessIntro = /\b(?:supplier|vendor|employer|dealer|contractor|firm|company|business|shop)\s+(?:is|was|called|named|name)\s*$|\b(?:called|named|works? (?:at|for)|work with|sourced from|ordered from|spoke to|invoice from)\s*$/iu;

function isNamePart(word) {
  return commonNameParts.has(word) || (
    /^[\p{L}\p{M}\p{N}]{2,45}$/u.test(word) && /\p{L}/u.test(word) &&
    !grammarWords.has(word) && !ordinary.has(word) && !isCommonChatWord(word) && !isOrdinaryChatVocabulary(word) &&
    !qualifiers.has(word) && !endingWords.has(word) && !supportingPrefixes.has(word)
  );
}

// Returns either a high-confidence local match or a reason for custom review.
// Generic descriptors alone have neither effect.
function businessNamePattern(raw) {
  const text = String(raw || '').normalize('NFKC').replace(/\p{Cf}/gu, '')
    .replace(/@[\p{L}\p{N}_]+/gu, '')
    .replace(/(^\s*|[(:;,\n]\s*|\b(?:firm|vendor|supplier)\s+)m\s*[/.]\s*s\.?(?=\s|$)/gimu, '$1messrs');
  const view = companyView(text);
  const words = view ? view.split(' ') : [];
  const titleWords = new Set((text.match(/\p{Lu}[\p{L}\p{M}\p{N}]*/gu) || []).map(companyView));
  const short = words.length <= 6;
  const labelOnly = short && !words.some(word => grammarWords.has(word) && !supportingPrefixes.has(word) && !endingWords.has(word));
  let review = false;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const following = words[i + 1] || '';
    if (firmPrefixes.has(word) &&
      (isNamePart(following) || supportingPrefixes.has(following) || isEquipmentWord(following))) return 'block';

    const compound = attachedEndings.exec(word);
    if (compound && commonNameParts.has(compound[1])) return 'block';

    for (const suffix of endings.get(word) || []) {
      if (!suffix.every((token, offset) => words[i + offset] === token)) continue;
      const next = words[i + suffix.length];
      if (!next && labelOnly && i > 0 && isEquipmentWord(words[i - 1]) && legalEndings.has(suffix.join(' '))) return 'block';
      const sentenceVerb = suffix.length === 1 && verbEndings.has(word) && next && !nounAfterName.has(next);
      if (sentenceVerb && !endings.has(next)) continue;
      let nameIndex = i - 1;
      // Allow industry words inside an otherwise identifiable name, such as
      // Sharma Hydraulic Equipment Services.
      while (nameIndex > Math.max(0, i - 3) && (qualifiers.has(words[nameIndex]) || isEquipmentWord(words[nameIndex]))) nameIndex--;
      const name = words[nameIndex];
      const distinctive = name && isNamePart(name);
      const introduced = nameIndex > 0 && businessIntro.test(words.slice(Math.max(0, nameIndex - 5), nameIndex).join(' '));
      const prefixed = nameIndex > 0 && supportingPrefixes.has(words[nameIndex - 1]);
      const styledName = distinctive && titleWords.has(name) && suffix.some(token => titleWords.has(token));
      if (distinctive && (commonNameParts.has(name) || introduced || prefixed || styledName ||
        (labelOnly && name.length >= 3))) return 'block';
      if ((distinctive && (short || titleWords.has(name))) ||
        (labelOnly && i > 0 && supportingPrefixes.has(words[0]) && titleWords.has(word))) review = true;
    }
  }
  return review ? 'review' : null;
}
const names = new Set(aliases);
const longNames = aliases.filter(name => name.length >= 6);
const brandModel = new RegExp(`^(?:${[...aliases, 'jcb', 'cat', 'case'].join('|')})[0-9]`, 'i');
const nativeNames = /(?:टाटा|टाटामोटर्स|टाटा\s+मोटर्स|रिगर|रीगर|টাটা|রিগর|ટાટા|ટાટા\s+મોટર્સ|ਟਾਟਾ|ଟାଟା|டாடா|టాటా|ಟಾಟಾ|ടാറ്റ|ٹاٹا)/u;

function closeName(word, name) {
  if (word[0] !== name[0] || Math.abs(word.length - name.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < word.length && j < name.length) {
    if (word[i] === name[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    // Adjacent transposition: goolge, hitahci, etc.
    if (word.length === name.length && word[i] === name[j + 1] && word[i + 1] === name[j]) { i += 2; j += 2; continue; }
    if (word.length >= name.length) i++;
    if (name.length >= word.length) j++;
  }
  return edits + Number(i < word.length || j < name.length) <= 1;
}

export function hasCompanyName(raw) {
  const original = String(raw || '');
  const view = companyView(original);
  const words = view.split(/\s+/u).filter(Boolean);
  if (legalForm.test(view) || companyContext.test(view) || nativeNames.test(view) || /\bl\s*&\s*t\b/iu.test(view)) return true;
  if (words.some(word => names.has(word) || ambiguous.has(word) && words.length === 1)) return true;
  if (businessNamePattern(original) === 'block') return true;
  // Joined brand/model text, such as JCB3DX or CAT320, is still identifiable.
  const modelWords = original.toLowerCase().match(/[a-z0-9]+/g) || [];
  if (modelWords.some(word => brandModel.test(word))) return true;
  for (let i = 0; i < words.length; i++) {
    let joined = '';
    for (let j = i; j < Math.min(words.length, i + 4); j++) {
      joined += key(words[j]);
      if (names.has(joined)) return true;
    }
  }
  return words.some(word => /^[a-z]{5,20}$/.test(word) && !ordinary.has(word) &&
    !isOrdinaryChatVocabulary(word) && longNames.some(name => closeName(word, name)));
}

export function needsCompanyNameReview(raw) {
  const text = String(raw || '').normalize('NFKC').replace(/\p{Cf}/gu, '')
    .replace(/@[\p{L}\p{N}_]+/gu, '').trim();
  const words = text.match(/[\p{L}\p{M}]+/gu) || [];
  if (!words.length) return false;
  const view = companyView(text);
  if (/\b(?:company|employer|firm|enterprises|industries|agency|corporate)\b/iu.test(view)) return true;
  if (businessNamePattern(text) === 'review') return true;
  const unknown = words.filter(word => word.length >= 3 && !isCommonChatWord(word.toLowerCase()) && isNamePart(word.toLowerCase()));
  if (words.length > 6 || !unknown.length) return false;
  if (words.length === 1 && unknown.length) return true;
  if (words.length <= 4 && unknown.length >= 2 && !/\b(?:is|are|have|has|need|check|inspect|please|can|what|why|how|not|my|your|the|this|that|we)\b/iu.test(text)) return true;
  // Unknown standalone names, all-caps acronyms and title/camel-case names
  // must reach the custom classifier, not the generic safety-only endpoint.
  return unknown.some(word =>
    (/^[A-Z]{2,}$/.test(word) || /^[A-Z][a-z]{2,}(?:[A-Z][a-z]+)*$/.test(word))) &&
    (words.length === 1 || words.filter(word => /^[A-Z]/.test(word)).length >= 2);
}
