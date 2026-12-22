// Recognize a complete casual reply. The same clause can be used with or
// without an address word, then combined with other conversational clauses.
// The full phrase must match, so a greeting cannot mask a following address.
const addressWord = '(?:bhai|bahi|bhaiya|dost|bro|sir|ji)';
const subject = '(?:main|mai|tum|aap)';
const ending = '(?:hai|hain|ho|hu|hoon|h)';
const ongoing = '(?:raha|rahi|rahe|rha|rhi|rhe)';
const negative = '(?:na|nahi|nahin|nhi|ni)';
const wellbeing = '(?:thik|theek|badhiya|badiya|mast|accha|achha|acha|sahi|fine)';

const clauses = [
  // Greetings and short acknowledgements.
  'hi|hello|hey|namaste|namaskar|ha|han|haan|hanji|haanji|ok|okay|bilkul|yes|no|thanks|thank you|shukriya|dhanyavaad|waah|got it|all good|sounds good',
  `(?:${subject} )?kais[aei] ${ending}`,
  `(?:kais[aei]|kya) chal ${ongoing}(?: ${ending})?`,
  `(?:${subject} )?kya kar ${ongoing} ${ending}`,
  `kya haal(?: ${ending})?`,
  `(?:(?:${subject}|sab|sab kuch) )?${wellbeing}(?: ${ending})?`,
  // Nothing to add, reassurance and understanding.
  `(?:mujhe )?kuchh?(?: (?:bhi|khaas))? ${negative}(?: pata)?`,
  `koi (?:baat|dikkat|problem) ${negative}`,
  '(?:ab )?samajh(?: aa)? (?:gaya|gayi|gaye|aaya|aayi)',
  '(?:(?:tum|aap|aur) )?(?:bolo|batao|bol na|batao na)',
  '(?:bas )?aise hi',
];
const clause = `(?:(?:arre|are|arey|chal) )?(?:${addressWord} )?(?:${clauses.join('|')})(?: ${addressWord})?`;
const casualMessage = new RegExp(`^${clause}(?: (?:aur )?${clause}){0,2}$`);

// Map Hindi script onto the same grammatical roles as Roman Hindi.
const hindiTokens = new Map(Object.entries({
  'हाँ': 'haan', 'हां': 'haan', 'हाँजी': 'haanji', 'हांजी': 'haanji', 'भाई': 'bhai', 'भैया': 'bhaiya',
  'दोस्त': 'dost', 'जी': 'ji', 'नमस्ते': 'namaste', 'नमस्कार': 'namaskar', 'अरे': 'arre',
  'क्या': 'kya', 'कैसा': 'kaisa', 'कैसी': 'kaisi', 'कैसे': 'kaise', 'हाल': 'haal',
  'है': 'hai', 'हैं': 'hain', 'हो': 'ho', 'हूँ': 'hu', 'हूं': 'hu', 'मैं': 'main', 'आप': 'aap', 'तुम': 'tum',
  'चल': 'chal', 'कर': 'kar', 'रहा': 'raha', 'रही': 'rahi', 'रहे': 'rahe',
  'सब': 'sab', 'ठीक': 'theek', 'बढ़िया': 'badhiya', 'अच्छा': 'accha', 'सही': 'sahi', 'मस्त': 'mast',
  'कुछ': 'kuch', 'भी': 'bhi', 'खास': 'khaas', 'ख़ास': 'khaas', 'न': 'na', 'ना': 'na', 'नहीं': 'nahi',
  'मुझे': 'mujhe', 'पता': 'pata', 'कोई': 'koi', 'बात': 'baat', 'दिक्कत': 'dikkat',
  'अब': 'ab', 'समझ': 'samajh', 'आ': 'aa', 'गया': 'gaya', 'गयी': 'gayi', 'गई': 'gayi',
  'गए': 'gaye', 'आया': 'aaya', 'आई': 'aayi', 'और': 'aur', 'बताओ': 'batao', 'बोलो': 'bolo',
  'बोल': 'bol', 'धन्यवाद': 'dhanyavaad', 'शुक्रिया': 'shukriya', 'बिल्कुल': 'bilkul',
  'वाह': 'waah', 'बस': 'bas', 'ऐसे': 'aise', 'ही': 'hi',
}).map(([word, role]) => [word.normalize('NFKC'), role]));

// Return the leading mentions so they can still go through the location lookup.
// Return null whenever the rest has any unrecognized words or punctuation.
export function casualChatMentions(text) {
  const mentions = text.match(/^(?:@[\p{L}\p{N}_]+\s+){1,3}/u)?.[0] || '';
  const phrase = text.slice(mentions.length).normalize('NFKC').toLowerCase()
    .replace(/[\s,.!?।]+/gu, ' ').trim();
  const words = phrase.split(' ');
  if (phrase.length > 160 || words.length > 20) return null;
  const transliterated = words.map(word => hindiTokens.get(word) || word).join(' ');
  return casualMessage.test(transliterated) ? mentions : null;
}
