import { INDIAN_LOCATION_PATTERN } from './indianLocations.js';

// Turns disguised text into plain text so the moderation agent (and the demo checker) can read it.
// This step never decides anything. It only cleans the text before the local
// policy rules or an AI classifier evaluates the message.

const LOOKALIKE = {
  // letters and symbols that stand in for digits
  o: '0', O: '0', 'ο': '0', 'о': '0', 'О': '0', 'Ｏ': '0', 'ø': '0',
  l: '1', I: '1', '|': '1', 'і': '1', 'ӏ': '1', 'ⅼ': '1',
  z: '2', Z: '2',
  s: '5', S: '5', '$': '5',
  b: '6', g: '9', q: '9',
};

const NUMBER_WORDS = {
  zero: '0', shunya: '0', sunya: '0', one: '1', ek: '1', two: '2', do: '2', three: '3', teen: '3', tin: '3',
  four: '4', char: '4', chaar: '4', five: '5', panch: '5', paanch: '5', six: '6', chhe: '6', chhah: '6', che: '6',
  seven: '7', saat: '7', sat: '7', eight: '8', aath: '8', ath: '8', nine: '9', nau: '9', nav: '9',
};

const NATIVE_DIGIT_ZEROES = '٠۰०০੦૦୦௦౦೦൦';
const EMOJI_KEYCAP = /([0-9])️?⃣/g;
const INVISIBLE = /[​-‏‪-‮⁠-⁤﻿­]/g;

export function normalize(input) {
  let t = String(input ?? '').normalize('NFKC').replace(INVISIBLE, '');
  t = t.replace(EMOJI_KEYCAP, '$1');
  t = t.replace(/\p{Nd}/gu, (character) => {
    const point = character.codePointAt(0);
    for (const zero of NATIVE_DIGIT_ZEROES) {
      const digit = point - zero.codePointAt(0);
      if (digit >= 0 && digit <= 9) return String(digit);
    }
    return character;
  });
  // number words (English and Hindi, Roman script) become digits
  t = t.replace(/[A-Za-z]+/g, (w) => (NUMBER_WORDS[w.toLowerCase()] !== undefined ? ` ${NUMBER_WORDS[w.toLowerCase()]} ` : w));
  return t;
}

// A second view of the text where look-alike letters inside digit-heavy runs become digits.
// Example: "98l2O56789" -> "9812056789". Used only to help the agent see hidden numbers.
export function digitView(input) {
  const t = normalize(input);
  const chars = [...t];
  const out = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (/[0-9]/.test(c)) { out.push(c); continue; }
    const neighbourDigit = /[0-9]/.test(chars[i - 1] ?? '') || /[0-9]/.test(chars[i + 1] ?? '');
    if (LOOKALIKE[c] !== undefined && neighbourDigit) { out.push(LOOKALIKE[c]); continue; }
    out.push(c);
  }
  return out.join('');
}

export function digitsOnly(input) {
  return digitView(input).replace(/[^0-9]/g, '');
}

// The text with everything except letters and digits removed, so "n-i-n-e" or "9 8 1 2" collapse.
export function squashed(input) {
  return digitView(input).toLowerCase().replace(/[^a-z0-9ऀ-ॿ]/g, '');
}

export function maskOffensive(text, words = []) {
  let t = String(text ?? '');
  for (const w of words) {
    const re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    t = t.replace(re, (m) => m[0] + '*'.repeat(Math.max(0, m.length - 1)));
  }
  return t;
}

export const ALLOWED_LINK_HOSTS = ['rigr.in'];

export function findLinks(input) {
  const t = String(input ?? '');
  const re = /((?:https?:\/\/|www\.)[^\s]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|in|co|net|org|io|app|me|link|ly|xyz|info|biz)\b[^\s]*)/gi;
  return [...t.matchAll(re)].map((m) => m[0]);
}

