// DEMO ONLY. A rough stand-in so the screens can be tried without a backend.
// In the real app the server makes deterministic decisions first and uses AI
// only for messages that cannot be judged safely with local policy rules.
import { digitsOnly, squashed, findLinks, normalize, hasSensitiveLocation } from '../../shared/normalize.js';

const PROFANE = ['fuck', 'shit', 'bitch', 'asshole', 'bastard', 'madarchod', 'madharchod', 'behenchod', 'behan chod', 'bhosdi', 'bhosdike', 'chutiya', 'chutia', 'gandu', 'gand', 'gaand', 'harami', 'kamina', 'kutte', 'kutti', 'saala', 'sala', 'chud', 'chutya', 'chut', 'lund', 'laude', 'lode', 'randi', 'bkl', 'mkc', 'bc', 'mc', 'teri maa ki'];
const SEXUAL = ['nude', 'porn', 'sex video'];
const RATE_WORDS = /(\brate\b|\brates\b|rent\b|kiraya|\bprice\b|\bpricing\b|discount|quotation|\bquote\b|salary|tankhwah|per\s*(hour|day|month)|\bmonthly\b|kitna\s*lagta|₹|\brs\.?\b|\brupee|\blakh\b)/i;
const CONTACT_WORDS = /(whats\s*app|telegram|call me|phone me|my number|mobile no|upi|paytm|gpay|phonepe|\bdm me\b|contact me)/i;

export function demoModerate(text) {
  const raw = String(text || '');
  const clean = normalize(raw).toLowerCase();
  const sq = squashed(raw);
  if (PROFANE.some((w) => sq.includes(w))) return { v: 'block', c: 'abuse' };
  if (SEXUAL.some((w) => sq.includes(w.replace(/\s/g, '')))) return { v: 'block', c: 'sexual' };
  if (digitsOnly(raw).length >= 8) return { v: 'block', c: 'contact' };
  if (/[a-z0-9._%+-]+\s*(@|\bat\b)\s*[a-z0-9.-]+\s*(\.|\bdot\b)\s*[a-z]{2,}/i.test(clean)) return { v: 'block', c: 'contact' };
  if (CONTACT_WORDS.test(clean)) return { v: 'block', c: 'contact' };
  if (hasSensitiveLocation(raw)) return { v: 'block', c: 'location' };
  // Demo mode has no multilingual AI. Fail closed for non-Latin text instead
  // of pretending the lightweight local checker can safely judge every script.
  if (/[^\u0000-\u007f]/.test(raw)) return { v: 'hold', c: 'other' };
  if (findLinks(raw).length) return { v: 'block', c: 'link' };
  if (RATE_WORDS.test(raw) || RATE_WORDS.test(clean)) return { v: 'block', c: 'rates' };
  return { v: 'allow', c: null };
}

export const BLOCK_MESSAGES = {
  abuse: 'Abusive language is not allowed here.',
  sexual: 'Sexual content is not allowed here.',
  contact: 'Contact details cannot be shared here. Please ask RIGR to connect you.',
  link: 'Links cannot be shared in Community chat.',
  rates: "Rates can't be discussed here. Please ask RIGR.",
  business: 'Please do not name your own business here.',
  spam: 'This looks like spam.',
};
