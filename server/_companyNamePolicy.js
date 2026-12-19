import { isCommonChatWord } from './_placeDirectory.js';

// Additive company-name policy. Existing keyword/location dictionaries are not
// modified. Short names use explicit aliases; fuzzy matches are bounded to long
// names to avoid treating normal words such as "data" as a typo of "Tata".
const aliases = [
  'tata', 'taata', 'tataa', 'tatta', 'tahta', 'tatamotors', 'tatamoters',
  'rigr', 'rigar', 'riger', 'riggr', 'reegar', 'reegur',
  'google', 'googal', 'googul', 'gugal', 'googel', 'tcs', 'infosys', 'infy',
  'amazon', 'amzn', 'microsoft', 'wipro', 'reliance', 'mahindra',
  'hitachi', 'jcb', 'sany', 'komatsu', 'volvo', 'hyundai', 'kobelco',
  'caterpillar', 'liebherr', 'doosan', 'bobcat', 'xcmg', 'schwing', 'stetter',
  'larsen', 'toubro', 'lnt', 'aisensy', 'cashfree', 'facebook', 'instagram',
];
const legalForm = /(?:^|\s)(?:pvt|ltd|llp|llc|plc|inc|incorporated|corporation|corp|pvtltd|privatelimited)(?:\s|$)|\bprivate\s+limited\b/iu;
const companyContext = /\b(?:(?:my|our|your|which|mera|meri|aapki|apni)\s+(?:company|business|firm|agency|shop|employer)|(?:company|business|employer)\s+(?:name|is)|i\s+work\s+(?:at|for)|where\s+do\s+you\s+work)\b/iu;
const ambiguous = new Set(['rigger', 'cat', 'case', 'shell', 'apple']);
const ordinary = new Set('engine pump filter hydraulic oil air seal gear box brake clutch battery injector alternator pressure sensor speed rpm hp kw ecu ecm pdf rc gps ac dc pto led abs excavator crane tipper operator technician repair service problem issue help support question data metadata hello thanks okay yes no'.split(' '));
const key = value => value.replace(/[^\p{L}\p{N}]/gu, '');
function companyView(raw) {
  return String(raw || '').normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase()
    .replace(/[аɑ]/gu, 'a').replace(/[е]/gu, 'e').replace(/[о]/gu, 'o').replace(/[і]/gu, 'i')
    .replace(/[013457@$!]/g, c => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', '$': 's', '!': 'i' })[c])
    .replace(/(?:\b[a-z][\s._-]+){1,}[a-z]\b/giu, run => run.replace(/[\s._-]/g, ''))
    .replace(/[^\p{L}\p{M}\p{N}&]+/gu, ' ').trim();
}
const names = new Set(aliases);
const longNames = aliases.filter(name => name.length >= 6);
const brandModel = new RegExp(`^(?:${[...aliases, 'cat', 'case'].join('|')})[0-9]`, 'i');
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
  return words.some(word => /^[a-z]{5,20}$/.test(word) && !ordinary.has(word) && longNames.some(name => closeName(word, name)));
}

export function needsCompanyNameReview(raw) {
  const text = String(raw || '').normalize('NFKC').replace(/\p{Cf}/gu, '')
    .replace(/@[\p{L}\p{N}_]+/gu, '').trim();
  const words = text.match(/[\p{L}\p{M}]+/gu) || [];
  if (!words.length) return false;
  const view = companyView(text);
  if (/\b(?:company|employer|firm|enterprises|industries|agency|corporate)\b/iu.test(view)) return true;
  if (words.length > 6 || words.every(word => ordinary.has(word.toLowerCase()) || isCommonChatWord(word.toLowerCase()))) return false;
  const unknown = words.filter(word => word.length >= 3 && !ordinary.has(word.toLowerCase()) && !isCommonChatWord(word.toLowerCase()));
  if (words.length === 1 && unknown.length) return true;
  if (words.length <= 4 && unknown.length >= 2 && !/\b(?:is|are|have|has|need|check|inspect|please|can|what|why|how|not|my|your|the|this|that|we)\b/iu.test(text)) return true;
  // Unknown standalone names, all-caps acronyms and title/camel-case names
  // must reach the custom classifier, not the generic safety-only endpoint.
  return words.some(word => !ordinary.has(word.toLowerCase()) &&
    (/^[A-Z]{2,}$/.test(word) || /^[A-Z][a-z]{2,}(?:[A-Z][a-z]+)*$/.test(word))) &&
    (words.length === 1 || words.filter(word => /^[A-Z]/.test(word)).length >= 2);
}
