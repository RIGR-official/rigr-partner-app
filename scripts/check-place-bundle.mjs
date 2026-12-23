import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MAGIC } from '../server/_placeKeys.js';
import { hasDirectoryPlace } from '../server/_placeDirectory.js';

// Exercise a real lookup so a missing server asset fails the build.
if (!hasDirectoryPlace('Adho Majra')) throw new Error('India place directory lookup failed');
const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const included = config.functions?.['api/*.js']?.includeFiles;
const patterns = typeof included === 'string' && included.startsWith('{') && included.endsWith('}')
  ? included.slice(1, -1).split(',') : [included];
if (!patterns.includes('server/data/india-places.bin')) {
  throw new Error('Include the India place directory in the Vercel API function');
}

const encoded = Buffer.from(MAGIC).toString('base64').slice(0, 10);
for (const entry of readdirSync(config.outputDirectory, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const data = readFileSync(path);
  if (/india-places.*\.(bin|json)$/i.test(entry.name) || data.includes(MAGIC) || data.includes(encoded)) {
    throw new Error('Backend location data found in frontend output: ' + path);
  }
}
console.log('India directory loaded on the server and excluded from frontend output.');
