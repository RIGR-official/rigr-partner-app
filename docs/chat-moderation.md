# Strict Community moderation

The supplied strict prompt is preserved in `server/_chatModerationPrompt.js` and appended to the original system prompt in `server/_moderation.js`. A short compatibility note keeps the existing JSON schema, location and pricing restrictions, technical-part location exceptions and in-app aliases.

The original prompt-only addition preserved the hardcoded keywords and routing. Subsequent requested number-word and company-name additions are separate checks described below; they do not rewrite the original keyword lists or place dictionary.

The additional prompt applies when the flow invokes the custom AI classifier. Local checks block known restricted content first. Company-looking messages can now explicitly require the custom classifier; other messages retain the original provider selection.

Existing audit tables and category mappings are reused; this change requires no SQL migration.

The prompt can make AI-reviewed messages more restrictive, and cannot guarantee detection of every invented spelling or language.

## Written-number addition

`server/_numberWordPolicy.js` adds a separate local written-number check before the existing local allow path. The old keyword lists and `NUMBER_WORDS` mappings remain unchanged. It blocks number words such as hundred, thousand and fourty thousand, regional cardinal spellings, common Roman transliterations and number-word compounds without waiting for OpenAI. Existing pricing, geography, contact, authentication, persistence and notification logic remains in place.

The checked-in data in `server/data/number-words.js` is generated from the pinned Unicode CLDR revision recorded in the module. It covers English, Hindi, Marathi, Bengali, Gujarati, Punjabi, Odia, Tamil, Telugu, Kannada, Malayalam, Urdu and Nepali, with additional transliteration/typo aliases in the policy module. The upstream Unicode-3.0 license is included alongside it. Run `node scripts/build-number-word-dictionary.mjs` only to intentionally update that source data; moderation makes no runtime requests for dictionary data.

Coverage is dictionary-based; the 13 locale dictionaries do not establish support for every Indian language, dialect or invented spelling. The additional AI prompt also explicitly rejects number words in other languages when the existing flow invokes AI.

The separate phonetic-number rule catches omitted-vowel forms such as thusnd, thrty k, hndrd and frty. It uses a small set of number stems rather than fuzzy-matching the full place or number dictionaries. Limited edit-distance matching and ambiguous homophones (won, too, for, ate) require a short number-like reply plus pricing/contact context or an amount suffix. Ordinary technical words such as filter, thrust, tank and thirsty are regression-tested. Narrow generic value enquiries are also treated as pricing requests, while explicit pressure/sensor-value questions are preserved.

## Company-name addition

`server/_companyNamePolicy.js` blocks known company identifiers, explicit phonetic aliases, separated letters, common leetspeak, legal forms such as pvt/ltd/LLP, and brand/model combinations. Tata and RIGR are included; manufacturer names are no longer exempt merely because the surrounding discussion is technical. Short names use explicit aliases rather than broad fuzzy matching, which would confuse data/Tata and other normal words.

Unfamiliar standalone names, acronyms and short company-looking phrases require the custom classifier even when the generic safety endpoint says SAFE. Common technical vocabulary and in-app aliases are preserved. The prompt explicitly gives the company restriction priority over its older equipment-brand exception. Existing business-category audit storage is reused; no SQL migration is needed. A finite name list and classifier cannot guarantee detection of every company name or invented phonetic spelling.
