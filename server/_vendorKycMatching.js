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

export function compareGstAddress(certificate, registry) {
  const certificateKey = gstAddressKey(certificate);
  const registryKey = gstAddressKey(registry);
  if (!certificateKey || !registryKey) return 'mismatch';
  if (certificateKey === registryKey) return 'match';

  // A shorter registry record is only evidence for staff review. Retain
  // all numeric tokens and never treat missing tokens as an exact match.
  const source = certificateKey.split(' ');
  const recorded = registryKey.split(' ');
  if (recorded.length < 6 || recorded.length >= source.length || recorded.length * 2 < source.length ||
      !recorded.some(token => /\d/u.test(token))) return 'mismatch';
  const pins = tokens => tokens.filter(token => /^[1-9]\d{5}$/u.test(token));
  const certificatePins = pins(source);
  const registryPins = pins(recorded);
  if (registryPins.length && registryPins.join(' ') !== certificatePins.join(' ')) return 'mismatch';
  let from = 0;
  for (const token of recorded) {
    const position = source.indexOf(token, from);
    if (position < 0) return 'mismatch';
    from = position + 1;
  }
  return 'registry_less_detailed';
}

export function matchesProprietorBankTitle(title, proprietorName, ...businessNames) {
  const parts = normalizeText(title).split(/\b(?:(?:sole|sol)[.\s]+)?(?:proprietor|prop)\b/u);
  if (parts.length !== 2 || !proprietorName || exactNameKey(parts[1]) !== exactNameKey(proprietorName)) return false;
  const businessKey = businessNameKey(parts[0]);
  return !!businessKey && businessNames.some(name => businessNameKey(name) === businessKey);
}
