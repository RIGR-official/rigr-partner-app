import { applicantDeclarationContext, requiresApplicantIdentity, APPLICANT_DECLARATION_VERSION } from '../../shared/applicantIdentity.js';
// DEMO MODE data layer. Content lives in this browser; authentication is tab-scoped.
// It mirrors the Supabase tables so the same screens run in both modes.
import { FIRST, SECOND } from '../../shared/nicknames.js';
import { COMMUNITY_TABLES, getCommunityTables, MACHINE_CHANNELS } from '../../shared/communityTables.js';
import { demoModerate } from './demoModerate.js';
import { guardAvailability } from '../../shared/equipmentAvailability.js';
import { assertParkingRequestCapacity, assertParkingSlotReduction } from '../../shared/parkingCapacity.js';

const KEY = 'rigr_demo_v2';
const SESSION = 'rigr_demo_session';
const AUTHENTICATED = 'rigr_demo_authenticated';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const nowIso = () => new Date().toISOString();
const demoPasswordHash = async (password) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(password))), (x) => x.toString(16).padStart(2, '0')).join('');
const listeners = new Set();
let bc = null;
try { bc = new BroadcastChannel('rigr-demo'); bc.onmessage = (e) => emit(e.data, true); } catch { /* not supported */ }

function emit(table, fromOther) {
  listeners.forEach((l) => { if (l.tables.includes(table) || l.tables.includes('*')) l.cb(table); });
  if (!fromOther && bc) { try { bc.postMessage(table); } catch { /* ignore */ } }
}

