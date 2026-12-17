// The importer and message checker must use the same Unicode and word rules.
export const BUCKETS = 1024;
export const MAX_WORDS = 12;
export const MAGIC = 'RIGRLOC1';

export function placeKey(value) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/\p{Cf}/gu, '')
    .replace(/(?![a-z])\p{Script=Latin}\p{M}*/gu, ch => ch.normalize('NFD').replace(/\p{M}/gu, ''))
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

// Hash only the first word. Each bucket still stores and compares full names.
export function placeBucket(key) {
  let hash = 5381;
  for (let i = 0; i < key.length && key[i] !== ' '; i++) {
    hash = Math.imul(hash, 33) ^ key.charCodeAt(i);
  }
  return hash & (BUCKETS - 1);
}
