import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { BUCKETS, MAGIC, MAX_WORDS, placeBucket, placeKey } from './_placeKeys.js';
import { hasPlaceContext, isOrdinaryChatVocabulary } from './_chatVocabulary.js';

// Do not pay the directory's memory/startup cost on non-chat API calls.
let directory;
const cache = new Map();
function namesFor(word) {
  const bucket = placeBucket(word);
  let names = cache.get(bucket);
  if (names) {
    cache.delete(bucket);
  } else {
    if (!directory) {
      const data = readFileSync(new URL('./data/india-places.bin', import.meta.url));
      if (data.toString('ascii', 0, 8) !== MAGIC || data.readUInt32LE(8 + BUCKETS * 4) !== data.length) {
        throw new Error('Invalid India place directory');
      }
      directory = data;
    }
    const offset = 8 + 4 * bucket;
    const compressed = directory.subarray(directory.readUInt32LE(offset), directory.readUInt32LE(offset + 4));
    names = new Set(gunzipSync(compressed).toString('utf8').split('\n'));
    if (cache.size >= 96) cache.delete(cache.keys().next().value);
  }
  cache.set(bucket, names);
  return names;
}

// Many villages share names with normal English, Hindi and Hinglish words.
// Only suppress single-word collisions. "Green Park" still matches as a phrase.
const common = new Set((
  'the are need do than any some sure has can had how did does put got get let use more for there their under over along ' +
  'been from change check with must this that about will what when nice done made thing make after before around ' +
  'hello hey good fine thank thanks okay please help sir yes not new old well morning night day now out all ' +
  'kya aap hai hain karo karna kar karte bhai bhaiya badhiya badiya thik theek kam kaam hume mera meri mein mai ' +
  'main chal raha rahi rha par per sahi thoda bhi nahi hona kahan kitna aisa badal abhi mangta maal tel pani ' +
  'chala konsa jana aur bas karwa bata ghar mil ham hum sath tha thi chalti kal karwana garam thanda maan sakta ' +
  'baat bol karne acha bahut nahi chahiye mujhe lena dena dekh kaise wala wale aaj kab kaha achha naam sab ' +
  'chahta pata milti batana krta baar lenge koi tik hamara saath karen sakte ' +
  'काम एक और करना रही बात देना बता थोडा थोड़ा गया मशीन राम जी भाई ठीक तेल पानी नहीं चाहिए आप देख कैसे है मेरी मेरा धुआं ' +
  'tipper spare digger workshop bank number post turn north part normal pillar rule metal chain mode ton same manual photo dalna kare din ' +
  'parked karti kharidi tank lete block digging पुरानी ' +
  'khali chalana karta shuru saman naya kharab bahar aata lao hindi english ' +
  'power service model rate sale gear kit boom check air fan cap red green big bad private shop ground garden ' +
  'side top fast open net line cool run seal set general tata cat sany mahindra bajaj ram ravi raj singh kumar ganesh sharma ali'
).split(/\s+/));
export const isCommonChatWord = word => common.has(word);

const beforePlace = new Set(['from', 'at', 'in', 'near', 'village', 'gaon', 'ग्राम', 'गांव', 'गाँव']);
const afterPlace = new Set(['mein', 'se', 'gaon', 'village', 'district', 'में', 'से', 'गांव', 'गाँव']);

export function hasDirectoryPlace(text) {
  const words = placeKey(text).split(' ');
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (!word) continue;
    const names = namesFor(word);
    const contextual = beforePlace.has(words[i - 1]) || afterPlace.has(words[i + 1]);
    if (names.has(word) && !isCommonChatWord(word)) {
      if (isOrdinaryChatVocabulary(word)) {
        if (hasPlaceContext(words.slice(Math.max(0, i - 4), i).join(' '), words.slice(i + 1, i + 4).join(' '))) return true;
      } else if (word.length >= 4 || contextual || (word.length >= 3 && words.length === 1)) return true;
    }
    let phrase = word;
    for (let j = i + 1; j < words.length && j < i + MAX_WORDS; j++) {
      phrase += ' ' + words[j];
      if (names.has(phrase)) return true;
    }
  }
  return false;
}
