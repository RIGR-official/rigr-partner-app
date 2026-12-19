import dictionary from './data/number-words.js';
import { hasSensitivePricing } from '../shared/normalize.js';

// Additive spellings only: the original NUMBER_WORDS and blocked keywords in
// shared/normalize.js are deliberately left untouched.
const roman = `zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fourty fifty sixty seventy eighty ninety hundred hundreds thousand thousands million billion trillion lakh lakhs lac lacs crore crores
shunya sunya shoonya ek aik do teen tin char chaar panch paanch chhe chhah che chhah saat sat aath ath nau nav naav das dus gyarah gyaarah barah terah chaudah pandrah solah satrah atharah unnis unnees bees bis tees tis chalis chaalis chalees chaarlis pachas pachaas saath sath sattar assi nabbe sau sow sou hazar hazaar hajaar hajar hajhar lak lakh karod karor arab kharab
don teen chaar pach paach saha sahaa saat aath nau daha dahaa vees vis tees tis chalis chaalis pannas pannaas sath saath sattar ainshi navvad shambhar shambar she hajar
shunno sunno ek dui tin char chaar panch chhoy choy choy choy saat sat aat aath noy dosh dash egaro baro tero choddho ponero sholo shotero atharo unish kuri kudi bish trish chollish challish ponchash panchash shat shottor ashi nobboi sho shoto shot shata hajar hazar lakh koti
shunya ek be tran chaar panch chh sat aath nav das vis tris chalis pachas sath sitter ensi nevu so hajar lakh karod
ikk ik do tinn chaar panj chhe satt atth nau dass veeh tih chali panjah satth sattar assi nabbe sau hajar
ondru onru irandu rendu moonru mundru naangu nalu aindhu ainthu anju aaru ezhu yezhu ettu onbadhu pathu pattu irubathu muppathu narpathu naarpathu aimbathu arubathu ezhubathu enbathu thonnooru nooru aayiram ayiram latcham laksham kodi
okati rendu moodu mudu nalugu aidu aaru yedu edu enimidi tommidi padi iravai muppai nalabhai yabhai aravai debbai enabhai tombhai vandha vanda veyyi vela laksha koti
ondu eradu mooru muru naalku nalku aidu aaru elu yelu entu ombattu hattu ippattu muvattu nalvattu aivattu aravattu eppattu embattu tombattu nooru saavira savira laksha koti
onnu randu moonnu naalu anchu anju aaru ezhu ettu onpathu pathu irupathu muppathu nalpathu anpathu arupathu ezhupathu enpathu thonnooru nooru aayiram laksham kodi
hunderd hundread hundreads thousend thousnad thausand fouty fourtee`;
const clean = value => String(value || '').normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
const terms = new Set([...Object.values(dictionary.words).flat(), ...roman.split(/\s+/)].map(clean).filter(Boolean));
// These Roman spellings also have common non-numeric meanings. Recognise them
// in number phrases, rather than treating every English "do" as the digit two.
const ambiguous = new Set(['do', 'tin', 'char', 'sat', 'che', 'nav', 'ath', 'teen', 'sath', 'bis', 'she', 'be', 'so', 'ondu']);
const connectors = new Set(['and', 'only', 'just', 'bas', 'aur', 'आणि', 'और', 'ও', 'এবং', 'માત્ર']);
const byFirst = new Map();
for (const term of terms) {
  if (!byFirst.has(term[0])) byFirst.set(term[0], []);
  byFirst.get(term[0]).push(term);
}

function compoundNumber(word) {
  if (word.length > 100) return false;
  const reachable = new Set([0]);
  for (let i = 0; i < word.length; i++) {
    if (!reachable.has(i)) continue;
    for (const term of byFirst.get(word[i]) || []) {
      if (word.startsWith(term, i)) reachable.add(i + term.length);
    }
  }
  return reachable.has(word.length);
}

export function hasWrittenNumber(raw) {
  const text = clean(raw).replace(/@[\p{L}\p{M}\p{N}_]+/gu, ' ');
  const words = text.match(/[\p{L}\p{M}]+|\p{Nd}+/gu) || [];
  if (!words.length) return false;
  // Exact tokens avoid substring false positives such as "someone" or "stone".
  if (words.some(word => terms.has(word) && !ambiguous.has(word) && /^\p{L}/u.test(word))) return true;
  if (words.length >= 3 && words.every(word => /^[a-z]$/.test(word)) && compoundNumber(words.join(''))) return true;
  if (words.length >= 2 && words.length <= 20 && compoundNumber(words.join(''))) return true;
  const numberToken = word => terms.has(word) || /^\p{Nd}+$/u.test(word) || compoundNumber(word);
  if (words.some(word => terms.has(word)) && words.every(word => connectors.has(word) || numberToken(word))) return true;
  // Agglutinative spellings: fortythousand, চল্লিশহাজার, etc.
  return words.some(word => !ambiguous.has(word) && !terms.has(word) &&
    word.length >= (/[^\x00-\x7F]/u.test(word) ? 2 : 6) && compoundNumber(word));
}

