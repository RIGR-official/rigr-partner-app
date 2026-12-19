// Rebuild only when intentionally updating the additive number-word policy.
// Source: Unicode CLDR rule-based number formatting, Unicode-3.0 license.
import { writeFile } from 'node:fs/promises';

const locales = ['en', 'hi', 'mr', 'bn', 'gu', 'pa', 'or', 'ta', 'te', 'kn', 'ml', 'ur', 'ne'];
const api = await fetch('https://api.github.com/repos/unicode-org/cldr/commits/main', { headers: { 'user-agent': 'RIGR-dictionary-build' } });
if (!api.ok) throw new Error('Could not resolve the CLDR source revision');
const revision = (await api.json()).sha;
if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Invalid CLDR revision');
const words = {};
for (const locale of locales) {
  const response = await fetch(`https://raw.githubusercontent.com/unicode-org/cldr/${revision}/common/rbnf/${locale}.xml`);
  if (!response.ok) throw new Error(`Could not load CLDR ${locale}`);
  const xml = await response.text();
  const terms = new Set();
  for (const block of xml.matchAll(/%spellout-(?:cardinal|numbering)(?:-[a-z-]+)?:\s*([\s\S]*?)(?=\n%|\]\]>|$)/g)) {
    for (const rule of block[1].matchAll(/^\s*\d+(?:\/\d+)?:\s*([^;]+);/gm)) {
      const literal = rule[1].replace(/=%[^=]+=/g, ' ');
      for (const match of literal.matchAll(/[\p{L}\p{M}]+/gu)) {
        const term = match[0].normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
        if ((locale === 'en' || /[^\x00-\x7F]/u.test(term)) && !['cardinal', 'one', 'other'].includes(term)) terms.add(term);
      }
    }
  }
  if (locale === 'en') {
    for (const syntaxWord of ['and', 'commas', 'd', 'year']) terms.delete(syntaxWord);
    terms.add('one');
  }
  if (terms.size < 10) throw new Error(`Incomplete number-word data for ${locale}`);
  words[locale] = [...terms].sort();
}
const license = await fetch(`https://raw.githubusercontent.com/unicode-org/cldr/${revision}/LICENSE`);
if (!license.ok) throw new Error('Could not fetch the Unicode license');
await writeFile(new URL('../server/data/number-words.LICENSE.txt', import.meta.url), await license.text());
await writeFile(new URL('../server/data/number-words.js', import.meta.url), '// Derived from Unicode CLDR; Unicode-3.0 license in number-words.LICENSE.txt.\nexport default ' + JSON.stringify({ source: 'Unicode CLDR RBNF', revision, license: 'Unicode-3.0', words }, null, 2) + ';\n');
console.log(JSON.stringify({ revision, counts: Object.fromEntries(Object.entries(words).map(([locale, values]) => [locale, values.length])) }));