function seed() {
  const aliasPool = [];
  // The real lists (200 x 200 in production); only 20 x 20 here so the demo fits in browser storage.
  for (const a of FIRST.filter((_, i) => i % 10 === 0)) for (const n of SECOND.filter((_, i) => i % 10 === 0)) aliasPool.push({ id: uid(), alias: `${a}${n}`, status: 'free', held_by: null, held_until: null, offered_at: null, taken_by: null });
  const expertAlias = { id: uid(), alias: 'RIGR Expert', status: 'taken', held_by: null, held_until: null, offered_at: null, taken_by: 'u_expert' };
  aliasPool.push(expertAlias);
  const rooms = [
    { id: 'general', name: 'General', description: 'Open conversation for all owners', sort: 1 },
    { id: 'delhi-ncr', name: 'Delhi NCR', description: 'Local conditions, restrictions and sites', sort: 2 },
    { id: 'breakdown-support', name: 'Breakdown Support', description: 'Ask an expert, fix a breakdown', sort: 3 },
    { id: 'excavator-technical', name: 'Excavator - Technical', description: 'Technical questions on excavators', sort: 4 },
  ];
  const t1 = uid();
  const m1 = uid();
  const demoThread = { id: t1, room_id: 'breakdown-support', author_id: 'u_expert', title: 'Ask an expert: today\'s thread', body: 'Post your breakdown question here. A RIGR technician replies the same business day. (Demo thread)', kind: 'expert', pinned: true, status: 'ok', reply_count: 1, last_activity: nowIso(), created_at: nowIso() };
  const demoMsg = { id: m1, thread_id: t1, parent_id: null, author_id: 'u_expert', body: 'Tip: if the hydraulic arm is slow when cold, check the oil level before anything else. (Demo message)', status: 'ok', solved: false, helpful_count: 0, tagged: [], edited_at: null, created_at: nowIso() };
  const perRoom = {};
  Object.entries(COMMUNITY_TABLES).forEach(([rid, tbl]) => {
    perRoom[tbl.threads] = rid === 'breakdown-support' ? [demoThread] : [];
    perRoom[tbl.messages] = rid === 'breakdown-support' ? [demoMsg] : [];
  });
  return {
    profiles: [
      { id: 'u_expert', mobile: null, business_name: 'RIGR', alias_id: expertAlias.id, status: 'approved', role: 'expert', lang: 'en', digest_opt_in: false, strikes: 0, created_at: nowIso() },
      { id: 'u_admin', mobile: '9999900000', business_name: 'RIGR Admin', email: 'admin@rigr.in', alias_id: null, status: 'approved', role: 'admin', lang: 'en', digest_opt_in: false, strikes: 0, created_at: nowIso() },
      { id: 'u_owner', mobile: '919876543210', business_name: 'Demo Contractor Co', pan: 'ABCDE1234F', gstin: '07AAAAA0000A1Z5', email: 'owner@demo.rigr.in', alias_id: null, alias_refreshes: 0, status: 'approved', role: 'owner', lang: 'en', digest_opt_in: true, strikes: 0, created_at: nowIso() },
    ],
    alias_pool: aliasPool,
    rooms,
    threads: [demoThread],
    messages: [demoMsg],
    ...perRoom,
    kyc_documents: [],
    equipment: [
      { id: 'eq_demo_live', owner_id: 'u_owner', type: 'Excavator', make_model: 'CAT 320D3 Excavator', capacity: 20, capacity_unit: 't', year: 2022, city: 'Gurugram', monthly_rate: 185000, reg_number: 'HR-26-EX-4410', serial_number: 'CAT320D3-9921', status: 'live', available: true, added_by_admin: false, created_at: nowIso() },
    ],
    equipment_photos: [], equipment_proofs: [], orders: [],
    technician_requests: [], operator_requests: [],
    parking_locations: [{ id: uid(), name: 'RIGR Yard, Gurugram', address: 'Sector 18, Gurugram, Haryana', map_url: '', slots: 20, max_days: 7, active: true }],
    parking_requests: [], helpful_marks: [], blocks: [], moderation_events: [], reports: [], notifications: [],
    push_subscriptions: [], audit_log: [],
    enquiry_weekly: [],
    _files: {},
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      const me = sessionUser() || 'u_owner';
      if (me === 'u_owner' && Array.isArray(d.equipment) && !d.equipment.some((e) => e.owner_id === me)) {
        d.equipment.push({ id: `eq_demo_${me}`, owner_id: me, type: 'Excavator', make_model: 'CAT 320D3 Excavator', capacity: 20, capacity_unit: 't', year: 2022, city: 'Gurugram', monthly_rate: 185000, reg_number: 'HR-26-EX-4410', serial_number: 'CAT320D3-9921', status: 'live', available: true, added_by_admin: false, created_at: nowIso() });
        save(d);
      }
      let migrated = false;
      if (!d.profiles.some((p) => p.id === 'u_super_admin')) {
        d.profiles.push({ id: 'u_super_admin', mobile: '9999900001', business_name: 'RIGR Super Admin', email: 'superadmin@rigr.in', alias_id: null, status: 'approved', role: 'super_admin', lang: 'en', digest_opt_in: false, strikes: 0, created_at: nowIso() });
        migrated = true;
      }
      Object.entries(COMMUNITY_TABLES).forEach(([rid, tbl]) => {
        if (!Array.isArray(d[tbl.threads])) {
          d[tbl.threads] = (d.threads || []).filter((t) => t.room_id === rid);
          migrated = true;
        }
        if (!Array.isArray(d[tbl.messages])) {
          const tids = new Set(d[tbl.threads].map((t) => t.id));
          d[tbl.messages] = (d.messages || []).filter((m) => tids.has(m.thread_id));
          migrated = true;
        }
      });
      (d.parking_locations || []).forEach((l) => {
        if (l.name === 'RIGR Yard, Gurugram (sample)') { l.name = 'RIGR Yard, Gurugram'; migrated = true; }
        if (l.address === 'Sample address, Gurugram') { l.address = 'Sector 18, Gurugram, Haryana'; migrated = true; }
      });
      if (migrated) save(d);
      return d;
    }
  } catch { /* fall through */ }
  const d = seed();
  save(d);
  return d;
}
function save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* quota */ } }

const matches = (row, f = {}) => Object.entries(f).every(([k, v]) => (Array.isArray(v) ? v.includes(row[k]) : row[k] === v));

