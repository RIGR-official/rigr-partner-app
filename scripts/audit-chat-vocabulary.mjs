import { readFile } from 'node:fs/promises';
import { hasIndianGeography } from '../server/_indiaLocationPolicy.js';
import { hasDirectoryPlace } from '../server/_placeDirectory.js';
import { hasCompanyName, needsCompanyNameReview } from '../server/_companyNamePolicy.js';
import { normalize } from '../shared/normalize.js';
import { INDIAN_STATES, INDIAN_DISTRICTS, INDIAN_MAIN_CITIES } from '../shared/indiaGeography.js';

const wordList = process.argv[2];
if (!wordList) {
  console.error('Usage: node scripts/audit-chat-vocabulary.mjs <google-10000-english-no-swears.txt>');
  process.exit(1);
}
const words = [...new Set((await readFile(wordList, 'utf8')).split(/\s+/u).filter(word => /^[a-z]+$/.test(word)))];
if (!words.length) throw new Error('The vocabulary file has no lowercase English words.');
const exactNames = new Set([
  ...INDIAN_STATES, ...INDIAN_DISTRICTS, ...INDIAN_MAIN_CITIES,
  'Bangalore', 'Gurgaon', 'Allahabad', 'Bombay', 'Calcutta', 'Madras', 'Mysore', 'Cochin',
].map(word => word.toLowerCase()));

function scan(vocabulary) {
  const candidates = { approximateLocation: [], exactLocation: [], companyReview: [], companyBlock: [] };
  for (const word of vocabulary) {
    const normalized = normalize(word);
    if (hasIndianGeography(normalized, word)) {
      const kind = exactNames.has(normalized) || hasDirectoryPlace(word) ? 'exactLocation' : 'approximateLocation';
      candidates[kind].push(word);
    } else if (hasCompanyName(word)) {
      candidates.companyBlock.push(word);
    } else if (needsCompanyNameReview(word)) {
      candidates.companyReview.push(word);
    }
  }
  return {
    tested: vocabulary.length,
    counts: Object.fromEntries(Object.entries(candidates).map(([kind, matches]) => [kind, matches.length])),
    candidates,
  };
}

console.log(JSON.stringify({
  scope: 'Standalone location and company heuristics. Candidates need human review. No AI calls or writes.',
  top1000: scan(words.slice(0, 1000)),
  corpus: scan(words),
}, null, 2));
