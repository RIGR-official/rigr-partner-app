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

### Business-name patterns

The [complete server-side dictionary](../server/data/company-name-patterns.js) lists the exact endings, prefixes, abbreviations and regional spellings. It supplies descriptors for matching business names such as `Sharma Solutions`, `Sharma Tech`, and `M/s Sharma`. It does not contain a list of registered businesses.

| Pattern family | Examples |
|---|---|
| Legal endings | Private Limited, Pvt. Ltd., LLP, Limited Liability Partnership, Producer Company Limited, Nidhi Limited |
| Ownership and trading names | & Co., and Sons, Brothers, Associates, Group, Holdings, Enterprises, Ventures |
| Technology | Solutions, Tech, Technologies, Infotech, Software Services, Systems, Automation, Labs |
| Engineering and equipment | Engineering Works, Fabricators, Machine Tools, Equipment Rentals, Earthmovers, Hydraulics |
| Construction and infrastructure | Contractors, Builders, Developers, Infra, Infratech, EPC, Projects, Realty |
| Commerce and logistics | Trading, Traders, Distributors, Impex, Exports, Overseas, Logistics, Transport |
| Professional and business services | Consulting, Advisory, Facility Services, Security Services, Staffing, Financial Services |
| Industry descriptors | Agro Industries, Foods, Textiles, Chemicals, Renewables, Pharmaceuticals, Packaging |
| Organizations | Foundation, Association, Federation, Council, Chambers, Sansthan, Pratishthan |
| Prefixes | M/s, Messrs, Shri, Shree, Sri, Global, Bharat, Hindustan |
| Regional spellings | टेक, सॉल्यूशंस, ट्रेडर्स, টেক, ટ્રેડર્સ, ਇੰਜੀਨੀਅਰਿੰਗ, டெக், టెక్, ಟೆಕ್, ടെക്, ٹیک |
| Short forms used in names | Inst., Instt., Assn., Fdn., Mfg., Engg. Wks., Solns., Trdg., Constr., Intl., Hldgs. |
| Split or misspelled endings used in names | i n s t, in st, insti tute, instute, solushns, solu shns, asso c, eng g |

The server blocks identifiable names supported by the dictionary and sends ambiguous names to the existing custom classifier. A generic descriptor, a business prefix or an honorific alone does not identify a company. Examples such as `looking for solutions`, `hydraulic systems` and `Sharma works on the pump` are covered by the false-positive tests. Punctuation, case, letter spacing, connected surnames and common spelling variants are handled locally when they still identify a name.

Indian legal naming references include the Companies Act, the Companies (Incorporation) Rules and MCA's guidance on Section 8 entities. Exchange filings supply examples of descriptive names across industries. [Companies Act, section 4](https://www.indiacode.nic.in/bitstream/123456789/2114/5/A2013-18.pdf#page=28), [Indian naming rules](https://indiacode.gov.in/server/api/core/bitstreams/14234cd4-3c12-4129-b4c4-08a8fa6f9c8e/content#page=7), [MCA name reservation advisory](https://www.mca.gov.in/bin/dms/getdocument?mds=Yyau8%252FQveEEgOSo722nczw%253D%253D&type=open#page=5), [NSE technology filing](https://nsearchives.nseindia.com/corporate/3IINFOTECHLTD_24092025184846_finalletterofoffer.pdf#page=76), [BSE infrastructure filing](https://www.bseindia.com/xml-data/corpfiling/AttachHis/c821b16c-1fbb-4557-b480-f44fc0ddf876.pdf#page=7).

### Vocabulary audit

Run `node scripts/audit-chat-vocabulary.mjs <path-to-word-list>` with the public [English frequency list](https://github.com/first20hours/google-10000-english/blob/master/google-10000-english-no-swears.txt). The script reports standalone location and company candidates without calling AI. Review candidates in sentences before adding them to the ordinary vocabulary. The location directory stays intact, and geographic context can still make a shared word such as `Wiring` a location match.

Run `node --test tests/chat-vocabulary.test.js` for paired English, Hinglish, and equipment cases. The test covers ordinary repairs and commercially or geographically identifiable near-matches. The public frequency list is only an audit input.