export function isAllowedLink(link) {
  try {
    const u = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    return ALLOWED_LINK_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch { return false; }
}

const NUM_WORD_SET = new Set(Object.keys(NUMBER_WORDS).concat(['oh']));
export function hasPersonalInfo(raw) {
  const s = String(raw || '');
  if (!s.trim()) return false;
  const compactDigits = s.replace(/[\s\-._()]+/g, '');
  if (/\d{7,}/.test(compactDigits)) return true;
  if (/\S+@\S+\.\S+/i.test(s)) return true;
  if (/@\s*(gmail|yahoo|outlook|hotmail|icloud|proton)\b/i.test(s)) return true;
  if (/\b(gmail|yahoo|outlook|hotmail|icloud|proton)\s*(\.|dot|\s)\s*com\b/i.test(s)) return true;
  const words = s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  let run = 0;
  for (const w of words) {
    if (NUM_WORD_SET.has(w) || /^\d$/.test(w)) {
      run += 1;
      if (run >= 5) return true;
    } else {
      run = 0;
    }
  }
  return false;
}

// Block all location vocabulary in Community chat under the current policy.
export function hasSensitiveLocation(raw) {
  // In these expressions "pata" means knowing something, not an address.
  const s = String(raw || '').trim()
    .replace(/\b(?:state of mind|kya pata|pata hai kya|pata kaise chalega)\b/gi, ' ')
    .replace(/\bpata\s+(?:nahi|nahin|nhi)\b|\b(?:mujhe|mujhko|mujko|aapko|apko|tumhe|tumko|kisi ko|nahi|nhi)\s+pata\b/gi, ' ');
  if (!s) return false;
  if (INDIAN_LOCATION_PATTERN.test(s)) return true;
  if (/\b[1-9]\d{5}\b/.test(s)) return true; // Indian PIN code
  if (/[-+]?\d{1,3}\.\d{3,}\s*[,;]\s*[-+]?\d{1,3}\.\d{3,}/.test(s)) return true; // GPS coordinates
  if (/\b(?:live\s+location|my\s+location|our\s+location|location\s+is|my\s+address|our\s+address|address\s+is|pin\s*code|pincode|plot\s*(?:no|number)|house\s*(?:no|number)|flat\s*(?:no|number))\b/i.test(s)) return true;
  if (/\b(?:my|our|at)\s+(?:site|yard|worksite)\b/i.test(s)) return true;
  // Block identifiable landmark and locality directions without blocking
  // ordinary city or region names by themselves.
  if (/\b(?:near|beside|besides|behind|front\s+of|in\s+front\s+of|opposite|next\s+to|close\s+to)\s+(?:the\s+)?[\p{L}\p{N}][\p{L}\p{N}'-]*(?:\s+[\p{L}\p{N}][\p{L}\p{N}'-]*){0,4}\s+(?:mandir|temple|mosque|masjid|church|school|hospital|market|mall|chowk|road|street|village|gaon|dhaba|station|petrol\s+pump)\b/iu.test(s)) return true;
  if (/\b(?:village|gaon|mohalla|colony|society|sector|street|road|chowk)\s+(?:is|at|near|on)?\s*[\p{L}\p{N}][\p{L}\p{N}' -]*/iu.test(s)) return true;
  return false;
}

// Pricing and money questions are blocked locally under the current Community
// policy. Match complete words or phrases so unrelated words are unaffected.
export function hasSensitivePricing(raw, recent = []) {
  const s = String(raw || '').trim();
  const explicit = /(?:^|[^\p{L}\p{N}])(?:prices?|rates?|costs?|pricing|quotation|quote|how\s+much|paise|paisa|keemat|kimat|daam|bhav|bhaav|kiraya|किराया|कीमत|दाम|भाव|kitne\s+ka(?:\s+hai)?|kitna\s+(?:hua|hai)|kese\s+hai|kaise\s+hai)(?=$|[^\p{L}\p{N}])/iu;
  const valuation = /\b(?:equipment|machine|machinery|excavator|jcb|crane|vehicle|resale|market)\b[\s\S]{0,60}\b(?:value|worth|valuation)\b|\b(?:value|worth|valuation)\b[\s\S]{0,60}\b(?:equipment|machine|machinery|excavator|jcb|crane|vehicle)\b/iu;
  if (explicit.test(s) || valuation.test(s)) return true;
  const amount = s.replace(/\p{Nd}/gu, (digit) => digitView(digit)).replace(/@[\p{L}\p{N}_-]+/gu, '').trim();
  if (/(?:₹|\b(?:rs\.?|inr|rupees?|रुपये|रुपए))\s*[\d,.]+|[\d,.]+\s*(?:₹|\b(?:rs|inr|rupees?|lakh|lac|crore|रुपये|रुपए)\b)/iu.test(amount)) return true;
  // A bare amount replying to a price question is a quote, even without a
  // currency symbol. Technical readings with units are not bare amounts.
  const moneyReply = /^(?:(?:only|just|around|approx(?:imately)?|about|yes|haan)\s*[,.:=-]?\s*)?[\d][\d,]*(?:\.\d{1,2})?\s*(?:k|lakh|lac|crore)?\s*(?:only|final|negotiable|per\s+(?:day|month|hour))?[.!\s]*$/iu.test(amount);
  return moneyReply && recent.some((entry) => {
    const text = typeof entry === 'string' ? entry : entry?.text || '';
    return explicit.test(text) || valuation.test(text);
  });
}
