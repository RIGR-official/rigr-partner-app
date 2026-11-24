// Capacity and service checks. Used by the admin screen (banner at the top) and by the daily alert function.
// Pure function: give it the numbers, get back a list of alerts, most serious first.
export const DEFAULT_LIMITS = {
  storage_limit_mb: 1024,   // Supabase free plan: 1 GB of file storage. Raise when you upgrade.
  db_limit_mb: 500,         // Supabase free plan: 500 MB database.
  ai_monthly_cap: 200000,   // moderation calls per month (also enforced in the server function)
  names_warn: 40,           // warn when this few community names are free
  names_critical: 15,
};

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
const mb = (bytes) => Math.round((bytes / 1048576) * 10) / 10;

export function evaluateHealth(h, limitsIn = {}) {
  const L = { ...DEFAULT_LIMITS, ...limitsIn };
  const out = [];
  const add = (level, key, title, detail, tab) => out.push({ level, key, title, detail, tab });

  // Community names. Every new owner uses one for good, and holds up to 9 for 24 hours while registering.
  const spare = Math.max(0, h.names_free - 9);
  if (h.names_free <= 0) add('red', 'names', 'No community names left', 'New owners cannot finish sign-up. Upload more words (column A and column B) now.', 'settings');
  else if (h.names_free <= L.names_critical) add('red', 'names', `Only ${h.names_free} community names left`, `Enough for roughly ${spare} more owners. Upload more words in Settings.`, 'settings');
  else if (h.names_free <= L.names_warn) add('amber', 'names', `${h.names_free} community names left`, `Enough for roughly ${spare} more owners. Add more words soon.`, 'settings');

  // Storage and database against the plan limits
  const sp = pct(h.storage_bytes, L.storage_limit_mb * 1048576);
  if (sp >= 90) add('red', 'storage', `File storage ${sp}% full`, `${mb(h.storage_bytes)} MB of ${L.storage_limit_mb} MB used. Uploads will fail when it is full. Upgrade the Supabase plan or clear old files.`, 'settings');
  else if (sp >= 75) add('amber', 'storage', `File storage ${sp}% full`, `${mb(h.storage_bytes)} MB of ${L.storage_limit_mb} MB used. Plan an upgrade.`, 'settings');
  const dp = pct(h.db_bytes, L.db_limit_mb * 1048576);
  if (dp >= 90) add('red', 'db', `Database ${dp}% full`, `${mb(h.db_bytes)} MB of ${L.db_limit_mb} MB used. Upgrade the Supabase plan.`, 'settings');
  else if (dp >= 75) add('amber', 'db', `Database ${dp}% full`, `${mb(h.db_bytes)} MB of ${L.db_limit_mb} MB used.`, 'settings');

  // AI moderation budget. At the cap new messages are held for review, so the community slows down.
  const ap = pct(h.ai_calls, L.ai_monthly_cap);
  if (ap >= 90) add('red', 'ai', `Message-checking budget ${ap}% used this month`, 'At 100% new messages are held for manual review. Raise the monthly cap in Settings and in the Anthropic console.', 'settings');
  else if (ap >= 70) add('amber', 'ai', `Message-checking budget ${ap}% used this month`, `${h.ai_calls} of ${L.ai_monthly_cap} checks used.`, 'settings');

  // People waiting on RIGR
  if (h.oldest_pending_hours >= 48) add('red', 'owners', `An owner has waited ${Math.round(h.oldest_pending_hours)} hours for approval`, `${h.owners_pending} waiting in total.`, 'owners');
  else if (h.oldest_pending_hours >= 24) add('amber', 'owners', `An owner has waited ${Math.round(h.oldest_pending_hours)} hours for approval`, `${h.owners_pending} waiting in total.`, 'owners');
  if (h.tech_overdue > 0) add('red', 'tech', `${h.tech_overdue} technician ${h.tech_overdue === 1 ? 'request is' : 'requests are'} past the promised time`, 'Acknowledge within 2 business hours, visit within 48 hours.', 'tech');
  if (h.held_items >= 20) add('amber', 'chat', `${h.held_items} chat items waiting for review`, 'The community is slowed down until these are decided.', 'chat');
  if (h.flagged_photos >= 5) add('amber', 'photos', `${h.flagged_photos} photos waiting for review`, 'Owners cannot go live with a flagged photo.', 'photos');
  if (h.parking_old >= 1) add('amber', 'parking', `${h.parking_old} parking ${h.parking_old === 1 ? 'request has' : 'requests have'} waited over 2 days`, '', 'parking');

  const rank = { red: 0, amber: 1 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
