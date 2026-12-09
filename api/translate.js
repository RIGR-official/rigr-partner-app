import { authed, env, json, readJson, throttle } from '../server/_lib.js';
import { underCap } from '../server/_moderation.js';

const SYSTEM = `You translate short messages between English and everyday spoken Hindi for Indian heavy-equipment owners.
Rules:
- When translating to Hindi (targetLang="hi"), use simple, natural, daily-spoken Hindi in Devanagari script. Do NOT use formal or bookish Sanskritized Hindi. Keep common everyday English/technical words (like hydraulic, oil, filter, engine, excavator, JCB, crane, site, service, payment) natural as spoken in India.
- When translating to English (targetLang="en"), use clear, natural, everyday English.
- Return ONLY the translated text, with no quotes, labels, or explanation.`;

const trCache = new Map();

export async function POST(req) {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const ctx = await authed(req);
  if (!ctx) return json({ error: 'Unauthorized' }, 401);
  if (!throttle(`tr:${ctx.user.id}`, 30, 60e3)) return json({ error: 'Slow down.' }, 429);

  const body = await readJson(req, 4096).catch(() => null);
  const text = String(body?.text || '').trim();
  const targetLang = body?.targetLang === 'en' ? 'en' : 'hi';
  if (!text || text.length > 2000) return json({ error: 'Invalid text' }, 400);
  const cacheKey = `${targetLang}:${text}`;
  if (trCache.has(cacheKey)) return json({ text: trCache.get(cacheKey), cached: true });

  const apiKey = env('OPENAI_API_KEY');
  if (!apiKey) return json({ error: 'OpenAI API key not configured' }, 503);
  if (!(await underCap())) return json({ error: 'Monthly translation limit reached' }, 429);

  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: env('OPENAI_MODEL', 'gpt-4o-mini'),
        max_tokens: 400,
        temperature: 0.2,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: `targetLang="${targetLang}"\n\n${text}` },
        ],
      }),
    });
    if (!res.ok) return json({ error: 'Translation failed' }, 502);
    const data = await res.json();
    const out = (data?.choices?.[0]?.message?.content || '').trim();
    const result = out || text;
    trCache.set(cacheKey, result);
    return json({ text: result });
  } catch {
    return json({ error: 'Translation failed' }, 502);
  }
}
