// Ordinary words that also collide with exact or approximate directory
// entries. Context still matters when someone uses one as a place.
const conversational = new Set((
  'was but one may his here first its date into two last most data her add such then yes okay once took ' +
  'people peoples person someone everyone somebody city local south west sales complete east easy central ' +
  'town none hardware lower islands capital sent page also home search free time which news see only who ' +
  'web view online click like find always away there anyone anything hello today yesterday ' +
  'public she user said way car take long both end media law children during non shall save man author job teen too ' +
  'men look gallery library plan second say below legal key field age hard range building court future sun enter baby ' +
  'friends able gold lot daily word bill centre third fact far magazine step later chat base entry'
).split(' '));

const hinglish = new Set((
  'accha achha kaisa jayega matlab yaar haan hanji jaldi aaram koshish tum chalega koi karna bta batana ' +
  'batao log karke chalo jaisa bata sakta nahi nahin nhi samajh bilkul'
).split(' '));

const equipment = new Set((
  'fuel heat heating overheating breakissue brake brakes bucket buckets wiper wipers crawler crawlers puncture punctures ' +
  'wiring wire wires relay relays escalator escalators gasket gaskets linkage pitman bulldozer bulldozers trackpin sprocket ' +
  'undercarriage alternator starter grease servicing spanner bearing bearings gearbox coolant leakage overflow diesel ' +
  'nozzle throttle motor hose hoses clamp coupler sediment seal seals manifold valve valves pressure amps amperage ' +
  'insulation fuse fuses harness radiator fan shaft piston crankshaft crankcase roller rollers pipe pipes'
).split(' '));

export const isEquipmentWord = word => equipment.has(word);
export const isOrdinaryChatVocabulary = word => conversational.has(word) || hinglish.has(word) || equipment.has(word);

// A repair phrase such as "fault in wiring" uses the word "in" without
// identifying a place. Require a geographic subject or a place marker.
export function hasPlaceContext(before, after) {
  return /^(?:from|near|in|at|to)$/u.test(before)
    || /\b(?:(?:i am|i m|we are|they are|it is|machine is|equipment is|site is|located|based|available|parked|deliver|delivery|moving|headed|heading|meet|met|meeting|arrived) (?:from|in|at|near|to)|live in|stay in|village|gaon|district|city of)$/u.test(before)
    || /(?:^|\s)(?:गांव|गाँव|ग्राम|जिला)$/u.test(before)
    || /^(?:is (?:my|our) )?(?:village|gaon|district|colony|road|street|गांव|गाँव|जिला)(?:\s|$)/u.test(after)
    || /\b(?:machine|equipment|site|maine|mera|hamara)$/u.test(before) &&
      /^(?:me|mein|se|में|से)(?:\s|$)/u.test(after)
    || /\b(?:main|mai|hum)$/u.test(before) && /^se (?:hu|hun|hoon|hain)(?:\s|$)/u.test(after);
}
