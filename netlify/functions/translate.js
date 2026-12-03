import { authed, env, json, readJson, throttle } from './_lib.js';
import { underCap } from './_moderation.js';

const SYSTEM = `You translate short messages between English and everyday spoken Hindi for Indian heavy-equipment owners.
Rules:
- When translating to Hindi (targetLang="hi"), use simple, natural, daily-spoken Hindi in Devanagari script. Do NOT use formal or bookish Sanskritized Hindi. Keep common everyday English/technical words (like hydraulic, oil, filter, engine, excavator, JCB, crane, site, service, payment) natural as spoken in India.
- When translating to English (targetLang="en"), use clear, natural, everyday English.
- Return ONLY the translated text, with no quotes, labels, or explanation.`;

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const ctx = await authed(req);
  if (!ctx) return json({ error: 'Unauthorized' }, 401);
  if (!throttle(`tr:${ctx.user.id}`, 30, 60e3)) return json({ error: 'Slow down.' }, 429);

  const body = await readJson(req, 4096).catch(() => null);
  const text = String(body?.text || '').trim();
  const targetLang = body?.targetLang === 'en' ? 'en' : 'hi';
  if (!text || text.length > 2000) return json({ error: 'Invalid text' }, 400);

  const apiKey = env('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ error: 'Anthropic API key not configured' }, 503);
  if (!(await underCap())) return json({ error: 'Monthly translation limit reached' }, 429);

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: env('ANTHROPIC_MODEL', 'claude-haiku-5-5'),
        max_tokens: 400,
        temperature: 0.2,
        system: SYSTEM,
        messages: [{ role: 'user', content: `targetLang="${targetLang}"\n\n${text}` }],
      }),
    });
    if (!res.ok) return json({ error: 'Translation failed' }, 502);
    const data = await res.json();
    const out = (data?.content || []).map((c) => c.text || '').join('').trim();
    return json({ text: out || text });
  } catch {
    return json({ error: 'Translation failed' }, 502);
  }
};
