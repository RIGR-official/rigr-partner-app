// English is the source text. Hindi is available offline and the server can
// refresh app-owned copy from the interface catalogue.
import { useSyncExternalStore } from 'react';
import { HI, HI_PATTERNS } from './hi.js';
import { db } from './db.js';
import { INTERFACE_COPY, INTERFACE_BATCH_SIZE } from '../../shared/interfaceCopy.js';

const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
const HIL = new Map(Object.entries({ ...HI, ...INTERFACE_COPY }).map(([k, v]) => [norm(k), v]));
const remote = new Map();

let lang = 'en';
try { lang = localStorage.getItem('rigr_lang') || 'en'; } catch { /* ignore */ }
const subs = new Set();
let version = 0;
let loadingCopy = null;

function publish() {
  version++;
  subs.forEach((f) => f());
  applyAll();
}

export function setLang(l) {
  lang = l;
  try { localStorage.setItem('rigr_lang', l); } catch { /* ignore */ }
  publish();
}
export const getLang = () => lang;

export function loadInterfaceTranslations() {
  if (lang !== 'hi' || db.mode === 'demo') return;
  if (loadingCopy) return loadingCopy;
  const keys = Object.keys(INTERFACE_COPY).filter((key) => !remote.has(norm(key)));
  if (!keys.length) return;
  const requests = [];
  for (let i = 0; i < keys.length; i += INTERFACE_BATCH_SIZE) {
    requests.push(db.callFn('translate-interface', { target_language: 'hi', keys: keys.slice(i, i + INTERFACE_BATCH_SIZE) }));
  }
  loadingCopy = Promise.allSettled(requests).then((results) => {
    let changed = false;
    for (const result of results) {
      if (result.status !== 'fulfilled' || result.value?.target_language !== 'hi' || !Array.isArray(result.value.translations)) continue;
      for (const { key, text } of result.value.translations) {
        if (Object.hasOwn(INTERFACE_COPY, key) && typeof text === 'string' && text.trim()) {
          remote.set(norm(key), text);
          changed ||= text !== INTERFACE_COPY[key];
        }
      }
    }
    if (lang === 'hi' && changed) publish();
  }).finally(() => { loadingCopy = null; });
  return loadingCopy;
}

function lookup(en) {
  const key = norm(en);
  if (!key) return null;
  const translated = remote.get(key) ?? HIL.get(key);
  if (translated) return translated;
  for (const [re, fn] of HI_PATTERNS) {
    const m = String(en).trim().match(re);
    if (m) return fn(m);
  }
  return null;
}
export function t(en) { return lang === 'hi' ? lookup(en) || en : en; }
export function useLang() {
  useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => version);
  return lang;
}

// ---- DOM pass (text nodes and a few attributes) ----
const textRec = new WeakMap(); // node -> { en, hi }
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const attrRec = new WeakMap(); // element -> { attr: { en, hi } }
const EXCLUDED = 'script, style, [data-no-translate], [translate="no"], [contenteditable]:not([contenteditable="false"])';
let busy = false;

function doText(node) {
  const v = node.nodeValue;
  const rec = textRec.get(node);
  if (lang !== 'hi') { if (rec && v === rec.hi) node.nodeValue = rec.en; textRec.delete(node); return; }
  const parent = node.parentElement;
  if (parent?.closest(EXCLUDED) || parent?.tagName === 'TEXTAREA') return;
  const en = rec && v === rec.hi ? rec.en : v;
  const hi = lookup(en);
  if (!hi) { textRec.delete(node); return; }
  const out = en.match(/^\s*/)[0] + hi + en.match(/\s*$/)[0];
  if (parent?.tagName === 'OPTION' && !parent.hasAttribute('value')) parent.value = parent.text;
  textRec.set(node, { en, hi: out });
  if (v !== out) node.nodeValue = out;
}
function doAttrs(el) {
  if (el.closest(EXCLUDED)) return;
  let rec = attrRec.get(el);
  for (const a of ATTRS) {
    const v = el.getAttribute?.(a);
    if (v == null) continue;
    const r = rec?.[a];
    if (lang !== 'hi') { if (r && v === r.hi) el.setAttribute(a, r.en); if (rec) delete rec[a]; continue; }
    const en = r && v === r.hi ? r.en : v;
    const hi = lookup(en);
    if (hi) {
      rec = rec || {}; rec[a] = { en, hi }; attrRec.set(el, rec);
      if (v !== hi) el.setAttribute(a, hi);
    } else if (rec) delete rec[a];
  }
}
function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) { doText(root); return; }
  if (root.nodeType !== 1) return;
  if (root.closest(EXCLUDED)) return;
  doAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.nodeType === 1 && node.matches(EXCLUDED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let n = w.nextNode();
  while (n) {
    if (n.nodeType === 3) doText(n);
    else doAttrs(n);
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
