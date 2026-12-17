import { placeKey } from './_placeKeys.js';
import { locationRequestTerms } from './_locationRequestTerms.js';

// Match token sequences, not substrings. All languages share the same roles so
// "JCB ఎక్కడ ఉంది" and "machine कहां खड़ी है" work without enumerating pairs.
const phrases = new Map();
const joined = new Set();
let longest = 1;

function normalizeRequest(text) {
  return placeKey(text
    .replaceAll('📍', ' map pin ')
    .replaceAll('📌', ' pin ')
    .replaceAll('🗺', ' map ')
    .replace(/[\ufe0e\ufe0f]/gu, '')
    .replace(/\bl[0o]c[a@]t[i1!][o0]n\b/gi, 'location')
    .replace(/\bl[\s._-]+o[\s._-]+c[\s._-]+a[\s._-]+t[\s._-]+i[\s._-]+o[\s._-]+n\b/gi, 'location')
    .replace(/([a-z])\1{2,}/gi, '$1')
    .replace(/([a-z])(?=[\u0600-\u06ff\u0900-\u0dff])|([\u0600-\u06ff\u0900-\u0dff])(?=[a-z])/giu, '$& '));
}

for (const language of Object.values(locationRequestTerms)) {
  for (const [role, list] of Object.entries(language)) {
    for (const variant of list.split('|')) {
      const phrase = normalizeRequest(variant);
      if (!phrase) continue;
      if (!phrases.has(phrase)) phrases.set(phrase, new Set());
      phrases.get(phrase).add(role);
      longest = Math.max(longest, phrase.split(' ').length);
      if ((role === 'direct' || role === 'explicit') && phrase.includes(' ')) joined.add(phrase.replaceAll(' ', ''));
    }
  }
}

const technical = new Set((
  'part parts spare spares filter filters pump hose valve bearing bolt pinion seal fuse sensor oil grease ' +
  'fuel tank dipstick battery hydraulic coolant engine gearbox motor manual diagram switch button setting ' +
  'settings download file app purchase purchased buy bought order learn leak leaking noise fault error code ' +
  'repair install attach fill pour change check serial photo video start training tutorial model boom arm information ' +
  'tel dalna daalu lagau lagta milta kharidi khareedi kharida liya li kharidu kharidna ' +
  'तेल फ़िल्टर फिल्टर पंप इंजन पार्ट पुर्जे बैटरी डालना डालूँ ली खरीदी खरीदा सीखा खराबी ' +
  'ਤੇਲ ਫਿਲਟਰ तेलाचा गळती ફિલ્ટર તેલ ফিল্টার তেল ஆயில் எண்ணெய் ஃபில்டர் ఆయిల్ ఫిల్టర్ ' +
  'ಎಣ್ಣೆ ಫಿಲ್ಟರ್ ഫിൽട്ടർ ഓയിൽ تیل فلٹر ତେଲ ଫିଲ୍ଟର'
).split(/\s+/));
const polite = new Set('bhai bhaiya ji sir bro please pls plz bolo batao भाई जी बताओ'.split(' '));
const shortQuestions = new Set([
  'where', 'where exactly', 'where from', 'from where', 'where at', 'where to', 'where now',
  'which city', 'whr', 'kidhar', 'kidar', 'kdhr', 'kaha', 'kahan', 'kha', 'kahaan',
  'kahan se', 'kaha se', 'kha se', 'kaha pe', 'kaha par', 'kidhar se', 'kidhr', 'kidr', 'khn',
  'कहाँ', 'कहां', 'किधर', 'कहाँ से', 'कहां से', 'कहाँ पर', 'कहाँ पे', 'कहाँ है', 'कहां है',
  'kithe', 'कुठे', 'ਕਿੱਥੇ', 'ક્યાં', 'কোথায়', 'எங்கே', 'ఎక్కడ', 'ಎಲ್ಲಿ', 'എവിടെ', 'کہاں', 'କେଉଁଠି',
  'city', 'district', 'town', 'pincode', 'landmark', 'map pin', 'coordinates', 'gps', 'loc', 'loction',
  'city name', 'district name', 'village name', 'app kaha rhte ho', 'कहाँ पर है', 'कहां पर है',
  'location', 'live location', 'address', 'locn', 'area', 'village', 'map', 'kaha hai', 'kaha h', 'kha h',
  'लोकेशन', 'पता', 'शहर', 'जिला', 'गाँव', 'गांव', 'लॉकेशन', 'एड्रेस',
].map(normalizeRequest));

function asksInClause(key) {
  if (!key) return false;
  const words = key.split(' ');
  if (words.length <= 8 && shortQuestions.has(words.filter(w => !polite.has(w)).join(' '))) return true;
  const compact = key.replaceAll(' ', '');
  if (joined.has(compact) || /^(?:wru|wh(?:ere|r)(?:are|r)?(?:you|u)(?:from|frm|at|now)?|(?:aap|ap|tum)?(?:kaha?n?|khn|kidha?r|kidr)(?:se|pe|par)?(?:ho|hai|h))$/.test(compact)) return true;

  const hits = [];
  for (let start = 0; start < words.length; start++) {
    let phrase = '';
    for (let end = start; end < Math.min(words.length, start + longest); end++) {
      phrase += (end === start ? '' : ' ') + words[end];
      const roles = phrases.get(phrase);
      if (roles) hits.push({ start, end, roles });
    }
  }
  const repair = words.some(word => technical.has(word))
    || /\bhow far\b.*\b(?:lift|reach|extend|swing|dig)\b/.test(key)
    || /\bpin\b.*\b(?:size|dimensions?|diameter|length|weight|thickness)\b/.test(key);
  for (const hit of hits) {
    if (hit.roles.has('explicit') || (hit.roles.has('direct') && !repair)) return true;
    if (!hit.roles.has('place') && !hit.roles.has('where')) continue;
    for (const other of hits) {
      // A single token can't be both the question and its answer.
      if (other.start <= hit.end && hit.start <= other.end) continue;
      if (Math.abs(other.start - hit.start) > 7) continue;
      if (hit.roles.has('place') && other.roles.has('ask')) {
        if (words[hit.start] === 'block' && (repair || words.includes('broken'))) continue;
        if (words[hit.start] === 'state' && key.includes('state of mind')) continue;
        return true;
      }
      if (hit.roles.has('where') && !repair &&
          (other.roles.has('subject') || other.roles.has('movement') || other.roles.has('place'))) return true;
    }
  }
  return false;
}

export function asksForLocation(text) {
  const raw = String(text ?? '').slice(0, 700);
  // Separate repair questions from follow-up requests. Try the whole message
  // too so inserted dots, punctuation and line breaks can't split a request.
  const clauses = raw.split(/[?!।۔؟,;\n]+|\.\s+/u);
  return clauses.some(c => asksInClause(normalizeRequest(c))) ||
    (clauses.length > 1 && asksInClause(normalizeRequest(raw)));
}
