const normalizeText = value => String(value || '').normalize('NFKC').toLowerCase();
export const exactNameKey = value => normalizeText(value).replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();

export function businessNameKey(value) {
  const text = normalizeText(value).replace(/^\s*m\s*\/\s*s[.\s]+/u, '').replace(/&/g, ' and ');
  return exactNameKey(text)
    .replace(/(?<=\S )pvt (?=(?:ltd|limited)$)/u, 'private ')
    .replace(/(?<=\S )ltd$/u, 'limited')
    .replace(/(?<=\S )(?:l l p|limited liability partnership)$/u, 'llp');
}

const addressWords = {
  rd: 'road', flr: 'floor', bldg: 'building', apt: 'apartment', dist: 'district',
  opp: 'opposite', nr: 'near', hwy: 'highway', sec: 'sector',
};

function gstAddressKey(value) {
  // Preserve separators inside unit identifiers. Plot 12/3 and plot 12-3
  // can identify different premises, even when every other token matches.
  const text = normalizeText(value)
    .replace(/(?<=\d)\s*([/-])\s*(?=\d)/gu, '$1')
    .replace(/\b(flat|plot|unit|house|building|shop|floor|sector|sec)\s*-\s*(?=[a-z]*\d)/gu, '$1 ');
  const words = text.match(/[\p{L}\p{N}\p{M}]+(?:[/-][\p{L}\p{N}\p{M}]+)*/gu) || [];
  return words.map(word => Object.hasOwn(addressWords, word) ? addressWords[word] : word)
    .join(' ')
    .replace(/\b(flat|plot|unit|house|building|shop|floor|sector) (?:no|number) (?=[a-z]*\d)/gu, '$1 ')
    .replace(/\bpin(?: ?code)? (?=\d{6}\b)/gu, '')
    .replace(/(?<=\S) india$/u, '');
}

export function matchesGstAddress(certificate, registry) {
  const address = gstAddressKey(certificate);
  return !!address && address === gstAddressKey(registry);
}
