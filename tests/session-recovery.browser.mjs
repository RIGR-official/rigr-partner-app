// Real Supabase SDK + AuthProvider + browser storage against an isolated HTTP
// fixture server. No production credentials, accounts or services are used.
// Run: node tests/session-recovery.browser.mjs (Edge on Windows).
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const user = { id: '10000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'session@example.test', app_metadata: {}, user_metadata: {} };
let fixture = { policy: 200, profile: 200, deadline: null, policyCalls: 0, refreshCalls: 0, profileDelay: 0 };
let bundle;
let releaseRefresh;
const makeSession = (id = randomUUID(), seconds = 3600) => {
  const claims = { sub: user.id, session_id: id, aud: 'authenticated', role: 'authenticated', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + seconds };
  const token = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.' + Buffer.from('fixture-signature').toString('base64url');
  return { access_token: token, refresh_token: 'fixture-refresh-' + id, token_type: 'bearer', expires_in: seconds, expires_at: claims.exp, user };
};
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('Cache-Control', 'no-store');
  const json = (data, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
  if (url.pathname === '/fixture.js') { res.setHeader('content-type', 'application/javascript; charset=utf-8'); return res.end(bundle); }
  if (url.pathname === '/style.css') { res.setHeader('content-type', 'text/css'); return res.end(fs.readFileSync('src/styles.css')); }
  if (url.pathname.startsWith('/fonts/')) { res.setHeader('content-type', 'font/woff2'); return res.end(fs.readFileSync('public' + url.pathname)); }
  if (url.pathname === '/api/session-policy') { fixture.policyCalls++; return json(fixture.policy === 200 ? { ok: true } : { error: 'Session fixture unavailable' }, fixture.policy); }
  if (url.pathname.endsWith('/rpc/rigr_current_session_deadline')) return json(fixture.deadline ?? new Date(Date.now() + 72 * 3600000).toISOString());
  if (url.pathname === '/supabase/rest/v1/profiles') {
    const profileStatus = fixture.profile, delay = fixture.profileDelay;
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    return json(profileStatus === 200 ? [{ id: user.id, role: 'vendor', status: 'approved', business_name: 'Session fixture' }] : { message: 'Profile service unavailable' }, profileStatus);
  }
  if (url.pathname === '/supabase/auth/v1/user') return json(user);
  if (url.pathname === '/supabase/auth/v1/token') { fixture.refreshCalls++;if(fixture.holdRefresh)await new Promise(resolve=>{releaseRefresh=resolve;});if(fixture.tokenStatus===503)return json({message:'Refresh temporarily unavailable'},503); let body='';for await(const part of req)body+=part; const token=JSON.parse(body).refresh_token;return json(makeSession(token.replace('fixture-refresh-',''))); }
  if (url.pathname === '/supabase/auth/v1/logout') {fixture.logoutScopes ||= [];fixture.logoutScopes.push(url.searchParams.get('scope'));return json({});}
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const result = await build({ stdin: { loader: 'jsx', resolveDir: process.cwd(), contents: `
  import { createRoot } from 'react-dom/client';
  import { AuthProvider, useAuth } from './src/lib/auth.jsx';
  import { sb, supa } from './src/lib/supa.js';
  import { db } from './src/lib/db.js';
  import { createSessionStorage } from './src/lib/sessionStorage.js';
  import { sessionRequest } from './src/lib/sessionRecovery.js';
  // Realtime is unrelated to auth persistence and has no fixture websocket server.
  db.subscribe = () => () => {};
  window.testAuth = { sb, supa, createSessionStorage, sessionRequest };
  function Probe() {
    const auth = useAuth(); window.authState = auth;
    return <main className="wrap">{auth.loading ? <p>Checking login</p> : auth.profile ? <>
      <h1>Dashboard</h1><p data-testid="user">{auth.profile.id}</p>
      <button onClick={() => auth.refresh()}>Check session</button>
      <button onClick={() => db.auth.signOut()}>Log out</button>
    </> : <h1>Login required</h1>}</main>;
  }
  createRoot(document.getElementById('root')).render(<AuthProvider><Probe/></AuthProvider>);
` }, bundle: true, write: false, format: 'iife', jsx: 'automatic', logOverride: { 'duplicate-object-key': 'silent' }, define: {
  'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: origin + '/supabase', VITE_SUPABASE_ANON_KEY: 'fixture-public-key' }), 'process.env.NODE_ENV': '"production"',
} });
bundle = result.outputFiles[0].text;
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined), headless: true });
const checks = [];
checks.push=(...items)=>{ for(const item of items)console.log('PASS',item);return Array.prototype.push.apply(checks,items); };
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  context.setDefaultTimeout(8000);
  const errors = []; context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  const open = async () => { const page = await context.newPage(); await page.goto(origin); await page.waitForFunction(() => !!window.testAuth); return page; };
  const dashboard = page => page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  const loggedOut = page => page.getByRole('heading', { name: 'Login required', exact: true }).waitFor();
  const login = async (page, session = makeSession()) => { await page.evaluate(async session => { const result = await testAuth.sb.auth.setSession(session); if (result.error) throw result.error; }, session); await dashboard(page); };
  let page = await open(); await loggedOut(page); await login(page);
  const originalToken = await page.evaluate(async () => (await testAuth.sb.auth.getSession()).data.session.access_token);
  await page.close(); page = await open(); await dashboard(page);
  assert.equal(await page.evaluate(async () => (await testAuth.sb.auth.getSession()).data.session.access_token), originalToken);
  checks.push('Real SDK session survives closing the browser tab and opening a new tab without sessionStorage');

  fixture.policy = 503;
  await page.getByRole('button', { name: 'Check session' }).click();
  await page.locator('.session-recovery-notice').waitFor(); await dashboard(page);
  assert.equal(await page.getByRole('heading', { name: 'Login required' }).count(), 0);
  fixture.policy = 200; await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await page.locator('.session-recovery-notice').waitFor({ state: 'detached' });
  checks.push('503 on foreground verification retains the verified screen; Retry recovers');

  fixture.profile = 503;
  await page.getByRole('button', { name: 'Check session' }).click(); await page.locator('.session-recovery-notice').waitFor(); await dashboard(page);
  fixture.profile = 200; await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.locator('.session-recovery-notice').waitFor({ state: 'detached' });
  checks.push('Profile-network failure does not remove login and online event restores verification');

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await page.locator('.session-recovery-notice').waitFor(); await dashboard(page);
  await context.setOffline(false);
  // The HTML is loaded online, then the page is returned to offline before
  // auth restoration requests run: navigation assets are fulfilled locally.
  fixture.policy = 503;
  const cold = await open(); await cold.getByRole('heading', { name: 'Reconnect to continue' }).waitFor();
  assert.equal(await cold.getByRole('heading', { name: 'Login required' }).count(), 0);
  fixture.policy = 200; await cold.evaluate(() => window.dispatchEvent(new Event('online'))); await dashboard(cold);
  await page.close(); page = cold;
  checks.push('Offline foreground keeps login; cold-start service failure shows recovery instead of Login and recovers online');

  await page.evaluate(async () => { const result = await testAuth.sb.auth.refreshSession(); if (result.error) throw result.error; });
  await dashboard(page); assert.ok(fixture.refreshCalls > 0);
  checks.push('Real SDK token refresh remains functional');

  const second = await open(); await dashboard(second);
  fixture.profileDelay = 400;
  await page.getByRole('button', { name: 'Check session' }).click();
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await loggedOut(page); await loggedOut(second);
  await page.waitForTimeout(500); await loggedOut(page); fixture.profileDelay = 0;
  await page.reload(); await loggedOut(page); await second.close();
  assert.ok(fixture.logoutScopes?.includes('global'),'manual logout preserves online server revocation');
  checks.push('Manual logout clears storage and other tabs; an in-flight profile response cannot log the user back in');

  await login(page); fixture.holdRefresh = true; const priorRefreshCalls=fixture.refreshCalls;
  await page.evaluate(()=>{void testAuth.sb.auth.refreshSession();});
  while(fixture.refreshCalls===priorRefreshCalls)await new Promise(resolve=>setTimeout(resolve,10));
  await page.getByRole('button',{name:'Log out',exact:true}).click();await loggedOut(page);
  const duringRefresh=await open();await loggedOut(duringRefresh);
  fixture.holdRefresh=false;releaseRefresh();releaseRefresh=null;
  await page.waitForTimeout(200);await loggedOut(page);await duringRefresh.reload();await loggedOut(duringRefresh);await duringRefresh.close();
  checks.push('Logout clears immediately during a held SDK refresh; its late response cannot restore login in this or a newly opened tab');

  await login(page); await context.setOffline(true);
  await page.getByRole('button', { name: 'Log out', exact: true }).click(); await loggedOut(page);
  await context.setOffline(false); await page.reload(); await loggedOut(page);
  checks.push('Manual logout works offline and remains logged out after reopening online');

  await login(page); fixture.policy = 401;
  await page.getByRole('button', { name: 'Check session' }).click(); await loggedOut(page);
  fixture.policy = 200; await page.reload(); await loggedOut(page);
  checks.push('Confirmed server rejection still clears the session');

  await login(page); fixture.deadline = new Date(Date.now() - 1000).toISOString();
  await page.getByRole('button', { name: 'Check session' }).click(); await loggedOut(page);
  fixture.deadline = null; await page.reload(); await loggedOut(page);
  checks.push('Confirmed server deadline expiry still clears login and stored tokens');

  fixture.deadline = new Date(Date.now() + 1800).toISOString(); await login(page);
  await context.setOffline(true); await loggedOut(page); await context.setOffline(false); fixture.deadline = null;
  checks.push('Known real expiry is enforced by the local timer even when offline');

  await login(page);
  const installed = await context.newPage();
  await installed.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await installed.goto(origin); await loggedOut(installed);
  fixture.deadline = new Date(Date.now() + 10 * 365 * 86400000).toISOString();
  await login(installed, makeSession('20000000-0000-0000-0000-000000000002'));
  const calls = fixture.policyCalls; await installed.waitForTimeout(400);
  assert.ok(fixture.policyCalls - calls < 3, 'long deadlines do not overflow timers and loop');
  await installed.getByRole('button', { name: 'Log out', exact: true }).click(); await loggedOut(installed); await dashboard(page);
  fixture.deadline = null;
  checks.push('Installed-app storage and logout are isolated; long deadlines do not overflow the browser timer');

  const storagePage = await open(); await dashboard(storagePage);
  await storagePage.evaluate(() => {
    const storage = testAuth.createSessionStorage();
    storage.setItem('large-fixture', 'हिन्दी-'.repeat(1500));
    if (storage.getItem('large-fixture') !== 'हिन्दी-'.repeat(1500)) throw Error('Chunked value mismatch');
    storage.removeItem('large-fixture');
    if (storage.getItem('large-fixture') !== null) throw Error('Logout did not clear chunks');
    const value = JSON.stringify({ user: { id: 'legacy' } });
    const namespace = 'rigr-browser:lost-tab:legacy-fixture';
    const cookie = 'rigr_auth_' + encodeURIComponent(namespace);
    document.cookie = cookie + '=' + encodeURIComponent(value) + '; Path=/';
    document.cookie = cookie + '_count=1; Path=/';
    if (storage.getItem('legacy-fixture') !== value) throw Error('Unique legacy tab was not recovered');
    storage.removeItem('legacy-fixture');
    document.cookie = cookie + '=' + encodeURIComponent(value) + '; Path=/';
    document.cookie = cookie + '_count=1; Path=/';
    if (storage.getItem('legacy-fixture') !== null) throw Error('Legacy login resurrected after logout');
    for (const [tab, account] of [['a', 'first'], ['b', 'second']]) {
      const name = 'rigr_auth_' + encodeURIComponent('rigr-browser:' + tab + ':ambiguous-fixture');
      document.cookie = name + '=' + account + '; Path=/'; document.cookie = name + '_count=1; Path=/';
    }
    if (storage.getItem('ambiguous-fixture') !== null) throw Error('Ambiguous legacy accounts were merged');
    const blockedStorage = { getItem(){throw Error('Storage disabled');}, setItem(){throw Error('Storage disabled');}, removeItem(){throw Error('Storage disabled');} };
    const cookiesOnly=testAuth.createSessionStorage({win:{location,localStorage:blockedStorage,sessionStorage:blockedStorage},doc:document});
    cookiesOnly.setItem('cookie-fallback','saved');if(cookiesOnly.getItem('cookie-fallback')!=='saved')throw Error('Cookie fallback failed');cookiesOnly.removeItem('cookie-fallback');if(cookiesOnly.getItem('cookie-fallback')!==null)throw Error('Cookie logout failed');
    const noCookies={get cookie(){throw Error('Cookies blocked');},set cookie(value){throw Error('Cookies blocked');}};
    const localOnly=testAuth.createSessionStorage({doc:noCookies});localOnly.setItem('local-fallback','saved');if(localOnly.getItem('local-fallback')!=='saved')throw Error('Local storage fallback failed');localOnly.removeItem('local-fallback');if(localOnly.getItem('local-fallback')!==null)throw Error('Local logout failed');
    const neither=testAuth.createSessionStorage({win:{location,localStorage:blockedStorage,sessionStorage:blockedStorage},doc:noCookies});let refused=false;try{neither.setItem('no-storage','saved');}catch{refused=true;}if(!refused)throw Error('Login succeeded without any working persistence');

  });
  checks.push('Large Unicode cookie chunks round-trip; legacy recovery is safe and logout prevents resurrection/ambiguous-account migration');
  fixture.tokenStatus=503;
  const refreshContext=await browser.newContext({viewport:{width:390,height:800}});
  await refreshContext.addInitScript(({key,session})=>localStorage.setItem('rigr-browser:'+key,JSON.stringify(session)),{key:'sb-127-auth-token-browser',session:makeSession(undefined,-60)});
  const refreshPage=await refreshContext.newPage();await refreshPage.goto(origin);
  await refreshPage.getByRole('heading',{name:'Reconnect to continue'}).waitFor({timeout:22000});
  assert.equal(await refreshPage.getByRole('heading',{name:'Login required'}).count(),0);
  fixture.tokenStatus=200;await refreshPage.evaluate(()=>window.dispatchEvent(new Event('online')));await refreshPage.getByRole('heading',{name:'Dashboard',exact:true}).waitFor({timeout:30000});
  await refreshContext.close();
  checks.push('Expired access token plus real SDK refresh-service 503 keeps credentials and reconnects once token refresh becomes available');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'rigr-session-'));
  const options={channel:process.env.PLAYWRIGHT_CHANNEL||(process.platform==='win32'?'msedge':undefined),headless:true,viewport:{width:390,height:800}};
  let persistent;
  try {
    persistent=await chromium.launchPersistentContext(directory,options);persistent.setDefaultTimeout(10000);
    const first=persistent.pages()[0];await first.goto(origin);await loggedOut(first);await login(first);await persistent.close();persistent=null;
    persistent=await chromium.launchPersistentContext(directory,options);persistent.setDefaultTimeout(10000);
    const reopened=persistent.pages()[0];await reopened.goto(origin);await dashboard(reopened);await persistent.close();persistent=null;
    checks.push('Login survives closing and restarting the browser process with its persisted profile');
  } finally {await persistent?.close();const resolved=path.resolve(directory);if(resolved.startsWith(path.resolve(os.tmpdir())+path.sep)&&path.basename(resolved).startsWith('rigr-session-'))fs.rmSync(resolved,{recursive:true,force:true});}
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, checks }, null, 2));
  await context.close();
} finally {releaseRefresh?.(); await browser.close();server.closeAllConnections();await new Promise(resolve => server.close(resolve)); }
