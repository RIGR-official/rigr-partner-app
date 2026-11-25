// Screens are written in English. hi.js holds the Hindi (everyday words). The English text is the key.
// A small DOM pass translates every screen, so no text is missed; t() is still used where the text is built in code.
import { useSyncExternalStore } from 'react';
import { HI, HI_PATTERNS } from './hi.js';

const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
const HIL = Object.fromEntries(Object.entries(HI).map(([k, v]) => [norm(k), v]));

let lang = 'en';
try { lang = localStorage.getItem('rigr_lang') || 'en'; } catch { /* ignore */ }
const subs = new Set();
export function setLang(l) {
  lang = l;
  try { localStorage.setItem('rigr_lang', l); } catch { /* ignore */ }
  subs.forEach((f) => f());
  applyAll();
}
export const getLang = () => lang;

function lookup(en) {
  const key = norm(en);
  if (!key) return null;
  if (HIL[key]) return HIL[key];
  for (const [re, fn] of HI_PATTERNS) {
    const m = String(en).trim().match(re);
    if (m) return fn(m);
  }
  return null;
}
export function t(en) { return lang === 'hi' ? lookup(en) || en : en; }
export function useLang() {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => lang);
}

// ---- DOM pass (text nodes and a few attributes) ----
const textRec = new WeakMap(); // node -> { en, hi }
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const attrRec = new WeakMap(); // element -> { attr: { en, hi } }
let busy = false;

function doText(node) {
  const v = node.nodeValue;
  const rec = textRec.get(node);
  if (lang !== 'hi') { if (rec && v === rec.hi) node.nodeValue = rec.en; textRec.delete(node); return; }
  if (rec && v === rec.hi) return;
  const lead = v.match(/^\s*/)[0]; const trail = v.match(/\s*$/)[0];
  const hi = lookup(v);
  if (hi) { const out = lead + hi + trail; textRec.set(node, { en: v, hi: out }); node.nodeValue = out; } else textRec.delete(node);
}
function doAttrs(el) {
  let rec = attrRec.get(el);
  for (const a of ATTRS) {
    const v = el.getAttribute?.(a);
    if (v == null) continue;
    const r = rec?.[a];
    if (lang !== 'hi') { if (r && v === r.hi) el.setAttribute(a, r.en); if (rec) delete rec[a]; continue; }
    if (r && v === r.hi) continue;
    const hi = lookup(v);
    if (hi) { rec = rec || {}; rec[a] = { en: v, hi }; attrRec.set(el, rec); el.setAttribute(a, hi); } else if (rec) delete rec[a];
  }
}
function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) { doText(root); return; }
  if (root.nodeType !== 1) return;
  const tag = root.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || root.hasAttribute('data-no-translate')) return;
  doAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let n = w.nextNode();
  while (n) {
    if (n.nodeType === 3) doText(n);
    else if (!(n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.hasAttribute('data-no-translate'))) doAttrs(n);
    n = w.nextNode();
  }
}
function applyAll() {
  if (typeof document === 'undefined' || !document.body) return;
  busy = true; walk(document.body); busy = false;
  document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
}
export function startTranslator() {
  if (typeof document === 'undefined' || !document.body) return;
  applyAll();
  new MutationObserver((list) => {
    if (busy) return;
    busy = true;
    try {
      for (const m of list) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doAttrs(m.target);
        else m.addedNodes.forEach(walk);
      }
    } finally { busy = false; }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
