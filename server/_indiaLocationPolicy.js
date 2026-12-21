import { INDIAN_STATES, INDIAN_DISTRICTS, INDIAN_MAIN_CITIES } from '../shared/indiaGeography.js';
import { hasDirectoryPlace, isCommonChatWord } from './_placeDirectory.js';
import { hasPlaceContext, isOrdinaryChatVocabulary } from './_chatVocabulary.js';

const escapeTerm = (term) => String(term)
  .normalize('NFKC')
  .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  .replace(/\s+/g, '\\s+');

const terms = [...new Set([
  ...INDIAN_STATES,
  ...INDIAN_DISTRICTS,
  ...INDIAN_MAIN_CITIES,
  // Locality aliases used in the RIGR operating area. These are intentionally
  // kept separate from the national city/district source list.
  'Bangalore', 'Gurgaon', 'Allahabad', 'Bombay', 'Calcutta', 'Madras', 'Mysore', 'Cochin',
])].sort((a, b) => b.length - a.length);

const geographyPattern = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${terms.map(escapeTerm).join('|')})(?:$|[^\\p{L}\\p{N}])`, 'iu');
const compactGeography = new Set(terms.map((term) => term.toLocaleLowerCase('en-IN').replace(/[^\p{L}\p{N}]/gu, '')));
const geographyWords = [...new Set(terms
  .flatMap((term) => term.toLocaleLowerCase('en-IN').split(/[^\p{L}\p{N}]+/u))
  .filter((word) => word.length >= 4))];
// Typo checks only compare words with the same first character and a nearby
// length. Index those candidates once instead of scanning every place word.
const typoCandidates = new Map();
for (const word of geographyWords) {
  const key = `${word[0]}:${word.length}`;
  if (!typoCandidates.has(key)) typoCandidates.set(key, []);
  typoCandidates.get(key).push(word);
}
const resultCache = new Map();
const RESULT_CACHE_LIMIT = 2000;

function withinEditDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMin = current[0];
    for (let j = 1; j <= b.length; j++) {
      const value = a[i - 1] === b[j - 1]
        ? previous[j - 1]
        : 1 + Math.min(previous[j - 1], previous[j], current[j - 1]);
      current[j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return false;
    previous = current;
  }
  return previous[b.length] <= max;
}

function hasMisspelledGeographyWord(value) {
  const words = value.toLocaleLowerCase('en-IN').match(/[\p{L}\p{M}]+/gu) || [];
  return words.some((word, index) => {
    if (word.length < 4 || isCommonChatWord(word)) return false;
    if (isOrdinaryChatVocabulary(word) &&
      !hasPlaceContext(words.slice(Math.max(0, index - 4), index).join(' '), words.slice(index + 1, index + 4).join(' '))) return false;
    const max = word.length >= 8 ? 2 : 1;
    for (let length = word.length - max; length <= word.length + max; length++) {
      const candidates = typoCandidates.get(`${word[0]}:${length}`) || [];
      if (candidates.some((candidate) => withinEditDistance(word, candidate, max))) return true;
    }
    return false;
  });
}

export const INDIA_GEOGRAPHY_COUNTS = Object.freeze({
  states: INDIAN_STATES.length,
  districts: INDIAN_DISTRICTS.length,
  cities: INDIAN_MAIN_CITIES.length,
});

export function hasIndianGeography(text, original = text) {
  const value = String(text || '');
  // Cache only immutable dictionary decisions, never context-sensitive pricing,
  // contact or AI verdicts. Keep original spelling in the key for number words.
  const key = JSON.stringify([value, String(original || '')]);
  if (resultCache.has(key)) {
    const hit = resultCache.get(key);
    resultCache.delete(key);
    resultCache.set(key, hit);
    return hit;
  }
  const result = checkIndianGeography(value, original);
  if (resultCache.size >= RESULT_CACHE_LIMIT) resultCache.delete(resultCache.keys().next().value);
  resultCache.set(key, result);
  return result;
}

function checkIndianGeography(value, original) {
  if (geographyPattern.test(value)) return true;
  // Use the original spelling before number-word replacement ("Ek", "Do", etc.).
  if (hasDirectoryPlace(original)) return true;

  // Catch evasion such as "d\\ne\\nl\\nh\\ni" or "n a w a d a" without
  // collapsing ordinary words such as "from" or "address" together.
  const tokens = value.normalize('NFKC').split(/\s+/u).filter(Boolean);
  let run = [];
  const flush = () => {
    if (run.length >= 4) {
      const joined = run.join('').toLocaleLowerCase('en-IN');
      if (compactGeography.has(joined) || hasDirectoryPlace(joined)) return true;
    }
    run = [];
    return false;
  };
  for (const token of tokens) {
    if (/^[\p{L}\p{N}]$/u.test(token)) run.push(token);
    else if (flush()) return true;
    else run = [];
  }
  return flush() || hasMisspelledGeographyWord(value);
}