// Same defaults the real database applies on insert.
const DEFAULTS = {
  equipment: { status: 'draft', available: true, added_by_admin: false, disabled_by_admin: false, disabled_by_owner: false },
  technician_requests: { status: 'requested', urgency: 'planned' },
  operator_requests: { status: 'requested', show_success: false, success_posted: false },
  parking_requests: { status: 'requested' },
  orders: { order_status: 'confirmed', payment_status: 'pending' },
  equipment_photos: { flagged: false }, notifications: { read: false },
  parking_locations: { active: true, slots: 0, max_days: 7 }, alias_pool: { status: 'free' },
};
function table(name) {
  return {
    async select({ eq, neq, order, limit, offset = 0, filter } = {}) {
      const d = load();
      const source = name === 'authors'
        ? d.profiles.filter((p) => p.alias_id).map((p) => ({ id: p.id, alias: d.alias_pool.find((a) => a.id === p.alias_id)?.alias, is_expert: p.role === 'expert', is_staff: ['admin', 'super_admin'].includes(p.role) }))
        : (d[name] || []);
      let rows = source.filter((r) => matches(r, eq));
      if (neq) rows = rows.filter((r) => Object.entries(neq).every(([k, v]) => r[k] !== v));
      if (filter) rows = rows.filter(filter);
      if (order) { const [col, asc = true] = order; rows = [...rows].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (asc ? 1 : -1)); }
      if (limit) rows = rows.slice(offset, offset + limit);
      return structuredClone(rows);
    },
    async count(opts = {}) { const {limit,offset,...filters} = opts; return (await table(name).select(filters)).length; },
    async insert(row) {
      const d = load();
      const rows = (Array.isArray(row) ? row : [row]).map((r) => ({ id: uid(), created_at: nowIso(), ...(DEFAULTS[name] || {}), ...r }));
      if (name === 'equipment') {
        const admin = ['admin', 'super_admin'].includes(d.profiles.find((p) => p.id === sessionUser())?.role);
        rows.forEach((row, i) => { rows[i] = guardAvailability(null, row, admin); });
      }
      if (name === 'parking_requests') {
        const existing = [...(d.parking_requests || [])];
        for (const request of rows) {
          assertParkingRequestCapacity(request, null, d.parking_locations || [], existing);
          existing.push(request);
        }
      }
      if (name === 'parking_locations') rows.forEach(location => assertParkingSlotReduction(location, null, d.parking_requests || []));
      d[name] = [...(d[name] || []), ...rows];
      save(d); emit(name);
      return structuredClone(rows);
    },
    async update(patch, { eq } = {}) {
      const d = load();
      const hit = [];
      const admin = ['admin', 'super_admin'].includes(d.profiles.find((p) => p.id === sessionUser())?.role);
      const nextRows = [...(d[name] || [])];
      for (let index = 0; index < nextRows.length; index++) {
        const r = nextRows[index];
        if (!matches(r, eq)) continue;
        const n = name === 'equipment' ? guardAvailability(r, { ...r, ...patch }, admin) : { ...r, ...patch };
        if (name === 'parking_requests') assertParkingRequestCapacity(n, r, d.parking_locations || [], nextRows);
        if (name === 'parking_locations') assertParkingSlotReduction(n, r, d.parking_requests || []);
        hit.push(n);
        nextRows[index] = n;
      }
      d[name] = nextRows;
      save(d); emit(name);
      return structuredClone(hit);
    },
    async delete({ eq } = {}) {
      const d = load();
      const removed = (d[name] || []).filter((r) => matches(r, eq));
      d[name] = (d[name] || []).filter((r) => !matches(r, eq));
      let affectedMessages;
      if ((name === 'threads' || name.endsWith('_threads')) && removed.length) {
        affectedMessages = name === 'threads' ? 'messages' : name.replace(/_threads$/, '_messages');
        const threadIds = new Set(removed.map((thread) => thread.id));
        d[affectedMessages] = (d[affectedMessages] || []).filter((message) => !threadIds.has(message.thread_id));
      }
      if ((name === 'messages' || name.endsWith('_messages')) && removed.length) {
        const removedIds = new Set(removed.map((message) => message.id));
        d[name] = d[name].map((message) => removedIds.has(message.parent_id) ? { ...message, parent_id: null } : message);
        const thrTbl = name === 'messages' ? 'threads' : name.replace(/_messages$/, '_threads');
        const tids = new Set(removed.map((r) => r.thread_id));
        (d[thrTbl] || []).forEach((t) => {
          if (tids.has(t.id)) t.reply_count = (d[name] || []).filter((m) => m.thread_id === t.id && m.status === 'ok').length;
        });
        emit(thrTbl);
      }
      save(d); emit(name);
      if (affectedMessages) emit(affectedMessages);
      return structuredClone(removed);
    },
  };
}

const sessionUser = () => { try { return sessionStorage.getItem(SESSION); } catch { return null; } };