export const NUMBER_WORD_LANGUAGES = Object.freeze(Object.keys(dictionary.words));

// Deliberately separate from the old keyword lists. Consonant signatures catch
// omitted vowels (thusnd/thousand, thrty/thirty) without fuzzy-matching every
// ordinary technical word against the complete multilingual dictionary.
const soundTargets = 'twenty thirty forty fourty fifty sixty seventy eighty ninety hundred thousand million billion lakh crore hazar hazaar hajar chalis chaalis pachas pachaas pannas shambhar shambar chollish challish ponchash aayiram saavira savira nalabhai nalvattu nalpathu'.split(' ');
const signature = word => word.replace(/[aeiou]/g, '');
const vowels = word => (word.match(/[aeiou]/g) || []).length;
const soundSignatures = new Map();
for (const target of soundTargets) {
  const key = signature(target);
  soundSignatures.set(key, Math.max(soundSignatures.get(key) || 0, vowels(target)));
}
const shortSounds = new Set(['hzr', 'hjr', 'thousnd', 'thsnd', 'thosnd', 'thirtyk', 'thrtyk']);
const homophones = new Set(['won', 'wun', 'too', 'to', 'tu', 'for', 'fore', 'foor', 'ate', 'ait', 'niner']);
const amountWords = new Set(['k', 'rs', 'inr', 'rupees', 'only', 'just', 'around', 'about', 'and', 'point']);

function oneEditApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return edits + Number(i < a.length || j < b.length) <= 1;
}

export function hasImplicitValueRequest(raw) {
  const text = clean(raw).replace(/@[\p{L}\p{N}_]+/gu, '').trim();
  return /^(?:i\s+)?(?:want|need|would\s+like)\s+to\s+know\s+(?:(?:the|your|its|this|that)\s+)*(?:value|worth)[.!?\s]*$|^(?:what\s+is|what'?s|tell\s+me)\s+(?:(?:the|your|its|this|that)\s+)*(?:value|worth)[.!?\s]*$/iu.test(text);
}

export function hasNumberSounds(raw, recent = []) {
  const text = clean(raw).replace(/@[\p{L}\p{N}_]+/gu, ' ');
  const words = text.match(/[a-z]+|\d+/g) || [];
  if (!words.length) return false;
  const soundsLikeNumber = word => shortSounds.has(word) ||
    /^[a-z]{4,20}$/.test(word) && soundSignatures.has(signature(word)) && vowels(word) <= soundSignatures.get(signature(word));
  if (words.some(soundsLikeNumber)) return true;
  if (words.some(word => word.endsWith('k') && word.length > 4 && soundsLikeNumber(word.slice(0, -1)))) return true;
  // Do not treat normal "for", "to", "too", "ate" or "won" as numbers in
  // everyday sentences. A number-like reply plus pricing/contact context (or
  // an explicit amount suffix) is required for ambiguous homophones.
  const context = recent.some(entry => {
    const body = typeof entry === 'string' ? entry : entry?.text || '';
    return hasSensitivePricing(body) || hasImplicitValueRequest(body) || /\b(?:phone|mobile|contact|whatsapp|number)\b/iu.test(body);
  });
  const amountSuffix = /(?:\b(?:k|rs|inr|rupees)\b|₹)/iu.test(text);
  const numberLike = word => /^\d+$/.test(word) || terms.has(word) || soundsLikeNumber(word) || homophones.has(word) || amountWords.has(word);
  if ((context || amountSuffix) && words.some(word => homophones.has(word)) && words.every(numberLike)) return true;
  // Edit distance is intentionally confined to a short number-like reply,
  // never arbitrary prose ("filter" and "thirsty" must remain ordinary words).
  return (context || amountSuffix) && words.length <= 4 && words.every(word =>
    numberLike(word) || soundTargets.some(target => target[0] === word[0] && oneEditApart(word, target))) &&
    words.some(word => !amountWords.has(word) && !/^\d+$/.test(word));
}
