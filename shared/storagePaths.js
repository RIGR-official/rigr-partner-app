// Validate object-key segments without confusing dots inside filenames with traversal.
export function isSafeStoragePath(path, ownerId) {
  if (typeof path !== 'string' || !path || path.length > 1024 ||
      /[\\\u0000-\u001f\u007f%?#]/u.test(path)) return false;
  if (!path.split('/').every(segment => segment && segment !== '.' && segment !== '..')) return false;
  return ownerId === undefined || (typeof ownerId === 'string' && path.startsWith(ownerId + '/'));
}