export const demo = {
  mode: 'demo',
  auth: {
    async getSession() {
      const id = sessionUser();
      let authenticated = false;
      try { authenticated = sessionStorage.getItem(AUTHENTICATED) === '1'; } catch { /* ignore */ }
      if (!id || !authenticated) return null;
      const profile = load().profiles.find((p) => p.id === id);
      return { user: { id, user_metadata: { rigr_vendor_email_login: !!profile?.demo_password_hash } } };
    },
    onChange(cb) { const h = () => this.getSession().then(cb); window.addEventListener('rigr-auth', h); return () => window.removeEventListener('rigr-auth', h); },
    async sendOtp() { return { ok: true, demoCode: '123456' }; },
    async verifyOtp(mobile, code, { join = false } = {}) {
      if (String(code || '').trim() !== '123456') throw new Error('That code did not work. Use 123456 in demo mode.');
      const d = load();
      let p = d.profiles.find((x) => x.mobile === mobile || `91${x.mobile}` === mobile);
      if (!p) {
        if (!join) throw new Error('This number is not registered yet. Please register first.');
        p = {
          id: uid(),
          mobile,
          business_name: '',
          pan: '',
          gstin: '',
          email: '',
          alias_id: null,
          alias_refreshes: 0,
          status: 'draft',
          role: 'owner',
          lang: 'en',
          digest_opt_in: true,
          strikes: 0,
          created_at: nowIso(),
        };
        d.profiles.push(p); save(d); emit('profiles');
      }
      if (p.status === 'pending') throw new Error('Your application is under process. You can log in after it is approved.');
      if (p.status === 'suspended') throw new Error('Your account is on hold. Please contact RIGR.');
      sessionStorage.removeItem('rigr_demo_logged_out');
      sessionStorage.setItem(AUTHENTICATED, '1');
      sessionStorage.setItem(SESSION, p.id);
      window.dispatchEvent(new Event('rigr-auth'));
      return { user: { id: p.id } };
    },
    async staffLogin(email, password) {
      const d = load();
      const p = d.profiles.find((x) => x.email === email && ['admin', 'super_admin'].includes(x.role));
      if (!p || password !== '12345678') throw new Error('Invalid email or password.');
      sessionStorage.removeItem('rigr_demo_logged_out');
      sessionStorage.setItem(AUTHENTICATED, '1');
      sessionStorage.setItem(SESSION, p.id);
      window.dispatchEvent(new Event('rigr-auth'));
      return { user: { id: p.id } };
    },
    async vendorLogin(email, password) {
      const d = load();
      const p = d.profiles.find((x) => x.email?.toLowerCase() === email.trim().toLowerCase() && ['owner', 'vendor'].includes(x.role));
      if (!p || !p.demo_password_hash || p.demo_password_hash !== await demoPasswordHash(password)) throw new Error('Invalid email or password.');
      if (p.status === 'pending') throw new Error('Your application is under process. You can log in after it is approved.');
      if (p.status === 'suspended') throw new Error('Your account is on hold. Please contact RIGR.');
      sessionStorage.removeItem('rigr_demo_logged_out');
      sessionStorage.setItem(AUTHENTICATED, '1');
      sessionStorage.setItem(SESSION, p.id);
      window.dispatchEvent(new Event('rigr-auth'));
      return { user: { id: p.id } };
    },
    async vendorSignUp(email, password, registration = {}) {
      const d = load();
      const normalizedEmail = email.trim().toLowerCase();
      if (d.profiles.some((x) => x.email?.toLowerCase() === normalizedEmail)) throw new Error('An account already uses this email.');
      const id = uid();
      const p = {
        id, mobile: registration.mobile || null, contact_mobile: registration.contact_mobile || null, business_name: registration.business_name || '',
        pan: registration.pan || '', gstin: registration.gstin || '', email: normalizedEmail,
        alias_id: null, alias_refreshes: 0, status: 'draft', role: 'owner', lang: 'en',
        digest_opt_in: true, strikes: 0, created_at: nowIso(), demo_password_hash: await demoPasswordHash(password),
      };
      d.profiles.push(p); save(d); emit('profiles');
      sessionStorage.removeItem('rigr_demo_logged_out');
      sessionStorage.setItem(AUTHENTICATED, '1');
      sessionStorage.setItem(SESSION, id);
      window.dispatchEvent(new Event('rigr-auth'));
      return { user: { id, user_metadata: { rigr_vendor_email_login: true } }, session: { user: { id } } };
    },
    async setVendorCredentials(email, password) {
      const d = load();
      const id = sessionUser();
      const p = d.profiles.find((x) => x.id === id);
      if (!p) throw new Error('Log in with your phone OTP before setting email and password.');
      if (d.profiles.some((x) => x.id !== id && x.email?.toLowerCase() === email.trim().toLowerCase())) throw new Error('An account already uses this email.');
      p.email = email.trim().toLowerCase();
      p.demo_password_hash = await demoPasswordHash(password);
      save(d); emit('profiles');
      return { id };
    },
    async createVendorPasswordRecovery() {
      return {
        async sendCode() { throw new Error('Email recovery requires Supabase Auth and SMTP. Use WhatsApp OTP in Demo Mode.'); },
        async close() {},
      };
    },
    async updateVendorPassword(password) {
      const d = load();
      const id = sessionUser();
      const p = d.profiles.find((x) => x.id === id);
      if (!p) throw new Error('Open your password reset link again.');
      p.demo_password_hash = await demoPasswordHash(password); save(d); emit('profiles');
      return true;
    },
    createPasswordRecovery() {
      throw new Error('Password reset emails are unavailable in Demo Mode.');
    },
    async trustDevice() { localStorage.setItem('rigr_demo_trusted', String(Date.now() + 30 * 86400000)); return true; },
    async mfaState() {
      // In dev/demo mode, MFA / 2-step OTP is automatically bypassed
      return { enrolled: true, aal2: true };
    },
    async mfaVerify(code) {
      sessionStorage.setItem('rigr_demo_aal2', '1');
      return true;
    },
    async signOut() {
      sessionStorage.setItem('rigr_demo_logged_out', '1');
      sessionStorage.removeItem(SESSION);
      sessionStorage.removeItem(AUTHENTICATED);
      sessionStorage.removeItem('rigr_demo_aal2');
      window.dispatchEvent(new Event('rigr-auth'));
    },
    async signOutEverywhere() { return this.signOut(); },
  },
  from: table,
  async rpc(name, args = {}) {
    const d = load();
    const me = sessionUser();
    if(name==='accept_registration_identity_declaration'){
      const profile=d.profiles.find(p=>p.id===me),documents=(d.kyc_documents||[]).filter(doc=>doc.owner_id===me);
      if(!profile||!['draft','rejected'].includes(profile.status)||!requiresApplicantIdentity(profile.business_type)||profile.representative_role!=='principal'||args.p_version!==APPLICANT_DECLARATION_VERSION||!['personal_id'].every(kind=>documents.filter(doc=>doc.kind===kind).length===1))throw new Error('Upload the applicant’s PAN or masked Aadhaar and confirm the declaration.');
      const context=applicantDeclarationContext(profile,documents),sort=value=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,sort(value[k])])):value;
      if(JSON.stringify(sort(context))!==JSON.stringify(sort(args.p_expected_context)))throw new Error('Your registration changed. Confirm the declaration again.');
      d.vendor_identity_declarations||=[];d.vendor_identity_declarations.push({owner_id:me,version:args.p_version,context,accepted_at:nowIso()});save(d);return true;
    }
    if (name === 'submit_machine_draft') {
      const m = d.equipment.find(row => row.id === args.machine_id);
      const admin = d.profiles.find(p => p.id === me)?.role === 'admin';
      if (!m || (!admin && m.owner_id !== me)) throw new Error('You cannot submit this machine');
      if (args.approve && !(admin && m.added_by_admin)) throw new Error('Only RIGR can approve this machine');
      const photos = d.equipment_photos.filter(p => p.equipment_id === m.id);
      const kinds = new Set(d.equipment_proofs.filter(p => p.equipment_id === m.id).map(p => p.kind.replace(/_pending$/, '')));
      if (photos.length < 3 || !(m.monthly_rate > 0) || !(kinds.has('rc') || kinds.has('insurance') && kinds.has('invoice'))) throw new Error('Complete the photos, rental rate and ownership proof first');
      for (const table of ['equipment_photos','equipment_proofs']) for (const row of d[table]) if (row.equipment_id === m.id) row.is_draft = false;
      m.status = args.approve ? 'live' : 'pending';
      if (args.approve) photos.forEach(p => p.locked = true);
      save(d); return structuredClone(m);
    }
    if (name === 'cancel_benefit_request') {
      const requests = {
        operator: { table: 'operator_requests', allowed: ['requested', 'matching'], status: 'closed' },
        technician: { table: 'technician_requests', allowed: ['requested', 'assigned'], status: 'closed' },
        parking: { table: 'parking_requests', allowed: ['requested'], status: 'cancelled' },
      };
      const kind = requests[args.request_kind];
      if (!me || !kind?.table) return false;
      const row = d[kind.table].find((item) => item.id === args.request_id && item.owner_id === me);
      if (!row) return false;
      if (row.status === kind.status) return true;
      if (!kind.allowed.includes(row.status)) return false;
      row.status = kind.status;
      save(d);
      emit(kind.table);
      return true;
    }
    if (name === 'machine_vendor_usernames') {
      if (!d.profiles.some((profile) => profile.id === me && ['admin', 'super_admin'].includes(profile.role))) return [];
      const offset = args.page_offset || 0;
      return d.profiles.flatMap((profile) => {
        if (!['owner', 'vendor'].includes(profile.role) || profile.status !== 'approved') return [];
        const username = d.alias_pool.find((entry) => entry.id === profile.alias_id)?.alias?.trim().replace(/^@+/, '');
        return username ? [{ id: profile.id, username }] : [];
      }).sort((a, b) => a.username.localeCompare(b.username)).slice(offset, offset + 500);
    }
    if (name === 'submit_blocked_message_feedback') {
      const feedback = String(args.p_text || '').trim();
      if (!d.profiles.some((p) => p.id === me && p.status === 'approved') || !feedback || feedback.length > 526) throw new Error('Could not send feedback.');
      d.reports.push({ id: uid(), reporter_id: me, author_id: me, reason: 'blocked_word_feedback', message_body: feedback, created_at: nowIso() });
      save(d); emit('reports');
      return null;
    }
    if (name === 'report_community_message') {
      const room = COMMUNITY_TABLES[args.p_room];
      const target = room && d[room.messages]?.find((row) => row.id === args.p_message && row.status === 'ok');
      if (!me || !target || target.author_id === me) throw new Error('Only other members’ visible messages can be reported.');
      d.reports.push({ id: uid(), room_id: args.p_room, message_id: target.id, message_body: target.body, author_id: target.author_id, reporter_id: me, reason: 'reported', created_at: nowIso() });
      save(d); emit('reports');
      return null;
    }
    const mine = () => d.alias_pool.filter((a) => a.held_by === me && a.status === 'held').sort((a, b) => (b.offered_at || '').localeCompare(a.offered_at || ''));
    const grab = (n = 5) => {
      const free = d.alias_pool.filter((a) => a.status === 'free').sort(() => Math.random() - 0.5).slice(0, n);
      const stamp = nowIso();
      free.forEach((a) => { a.status = 'held'; a.held_by = me; a.offered_at = stamp; });
    };
    if (name === 'offer_aliases') { if (mine().length < 9) grab(9 - mine().length); save(d); return structuredClone(mine()); }
    if (name === 'more_aliases') {
      const p = d.profiles.find((x) => x.id === me);
      if ((p.alias_refreshes || 0) < 2) { grab(); p.alias_refreshes = (p.alias_refreshes || 0) + 1; }
      save(d); return structuredClone(mine());
    }
    if (name === 'choose_alias') {
      const a = d.alias_pool.find((x) => x.id === args.pick && x.held_by === me);
      if (!a) throw new Error('That name is no longer available');
      a.status = 'taken'; a.taken_by = me;
      d.alias_pool.forEach((x) => { if (x.held_by === me && x.status === 'held') { x.status = 'free'; x.held_by = null; x.offered_at = null; } });
      d.profiles.find((x) => x.id === me).alias_id = a.id;
      save(d); emit('profiles'); return true;
    }
    if (name === 'admin_health') {
      const bytes = Object.values(d._files).reduce((n, f) => n + Math.round(String(f).length * 0.75), 0);
      const pend = d.profiles.filter((x) => x.status === 'pending');
      const hrs = pend.length ? (Date.now() - Math.min(...pend.map((x) => new Date(x.created_at)))) / 3600e3 : 0;
      return {
        names_free: d.alias_pool.filter((a) => a.status === 'free').length, names_taken: d.alias_pool.filter((a) => a.status === 'taken').length,
        storage_bytes: bytes, db_bytes: JSON.stringify(d).length, owners_total: d.profiles.filter((x) => x.role === 'owner').length,
        owners_pending: pend.length, oldest_pending_hours: hrs, tech_overdue: d.technician_requests.filter((r) => r.status === 'requested' && Date.now() - new Date(r.created_at) > 4 * 3600e3).length,
        ai_calls: 0, held_items: d.threads.filter((t) => t.status === 'held').length + d.messages.filter((m) => m.status === 'held').length,
        flagged_photos: d.equipment_photos.filter((p) => p.flagged).length, parking_old: d.parking_requests.filter((r) => r.status === 'requested' && Date.now() - new Date(r.created_at) > 2 * 86400e3).length,
      };
    }
    if (name === 'mark_solved') {
      const m = d.messages.find((x) => x.id === args.msg);
      const t = d.threads.find((x) => x.id === m?.thread_id);
      const me2 = sessionUser();
      const role = d.profiles.find((p) => p.id === me2)?.role;
      if (!m || !(t?.author_id === me2 || ['expert', 'admin'].includes(role))) throw new Error('Not allowed');
      m.solved = true; save(d); emit('messages'); return true;
    }
    throw new Error(`Unknown function ${name}`);
  },
  async upload(bucket, path, blob) {
    const d = load();
    const dataUrl = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
    d._files[`${bucket}/${path}`] = dataUrl;
    try { save(d); } catch { /* ignore */ }
    return path;
  },
  async removeFiles(bucket, paths) {
    const d = load();
    for (const path of (Array.isArray(paths) ? paths : [paths])) delete d._files[`${bucket}/${path}`];
    save(d);
    return [];
  },
  async url(bucket, path) { return load()._files[`${bucket}/${path}`] || ''; },
  subscribe(tables, cb) { const l = { tables, cb }; listeners.add(l); return () => listeners.delete(l); },
  // Server functions, simulated in the browser
  async callFn(name, body) {
    const d = load();
    const me = sessionUser();
    if (name === 'moderate') return demoModerate(body.text);
    if (name === 'translate') {
      const txt = String(body?.text || '').trim();
      const tl = body?.targetLang === 'en' ? 'en' : 'hi';
      const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${encodeURIComponent(txt)}`);
      if (!res.ok) throw new Error('Translation unavailable');
      const data = await res.json();
      const out = (data?.[0] || []).map((x) => x[0]).join('').trim();
      if (!out) throw new Error('Translation unavailable');
      return { text: out };
    }
    if (name === 'post') {
      if (body.channel !== undefined && (body.roomId !== 'general' || !MACHINE_CHANNELS.includes(body.channel) || body.title || body.threadId || body.parentId)) throw new Error('Unknown channel.');
      const verdict = demoModerate(body.text + (body.title ? ` ${body.title}` : ''));
      d.moderation_events.push({ id: uid(), author_id: me, masked_text: '(demo)', verdict: verdict.v, category: verdict.c, created_at: nowIso() });
      if (verdict.v === 'block') { save(d); emit('moderation_events'); return { ok: false, verdict }; }
      const status = verdict.v === 'hold' ? 'held' : 'ok';
      const tagged = [...new Set([...(body.autoTag ? [body.autoTag] : []), ...(body.tagged || []).slice(0, 3)])];
      const tbl = getCommunityTables(body.roomId);
      if (body.channel) {
        let channel = d[tbl.threads].find((thread) => thread.room_id === body.roomId && thread.title === body.channel && thread.status === 'ok');
        if (!channel) {
          channel = { id: uid(), room_id: body.roomId, author_id: null, title: body.channel, body: `${body.channel} discussion`, kind: 'post', status: 'ok', reply_count: 0, last_activity: nowIso(), created_at: nowIso() };
          d[tbl.threads].push(channel);
          if (tbl.threads !== 'threads') d.threads.push(channel);
        }
        body = { ...body, threadId: channel.id };
      }
      if (body.title) {
        const row = { id: uid(), room_id: body.roomId, author_id: me, title: body.title, body: body.text, kind: 'post', pinned: false, replies_locked: false, status, reply_count: 0, last_activity: nowIso(), created_at: nowIso() };
        d[tbl.threads] = [...(d[tbl.threads] || []), row];
        if (tbl.threads !== 'threads') d.threads.push(row);
        save(d); emit(tbl.threads); emit('threads'); return { ok: true, verdict, id: row.id };
      }
      const targetThread = (d[tbl.threads] || []).find((t) => t.id === body.threadId) || d.threads.find((t) => t.id === body.threadId);
      if (targetThread?.replies_locked) throw new Error('Replies are locked.');
      const row = { id: uid(), thread_id: body.threadId, parent_id: body.parentId || null, author_id: me, body: body.text, status, solved: false, helpful_count: 0, tagged, edited_at: null, created_at: nowIso() };
      d[tbl.messages] = [...(d[tbl.messages] || []), row];
      if (tbl.messages !== 'messages') d.messages.push(row);
      if (status === 'ok') {
        const thread = (d[tbl.threads] || []).find((t) => t.id === body.threadId) || d.threads.find((t) => t.id === body.threadId);
        if (thread) { thread.reply_count = (thread.reply_count || 0) + 1; thread.last_activity = nowIso(); }
        const parent = body.parentId ? (d[tbl.messages] || []).find((m) => m.id === body.parentId) : null;
        const taggedSet = new Set(tagged);
        const notify = new Set([...tagged, thread?.author_id, parent?.author_id].filter((x) => x && x !== me));
        notify.forEach((u) => {
          if ((d.thread_mutes || []).some((m) => m.user_id === u && m.thread_id === body.threadId && u === thread?.author_id)) return;
          const isMention = taggedSet.has(u);
          d.notifications.push({ id: uid(), user_id: u, kind: isMention ? 'mention' : 'reply', ref_id: body.threadId, message_id: row.id, text: isMention ? 'You were mentioned in a chat' : 'Someone replied to your chat.', read: false, created_at: nowIso() });
        });
      }
      save(d); emit(tbl.messages); emit(tbl.threads); emit('messages'); emit('notifications');
      return { ok: true, verdict, id: row.id, threadId: body.threadId, message: row };
    }
    if (name === 'edit-message') {
      const txt = String(body.text || '').trim();
      if (!txt || txt.length > 500) throw new Error('Messages can be up to 500 characters.');
      const tbl = getCommunityTables(body.roomId);
      const msg = (d[tbl.messages] || []).find((m) => m.id === body.messageId) || d.messages.find((m) => m.id === body.messageId);
      if (!msg) throw new Error('Message not found.');
      if (msg.author_id !== me) throw new Error('You can only edit your own messages.');
      const verdict = demoModerate(txt);
      d.moderation_events.push({ id: uid(), author_id: me, masked_text: '(demo)', verdict: verdict.v, category: verdict.c, created_at: nowIso() });
      if (verdict.v === 'block') { save(d); emit('moderation_events'); return { ok: false, verdict }; }
      if (verdict.v !== 'allow') throw new Error('Message checking is temporarily unavailable. Please try again.');
      const editedAt = nowIso();
      const status = msg.status;
      msg.body = txt;
      msg.status = status;
      msg.edited_at = editedAt;
      save(d); emit(tbl.messages); emit('messages');
      return { ok: true, body: txt, status, edited_at: editedAt, verdict };
    }
    if (name === 'create-admin') {
      const caller = d.profiles.find((x) => x.id === me);
      if (!caller || caller.role !== 'super_admin') throw new Error('Only Super Admin can add admins.');
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const role = body.role === 'super_admin' ? 'super_admin' : 'admin';
      const mobile = body.mobile ? `91${String(body.mobile).replace(/\D/g, '').slice(-10)}` : null;
      if (!email || password.length < 8) throw new Error('Valid email and 8+ char password required.');
      if ((d.profiles || []).some((x) => String(x.email || '').toLowerCase() === email)) throw new Error('Email already exists.');
      const id = uid();
      d.profiles.push({ id, email, mobile, business_name: role === 'super_admin' ? 'RIGR Super Admin' : 'RIGR Admin', alias_id: null, status: 'approved', role, lang: 'en', digest_opt_in: false, strikes: 0, created_at: nowIso() });
      d.admin_users = [...(d.admin_users || []), { id, email, mobile, role, created_by: me, created_at: nowIso() }];
      d.audit_log.push({ id: uid(), actor_id: me, action: `add_${role}`, target: email, created_at: nowIso() });
      save(d); emit('profiles'); emit('admin_users');
      return { ok: true, id, email, role };
    }
    if (name === 'extract-kyc') return { status: 'saved' };
    if (name === 'verify-kyc') {
      if (body?.statusOnly) return { status: d.profiles.find(x => x.id === me)?.status, reviewReasons: ['Our team needs to review your documents before approval.'] };
      if (body?.prepare) return { started: true };
      const p = d.profiles.find((x) => x.id === me);
      const docs = (d.kyc_documents || []).filter((x) => x.owner_id === me);
      if (!p || !p.business_name?.trim() || docs.length === 0) throw new Error('Please provide valid business details and upload your documents.');
      p.status = 'pending';
      p.reject_reason = null;
      save(d); emit('profiles');
      return { approved: false, pending: true, review: 'manual' };
    }
    if (name === 'notify') {
      if (body.receipt) {
        const { type, event } = body.receipt;
        if (!['parking', 'operator', 'technician'].includes(type) || !['received', 'cancelled'].includes(event)) throw new Error('Invalid receipt.');
        const request = d[`${type}_requests`].find((row) => row.id === body.refId && row.owner_id === me);
        if (!request) throw new Error('Request unavailable.');
        const kind = `request_${event}`;
        if (!d.notifications.some((n) => n.user_id === me && n.kind === kind && n.ref_id === request.id)) {
          d.notifications.push({ id: uid(), user_id: me, kind, ref_id: request.id, text: `Your ${type} request was ${event}.`, read: false, created_at: nowIso() });
          save(d);
          emit('notifications');
        }
        return { ok: true };
      }
      d.notifications.push({ id: uid(), user_id: body.userId, kind: body.kind || 'status', ref_id: body.refId || null, text: body.text, read: false, created_at: nowIso() });
      save(d); emit('notifications'); return { ok: true };
    }
    if (name === 'doc-url') {
      d.audit_log.push({ id: uid(), actor_id: me, action: 'view_document', target: `${body.bucket}/${body.path}`, created_at: nowIso() });
      save(d); return { url: d._files[`${body.bucket}/${body.path}`] || '' };
    }
    if (name === 'teaser') {
      return { demo: true, enquiries: [], };
    }
    throw new Error(`Unknown function ${name}`);
  },
};
