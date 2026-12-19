import { performance } from 'node:perf_hooks';
import { moderate } from '../server/_moderation.js';

// No messages, audit events, accounts or provider calls are created here.
// Every example must be decided locally; fail if that contract changes.
process.env.OPENAI_API_KEY = '';
const cases = [
  ['normal', 'Check the hydraulic filter', 'allow'],
  ['normal', 'Please inspect the pump and replace the damaged seal', 'allow'],
  ['normal', 'Bhai machine kaam nahi kar rahi hai', 'allow'],
  ['dictionary', 'Excavator Adho Majra', 'block'],
  ['dictionary', 'Chhabianu', 'block'],
  ['dictionary', 'बैजनाथपुर', 'block'],
  ['dictionary', 'delhii', 'block'],
];
const samples = { normal: [], dictionary: [] };
const cold = [];
for (let round = 0; round <= 200; round++) {
  for (const [kind, text, expected] of cases) {
    const start = performance.now();
    const result = await moderate(text);
    const ms = performance.now() - start;
    if (result.v !== expected) throw new Error(`Unexpected ${kind} verdict: ${result.v}`);
    if (round === 0) cold.push({ kind, ms: Number(ms.toFixed(3)) });
    else samples[kind].push(ms);
  }
}
const summary = values => {
  const sorted = values.toSorted((a, b) => a - b);
  const at = p => Number(sorted[Math.ceil(p * sorted.length) - 1].toFixed(3));
  return { samples: sorted.length, minMs: Number(sorted[0].toFixed(3)), p50Ms: at(.5), p95Ms: at(.95), maxMs: at(1) };
};
console.log(JSON.stringify({ scope: 'Local moderation only; excludes HTTP, auth and Supabase', firstPass: cold, warm: Object.fromEntries(Object.entries(samples).map(([kind, values]) => [kind, summary(values)])) }, null, 2));
