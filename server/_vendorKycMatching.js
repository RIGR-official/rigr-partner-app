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
  // Accept only a trailing administrative suffix, never missing premises or
  // an arbitrary subsequence. The shared prefix must retain a numbered
  // premises and enough named location detail to identify it.
  const suffix = source.slice(recorded.length).join(' ');
  const administrativeSuffix = /^(?:[\p{L}\p{M}]+ ){1,5}(?:andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|punjab|rajasthan|sikkim|tamil nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|delhi|jammu and kashmir|ladakh|chandigarh|puducherry|andaman and nicobar islands|lakshadweep|dadra and nagar haveli and daman and diu) [1-9]\d{5}$/u;
  const prefixMatches = recorded.every((token, i) => token === source[i]);
  const locationWords = new Set(['colony', 'road', 'street', 'nagar', 'vihar', 'village', 'layout', 'marg', 'sector']);
  const omittedPremises = /\b(?:flat|plot|unit|house|building|shop|floor|sector|block|tower|road|street|colony|village|layout|marg)\b/u;
  if (prefixMatches && recorded.length >= 8 && !registryPins.length &&
      recorded.some(token => locationWords.has(token)) &&
      source.filter(token => /\d/u.test(token) && !/^[1-9]\d{5}$/u.test(token)).join(' ') ===
        recorded.filter(token => /\d/u.test(token)).join(' ') &&
      administrativeSuffix.test(suffix) && !omittedPremises.test(suffix)) return 'match';
  return 'registry_less_detailed';
}

const proprietorSeparator = /\b(?:(?:sole|sol)[.\s]+)?(?:proprietor of|proprietorship|proprietress|proprietor|propr|prop)\b/u;
function bankTitleText(value) {
  let text = normalizeText(value).trim();
  // These are printed account-title decorations, not business-name words.
  for (let i = 0; i < 2; i++) text = text.replace(/^(?:for\b[\s:.-]*|m\s*\/\s*s[.\s]+)/u, '').trim();
  return text;
}

export function matchesBankBusiness(title, ...businessNames) {
  const text = bankTitleText(title);
  const withoutRole = text.replace(/\s+(?:(?:sole|sol)[.\s]+)?(?:proprietor|prop|authorized signatory)[.\s]*$/u, '');
  const keys = [businessNameKey(title), businessNameKey(text), businessNameKey(withoutRole)].filter(Boolean);
  return businessNames.some(name => !!businessNameKey(name) && keys.includes(businessNameKey(name)));
}

export function matchesBankPerson(title, person) {
  return !!exactNameKey(person) && ['exact', 'honorific', 'different_order'].includes(comparePerson(bankTitleText(title), person));
}

export function matchesProprietorBankTitle(title, proprietorName, ...businessNames) {
  if (!exactNameKey(proprietorName)) return false;
  const text = bankTitleText(title);
  const parts = text.split(proprietorSeparator);
  if (parts.length === 2) {
    return (matchesBankBusiness(parts[0], ...businessNames) && matchesBankPerson(parts[1], proprietorName)) ||
      (matchesBankBusiness(parts[1], ...businessNames) && matchesBankPerson(parts[0], proprietorName));
  }
  if (parts.length !== 1) return false;
  // A full known business plus a full known person is unambiguous even when
  // the cheque omits PROP. Every token must be accounted for.
  const keys = [exactNameKey(title), exactNameKey(text)], person = exactNameKey(proprietorName);
  return businessNames.some(name => {
    const business = exactNameKey(name);
    return !!business && keys.some(key => key === business + ' ' + person || key === person + ' ' + business);
  });
}

// Describe name differences. Bank matching permits complete-name order and
// honorific differences, while initials and missing name words stay unresolved.
export function comparePerson(left, right) {
  const a = exactNameKey(left), b = exactNameKey(right);
  if (!a || !b) return 'missing';
  if (a === b) return 'exact';
  const words = s => s.split(' ').sort().join(' ');
  if (words(a) === words(b)) return 'different_order';
  const untitled = s => s.replace(/^(mr|mrs|ms|dr|shri|smt|miss) /u, '');
  if (untitled(a) === untitled(b)) return 'honorific';
  const [short, long] = [a.split(' '), b.split(' ')].sort((x, y) => x.length - y.length);
  if (short.length >= 2 && short.length === long.length &&
      short.some((word, i) => word.length > 1 && word === long[i]) &&
      short.every((word, i) => word === long[i] ||
        (Math.min(word.length, long[i].length) === 1 && word[0] === long[i][0]))) return 'initial';
  if (short.length === 2 && long.length === 3 && short[0] === long[0] && short[1] === long[2]) return 'middle_name';
  const ocr = s => s.replace(/0/g, 'o').replace(/[1il]/g, 'l').replace(/5/g, 's').replace(/rn/g, 'm');
  if (ocr(a) === ocr(b)) return 'possible_ocr';
  if (/\p{Script=Latin}/u.test(a) !== /\p{Script=Latin}/u.test(b) &&
      [a, b].every(s => /\p{L}/u.test(s))) return 'different_script';
  return 'different';
}

export function inspectBankTitle(title, person, ...businesses) {
  const parts = bankTitleText(title).split(proprietorSeparator);
  const known = value => matchesBankBusiness(value, ...businesses);
  if (matchesProprietorBankTitle(title, person, ...businesses)) {
    return { composite: true, business: 'exact', person: 'exact', ambiguous: false };
  }
  if (parts.length === 2 && !exactNameKey(parts[1]) && known(parts[0])) {
    return { person: 'missing', business: 'exact', roleOnly: true };
  }
  if (parts.length === 1) {
    const joint = /&|\b(?:and|joint|or)\b/u.test(normalizeText(title));
    return { person: joint ? 'different' : matchesBankPerson(title, person) ? 'exact' : comparePerson(bankTitleText(title), person), business: known(title) ? 'exact' : 'different' };
  }
  if (parts.length !== 2) return { person: 'different', business: 'different', composite: true };
  const reversed = known(parts[1]) && !known(parts[0]);
  const business = known(parts[reversed ? 1 : 0]) ? 'exact' : 'different';
  const owner = parts[reversed ? 0 : 1];
  const multiple = /&|\b(?:and|joint|or)\b/u.test(owner);
  return { composite: true, business, person: multiple ? 'different' : comparePerson(owner, person),
    ambiguous: reversed || !matchesProprietorBankTitle(title, owner, ...businesses) };
}
