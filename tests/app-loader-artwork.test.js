import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import sharp from 'sharp';

test('completed animated R exactly matches the unmasked official vector without a fill-in layer', async () => {
  const result = await build({ stdin: { resolveDir: process.cwd(), loader: 'jsx', contents: `import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import Loader from './src/components/RigrAppLoader.jsx';export const html=renderToStaticMarkup(<Loader phase="loading"/>);` }, jsx: 'automatic', bundle: true, platform: 'node', format: 'cjs', write: false });
  const module = { exports: {} };new Function('require', 'module', 'exports', result.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
  const svg = module.exports.html.match(/<svg[\s\S]*?<\/svg>/)[0].replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="920" ');
  const officialR = readFileSync('public/rigr-logo-white.svg', 'utf8').match(/<path d="([^"]+)"/)[1];
  assert.ok(module.exports.html.includes('d="' + officialR + '"'), 'Use the exact official logo path.');
  const reference = svg.replace(/ mask="url\([^"]+\)"/g, '');
  const actual = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
  const expected = await sharp(Buffer.from(reference)).ensureAlpha().raw().toBuffer();
  let differences=0; for(let i=0;i<actual.length;i++)if(actual[i]!==expected[i])differences++;
  assert.equal(differences,0,'The final mask must reveal every original edge, with no late fill patch.');
  assert.ok(!module.exports.html.includes('rigr-loader-complete'));
  const paths = [...module.exports.html.matchAll(/class="rigr-loader-(?:draw|leg)" d="([^"]+)"/g)].map(match => match[1]);
  assert.equal(paths.length, 2);
  assert.ok(paths.every(path => (path.match(/M/g) || []).length === 1), 'Reveal strokes must not have disconnected subpaths.');
});
