import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useAuth, usePagedRows } from '../lib/auth.jsx';
import { enablePush, hasPhonePush } from '../lib/push.js';
import { getLang, loadInterfaceTranslations, setLang, t, useLang } from '../lib/i18n.js';
import { BackBtn, Chip, fmtDate, Spinner, useConfirm, useToast } from '../components/ui.jsx';

const profileIconPaths = {
  account: 'M20 21v-2a7 7 0 0 0-14 0v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  language: 'M3 5h12M9 3v2M5 5c1 5 4 8 8 10M13 5c-1 5-4 8-8 10M14 21l4-10 4 10M15.5 17h5',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  check: 'M5 12l4 4L19 6',
  checkAll: 'M2 12l4 4L16 6M11 15l2 2 9-10',
  checkCircle: 'M22 11v1a10 10 0 1 1-6-9M22 4L12 14l-3-3',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  document: 'M14 2H6v20h12V6zM14 2v5h5M9 12h6M9 16h6',
  chevron: 'M9 5l7 7-7 7',
  clock: 'M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  request: 'M8 2v4M16 2v4M3 9h18M3 4h18v18H3zM8 15l3 3 5-5',
  chat: 'M21 11a9 9 0 0 1-9 9H4l-3 2V11a10 10 0 0 1 20 0zM7 10h10M7 14h6',
  equipment: 'M3 7h12v11H3zM15 11h4l3 4v3h-7M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  logout: 'M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M14 8l4 4-4 4M8 12h10',
};

function ProfileIcon({ name, className = '' }) {
  return <svg className={`me-icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={profileIconPaths[name] || profileIconPaths.bell} /></svg>;
}

function notificationIcon(kind) {
  if (kind?.startsWith('request_')) return 'request';
  if (kind?.startsWith('registration_')) return 'document';
  if (kind?.startsWith('equipment_')) return 'equipment';
  if (['reply', 'mention', 'chat'].includes(kind)) return 'chat';
  return 'bell';
}

function notificationTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const daysAgo = Math.floor((startOfToday - startOfDate) / 86400000);
  if (daysAgo === 0) return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (daysAgo === 1) return 'Yesterday';
  return fmtDate(value);
}

function notificationCategory(kind) {
  if (kind?.startsWith('request_')) return 'Request update';
  if (kind?.startsWith('registration_')) return 'Registration update';
  if (kind?.startsWith('equipment_')) return 'Equipment update';
  if (['reply', 'mention', 'chat'].includes(kind)) return 'Chat updates';
  return 'RIGR update';
}

// Chat activity is displayed in six-hour windows in Me (roughly four digest
// slots per day). The individual rows remain in the database so links,
// read-state, and audit history are not lost.
function groupChatNotifications(rows) {
  const groups = new Map();
  const result = [];
  for (const row of rows || []) {
    if (!['reply', 'mention'].includes(row.kind)) {
      result.push(row);
      continue;
    }
    const time = new Date(row.created_at).getTime();
    const bucket = Number.isFinite(time) ? Math.floor(time / (6 * 60 * 60 * 1000)) : `unknown:${row.id}`;
    let group = groups.get(bucket);
    if (!group) {
      group = { ...row, id: `chat-digest-${bucket}`, digest: true, items: [], kind: 'chat', latest_kind: row.kind, read: true };
      groups.set(bucket, group);
      result.push(group);
    }
    group.items.push(row);
    group.read &&= !!row.read;
    if (new Date(row.created_at).getTime() > new Date(group.created_at).getTime()) {
      group.created_at = row.created_at;
      group.ref_id = row.ref_id;
      group.message_id = row.message_id;
      group.latest_kind = row.kind;
    }
  }
  return result;
}

export default function Me() {
  useLang();
  const { profile, alias, refresh } = useAuth();
  const nav = useNavigate();
  const { rows: notes, reload, loadMore, hasMore, loading: notesLoading, error: notesError } = usePagedRows('notifications', { eq: { user_id: profile.id }, order: ['created_at', false] }, 20);
  const displayNotes = useMemo(() => groupChatNotifications(notes), [notes]);
  const displayName = profile.business_name || alias || 'RIGR Member';
  const handle = alias ? `@${alias}` : 'Username unavailable';
  const initials = displayName.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const [, setToast, toastEl] = useToast();
  const [pushBusy, setPushBusy] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [pushEnabledFor, setPushEnabledFor] = useState(null);
  useEffect(() => {
    let active = true;
    hasPhonePush(profile.id).then((enabled) => {
      if (active && enabled) setPushEnabledFor(profile.id);
    }).catch(() => {});
    return () => { active = false; };
  }, [profile.id]);
  const markAll = async () => {
    try { await db.from('notifications').update({ read: true }, { eq: { user_id: profile.id, read: false } }); reload(); }
    catch { setToast('Could not mark notifications as read.'); }
  };
  const markNotificationRead = async (id) => {
    try {
      await db.from('notifications').update({ read: true }, { eq: { id, user_id: profile.id, read: false } });
      reload();
    } catch {
      setToast('Could not mark the notification as read.');
    }
  };
  const markChatDigestRead = async (group) => {
    const ids = group.items.filter((item) => !item.read).map((item) => item.id);
    if (!ids.length) return;
    try {
      await Promise.all(ids.map((id) => db.from('notifications').update({ read: true }, { eq: { id, user_id: profile.id, read: false } })));
      reload();
    } catch { setToast('Could not mark the chat notifications as read.'); }
  };
  const doPush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const result = await enablePush(profile.id);
      if (result.ok) {
        setPushEnabledFor(profile.id);
        const confirmation = await db.callFn('push-confirmation', { endpoint: result.endpoint }).catch(() => null);
        if (confirmation?.accepted) {
          setToast('A confirmation notification was sent to this device.');
        } else {
          const enabled = await hasPhonePush(profile.id).catch(() => false);
          if (!enabled) setPushEnabledFor(null);
          setToast('Could not confirm delivery of the test notification.');
        }
      } else {
        const messages = {
          unsupported: 'On iPhone, open RIGR from its Home Screen icon to turn on notifications.',
          denied: 'Allow RIGR notifications in your device settings, then try again.',
          unconfigured: 'Phone notifications are not configured for this deployment.',
          default: 'Allow notifications when prompted, then try again.',
        };
        setToast(messages[result.reason] || 'Could not turn on notifications.');
      }
    } catch {
      setToast('Could not register this device for notifications. Try again.');
    } finally {
      setPushBusy(false);
    }
  };
  const changeLanguage = async (language) => {
    if (savingLanguage || language === getLang()) return;
    setSavingLanguage(true);
    try {
      const [saved] = await db.from('profiles').update({ lang: language }, { eq: { id: profile.id } });
      if (saved?.lang !== language) throw new Error('Language preference was not saved.');
      setLang(saved.lang);
      if (saved.lang === 'hi') void loadInterfaceTranslations();
      await refresh();
    } catch {
      setToast('Could not save your language preference. Please try again.');
    } finally { setSavingLanguage(false); }
  };
  const [confirm, confirmEl] = useConfirm();
  const clearNotifications = async (id) => {
    if (clearing) return;
    if (!id && !(await confirm('Clear all notifications?', 'This permanently deletes your saved notifications, including older ones.', 'Clear all'))) return;
    setClearing(true);
    try {
      const deleted = Array.isArray(id)
        ? (await Promise.all(id.map((notificationId) => db.from('notifications').delete({ eq: { user_id: profile.id, id: notificationId } })))).flat()
        : await db.from('notifications').delete({ eq: { user_id: profile.id, ...(id ? { id } : {}) } });
      await reload();
      if (!deleted?.length) {
        setToast('No notifications were cleared. Refresh and try again.');
        return;
      }
      setToast(id ? 'Notification cleared.' : 'Notifications cleared.');
    } catch {
      setToast('Could not clear notifications. Please try again.');
    } finally {
      setClearing(false);
    }
  };
  const out = async () => {
    const ok = await confirm('Log out?', 'Are you sure you want to log out of RIGR?', 'Log out');
    if (!ok) return;
    await db.auth.signOut();
    nav('/', { replace: true });
  };
  return (
    <div className="me-page me-profile-card">
      {confirmEl}
      {toastEl}
      <div className="me-heading">
        <BackBtn to="/app/equipment" />
        <div>
          <h1>{t('Profile')}</h1>
        </div>
        <Chip kind="ok"><ProfileIcon name="checkCircle" />Active</Chip>
      </div>

      <section className="me-section me-account">
        <h2 className="me-label"><span className="me-section-icon"><ProfileIcon name="account" /></span>Account</h2>
        <div className="me-account-row">
          <span className="me-avatar">{initials || 'R'}</span>
          <div className="me-account-name"><strong data-no-translate>{displayName}</strong><span data-no-translate>{handle}</span></div>
        </div>
      </section>
      {!alias && <UsernamePicker profile={profile} refresh={refresh} setToast={setToast} />}

      <section className="me-section me-language">
        <h2 className="me-label"><span className="me-section-icon"><ProfileIcon name="language" /></span>App Language</h2>
        <p className="me-description">Use RIGR in English or Hindi.</p>
        <div className="me-language-toggle" role="group" aria-label="App language">
          <button type="button" className={getLang() === 'en' ? 'active' : ''} aria-pressed={getLang() === 'en'} disabled={savingLanguage} onClick={() => changeLanguage('en')}><ProfileIcon name="check" className={getLang() === 'en' ? '' : 'is-hidden'} /><span>English</span></button>
          <button type="button" className={getLang() === 'hi' ? 'active' : ''} aria-pressed={getLang() === 'hi'} disabled={savingLanguage} onClick={() => changeLanguage('hi')}><ProfileIcon name="check" className={getLang() === 'hi' ? '' : 'is-hidden'} /><span>हिन्दी</span></button>
        </div>
      </section>

      <section className="me-section me-notifications">
        <div className="me-section-head">
          <h2 className="me-label"><span className="me-section-icon"><ProfileIcon name="bell" /></span>Notifications <b className="me-count" aria-label={`${(notes || []).filter((n) => !n.read).length} unread notifications`}>{(notes || []).filter((n) => !n.read).length}</b></h2>
          {notes?.length > 0 && <div className="me-note-actions">
            {notes.some((n) => !n.read) && <button type="button" className="me-mark" disabled={clearing} onClick={markAll}><ProfileIcon name="checkAll" />Mark All Read</button>}
            <button type="button" className="me-mark" disabled={clearing} onClick={() => clearNotifications()}><ProfileIcon name="trash" />{clearing ? 'Clearing…' : 'Clear All'}</button>
          </div>}
        </div>
        {!notes ? null : (() => {
          return displayNotes.length === 0 ? <div className="me-empty-notes"><ProfileIcon name="bell" /><div><strong>No notifications</strong><p>New updates will appear here.</p></div></div> : (
            <div className="me-note-list">
              {displayNotes.map((n) => {
                const latestKind = n.digest ? n.latest_kind : n.kind;
                let target = '/app/equipment';
                if (n.ref_id && ['reply', 'mention'].includes(latestKind)) target = `/app/community/t/${n.ref_id}`;
                if (latestKind?.startsWith('request_')) target = '/app/parking/requests';
                if (latestKind === 'registration_correction') target = '/register';
                const params = new URLSearchParams({ notification: n.digest ? (n.items[0]?.id || n.id) : n.id });
                if (n.ref_id) params.set('notification_ref', n.ref_id);
                if (n.message_id) params.set('notification_message', n.message_id);
                if (latestKind) params.set('notification_kind', latestKind);
                return (
                <div className="me-note-row" key={n.id}>
                <Link
                  to={`${target}?${params.toString()}`}
                  className={`me-note ${n.read ? 'is-read' : ''}`}
                  onClick={() => {
                    if (n.digest) void markChatDigestRead(n);
                    else if (!n.read) void markNotificationRead(n.id);
                  }}
                >
                  <span className="me-note-symbol" aria-hidden="true"><ProfileIcon name={notificationIcon(n.digest ? 'chat' : latestKind)} />{!n.read && <i className="me-unread-dot" />}</span>
                  <span className="me-note-body">
                    <strong>{n.digest ? `${n.items.length} new chat notification${n.items.length === 1 ? '' : 's'}` : n.text}</strong>
                    <span className="me-note-meta"><small>{notificationCategory(n.digest ? 'chat' : n.kind)}</small><span className="me-note-time"><ProfileIcon name="clock" /><time dateTime={n.created_at}>{notificationTime(n.created_at)}</time></span></span>
                  </span>
                </Link>
                <button type="button" className="me-mark me-clear-note" aria-label={`Clear notification: ${n.digest ? 'chat updates' : n.text}`} disabled={clearing} onClick={() => clearNotifications(n.digest ? n.items.map((item) => item.id) : n.id)}>Clear</button>
                </div>
                );
              })}
            </div>
          );
        })()}
        {notesError && <button type="button" className="me-mark" onClick={reload}>Retry notifications</button>}
        {notes?.length > 0 && hasMore && <button type="button" className="me-mark" disabled={notesLoading} onClick={loadMore}>
          {notesLoading ? 'Loading…' : 'Load older notifications'}
        </button>}
        {pushEnabledFor === profile.id
          ? <p className="me-push-status" role="status"><ProfileIcon name="checkCircle" />Phone notifications are on for this device.</p>
          : <button className="me-push" onClick={doPush} disabled={pushBusy}><ProfileIcon name="bell" />{pushBusy ? 'Turning on notifications…' : 'Turn On Phone Notifications'}</button>}
      </section>

      <div className="me-footer">
        <button className="me-logout" onClick={out}>
          <ProfileIcon name="logout" />
          {t('Log out')}
        </button>
        <p className="me-signed-in"><ProfileIcon name="account" /><span>Signed in as <span data-no-translate>{handle}</span></span></p>
        <Link to="/app/me/terms" className="me-terms">
          <ProfileIcon name="document" />{t('Terms and Conditions')}<ProfileIcon name="chevron" />
        </Link>
      </div>
    </div>
  );
}

function UsernamePicker({ profile, refresh, setToast }) {
  const [offers, setOffers] = useState(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    db.rpc('offer_aliases')
      .then((rows) => {
        if (!active) return;
        const names = (rows || []).slice(0, 5);
        setOffers(names);
        setSelected(names[0]?.id || '');
      })
      .catch((e) => { if (active) setErr(e.message || 'Could not load usernames.'); });
    return () => { active = false; };
  }, []);

  const choose = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setErr('');
    try {
      await db.rpc('choose_alias', { pick: selected });
      await refresh();
      setToast(t('Username selected.'));
    } catch (e) {
      setErr(e.message || 'Could not save your username.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack">
      <h2 style={{ margin: 0, fontSize: 'var(--text-body)' }}>{t('Choose a username')}</h2>
      <p className="small muted" style={{ margin: 0 }}>{t('Select one of these available names. It cannot be changed later.')}</p>
      {offers === null ? <Spinner /> : offers.length === 0 ? (
        <p className="small muted" role="status">{t('No usernames are available right now. Please try again later.')}</p>
      ) : (
        <div className="alias-list" role="radiogroup" aria-label={t('Available usernames')}>
          {offers.map((name) => (
            <button
              key={name.id}
              type="button"
              role="radio"
              aria-checked={selected === name.id}
              className={`alias-opt ${selected === name.id ? 'sel' : ''}`}
              disabled={busy}
              onClick={() => setSelected(name.id)}
            >
              @{name.alias}
            </button>
          ))}
        </div>
      )}
      {err && <div className="field-error" role="alert">{err}</div>}
      <button type="button" className="btn primary block" disabled={busy || !selected} onClick={choose}>
        {busy ? '...' : t('Confirm name')}
      </button>
    </section>
  );
}
