import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { db } from '../lib/db.js';
import { EQUIPMENT_TYPES, RIGR_WHATSAPP } from '../lib/config.js';
import { useAuth, usePagedRows, useRows } from '../lib/auth.jsx';
import { startVoice, voiceSupported } from '../lib/voice.js';
import { getLang, t, useLang } from '../lib/i18n.js';
import { COMMUNITY_TABLES, getCommunityTables, getHelpfulMarksTable, MACHINE_CHANNELS } from '../../shared/communityTables.js';
import { useNotificationHighlight } from '../lib/useNotificationHighlight.js';
import { buildReplyTree, loadReplyParents } from '../../shared/communityReplies.js';
import { BackBtn, Chip, PolicyFooter, Sheet, Spinner, fmtDate, useConfirm, useToast } from '../components/ui.jsx';
import FeatureIcon from '../components/FeatureIcon.jsx';
import VendorAuthorLink from '../components/admin/VendorAuthorLink.jsx';

const MAX = 500;
const INITIAL_MESSAGE_PAGE_SIZE = 3;
const NEXT_MESSAGE_PAGE_SIZE = 3;
const pendingChannelOpens = new Map();

function resolveChannel(userId, roomId, title) {
  const key = JSON.stringify([userId, roomId, title]);
  if (!pendingChannelOpens.has(key)) {
    const request = (async () => {
      const { threads } = getCommunityTables(roomId);
      const rows = await db.from(threads).select({ eq: { room_id: roomId, title, status: 'ok' }, order: ['created_at', true], limit: 1 });
      return rows[0]?.id;
    })().finally(() => pendingChannelOpens.delete(key));
    pendingChannelOpens.set(key, request);
  }
  return pendingChannelOpens.get(key);
}
const channelPhotos = {
  Exclavator: { src: '/images/community/excavator.jpg', alt: 'Tracked excavator at a construction site', description: 'Digging, maintenance & machine advice' },
  Puclain: { src: '/images/community/poclain.jpg', alt: 'Poclain hydraulic excavator', description: 'Hydraulics, repairs & practical solutions' },
  Jcb: { src: '/images/community/jcb.jpg', alt: 'JCB backhoe loader', description: 'Backhoe questions, fixes & operator tips' },
  Hdd: { src: '/images/community/hdd.jpg', alt: 'Horizontal directional drilling machine', description: 'Drilling, tooling & troubleshooting' },
};
const channelLabels = {
  Exclavator: 'Excavator / Poclain',
  Jcb: 'Backhoe Loader (JCB)',
  Hdd: 'Horizontal Directional Drilling (HDD)',
};

function ChannelHeading({ channel, title, message }) {
  const isThread = title !== undefined;
  const label = isThread ? title : channelLabels[channel] || channel;
  const description = isThread ? message : channelPhotos[channel]?.description || 'Machine discussion';
  return (
    <section className="community-thread-channel-simple" data-channel={channel} aria-label={`${label} chat`}>
      <div>
        {isThread ? <h1 data-no-translate>{label}</h1> : <strong>{label}</strong>}
        {description && <span data-no-translate={isThread ? '' : undefined}>{description}</span>}
      </div>
      <span className="community-thread-channel-bubble" aria-hidden="true"><img src="/images/community/chat-logo.png" alt="" /></span>
    </section>
  );
}
const roomDisplayName = (room) => {
  if (room?.id === 'general' || room?.name?.toLowerCase() === 'general') return 'Technical';
  if (room?.id === 'breakdown-support' || room?.name?.toLowerCase() === 'breakdown support') return 'Gyan Center';
  if (room?.id === 'delhi-ncr' || room?.name?.toLowerCase() === 'delhi ncr') return 'Delhi/NCR';
  return room?.name || '';
};
const roomBackgrounds = {
  general: '/images/community/excavator.jpg',
  'delhi-ncr': '/images/community/delhi-ncr-bg.png',
  'breakdown-support': '/images/community/gyan-center-bg.png',
};

const roomFeatureIcons = { 'delhi-ncr': 'location', 'breakdown-support': 'service' };
const BLOCK_TEXT = {
  abuse: 'Abusive language is not allowed here.', sexual: 'Sexual content is not allowed here.',
  contact: 'Contact details cannot be shared here. Please ask RIGR to connect you.',
  location: 'Please do not ask for or share locations in Community chat. Ask RIGR to connect you.',
  link: 'Links cannot be shared in Community chat.',
  rates: "Rates can't be discussed here. Please ask RIGR.", business: 'Please do not share business or employer names here.', spam: 'This looks like spam.',
};
const ago = (d) => { const s = Math.max(1, (Date.now() - new Date(d)) / 1000); if (s < 60) return 'now'; if (s < 3600) return `${Math.floor(s / 60)}m`; if (s < 86400) return `${Math.floor(s / 3600)}h`; return fmtDate(d); };

function useAuthors() {
  const { rows } = useRows('authors');
  return useMemo(() => {
    const valid = (rows || []).filter((a) => a && a.alias);
    const byId = new Map(valid.map((a) => [a.id, a]));
    const byAlias = new Map(valid.map((a) => [String(a.alias).toLowerCase(), a]));
    return { list: valid, byId, byAlias };
  }, [rows]);
}

// ------------------------------------------------------------------ composer
function ComposerDock({ children }) {
  const dockRef = useRef(null);

  useLayoutEffect(() => {
    const dock = dockRef.current;
    const viewport = window.visualViewport;
    if (!viewport) return undefined;

    let frame = null;
    const update = () => {
      frame = null;
      // The mobile keyboard can resize and pan the visual viewport without resizing the page.
      const hiddenBottom = document.documentElement.clientHeight - viewport.height - viewport.offsetTop;
      dock.style.setProperty('--composer-viewport-bottom', `${Math.max(0, hiddenBottom)}px`);
    };
    const scheduleUpdate = () => {
      if (frame === null) frame = window.requestAnimationFrame(update);
    };

    update();
    viewport.addEventListener('resize', scheduleUpdate);
    viewport.addEventListener('scroll', scheduleUpdate);
    window.addEventListener('resize', scheduleUpdate);
    return () => {
      viewport.removeEventListener('resize', scheduleUpdate);
      viewport.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, []);

  // The page's entrance animation transforms its contents, including fixed descendants.
  return createPortal(<div ref={dockRef} className="tw-composer-dock">{children}</div>, document.body);
}

// The server moderates the message before saving or delivering it.
function Composer({ onSend, withTitle = false, replyTo = null, onCancel, authors, selfId, participantIds = null }) {
  useLang();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [blockedDraft, setBlockedDraft] = useState(null);
  const [listening, setListening] = useState(false);
  const [cool, setCool] = useState(false);
  // Private preview stays in the visible composer, even for a first channel
  // message or a reply outside the current page. Only saved rows enter the feed.
  const [outgoing, setOutgoing] = useState(null);
  const [unsent, setUnsent] = useState(null);
  const draft = useRef(null);
  useLayoutEffect(() => { draft.current = { title, text, replyTo }; }, [title, text, replyTo]);
  const sending = useRef(false);
  const cooldown = useRef(null);
  useEffect(() => () => clearTimeout(cooldown.current), []);
  const [err, setErr] = useState('');
  const stop = useRef(null);
  const taRef = useRef(null);

  useEffect(() => {
    if (!replyTo) return;
    const mention = `@${replyTo.alias} `;
    setText((prev) => (prev.toLowerCase().startsWith(mention.toLowerCase()) ? prev : `${mention}${prev}`));
    setTimeout(() => taRef.current?.focus(), 0);
  }, [replyTo]);

  const full = `${title} ${text}`.trim();

  const mentionList = useMemo(
    () => (participantIds ? authors.list.filter((a) => participantIds.has(a.id)) : authors.list),
    [authors.list, participantIds],
  );

  const manualTags = useMemo(() => {
    const names = [...text.matchAll(/@([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase());
    return [...new Set(names)].map((n) => authors.byAlias.get(n)).filter((a) => a && a.id !== selfId && (!participantIds || participantIds.has(a.id)));
  }, [text, authors, selfId, participantIds]);
  const tooManyTags = manualTags.length > 3;

  const typing = /@([\p{L}\p{N}_]*)$/u.exec(text);
  const suggestions = typing ? mentionList.filter((a) => a.id !== selfId && a.alias.toLowerCase().startsWith(typing[1].toLowerCase())).slice(0, 5) : [];
  const pick = (a) => { setText(text.replace(/@([\p{L}\p{N}_]*)$/u, `@${a.alias} `)); taRef.current?.focus(); };
  const handleTextChange = (e) => {
    setErr('');
    setBlockedDraft(null);
    setText(e.target.value);
  };

  const blocked = blockedDraft === full;
  const canSend = !!text.trim() && (!withTitle || !!title.trim()) && text.length <= MAX && !blocked && !tooManyTags && !cool && !outgoing;

  const mic = () => {
    if (listening) { stop.current?.(); return; }
    setListening(true);
    const base = text ? `${text} ` : '';
    stop.current = startVoice({
      lang: getLang() === 'hi' ? 'hi-IN' : 'en-IN',
      onText: (tx) => setText((base + tx).slice(0, MAX)),
      onEnd: () => setListening(false),
      onError: () => { setListening(false); setErr('Voice typing is not available here. You can type instead.'); },
    });
  };

  const send = async (e) => {
    e.preventDefault();
    if (!canSend || sending.current) return;
    sending.current = true;
    setErr(''); setCool(true);
    cooldown.current = setTimeout(() => setCool(false), 3000);
    const payload = { title: title.trim().slice(0, 25), text: text.trim(), tagged: manualTags.slice(0, 3).map((a) => a.id) };
    setTitle(''); setText(''); setBlockedDraft(null);
    setOutgoing({ ...payload, replyTo });
    let res;
    try {
      res = await onSend(payload);
    } catch (error) {
      res = { ok: false, error: error.message };
    } finally {
      sending.current = false;
      setOutgoing(null);
    }
    if (!res?.ok) {
      const reason = BLOCK_TEXT[res?.verdict?.c] || res?.error || 'This message cannot be posted.';
      const next = draft.current;
      if (next.replyTo !== replyTo || (next.text && next.text !== text) || (next.title && next.title !== title)) {
        // Don't overwrite the next draft or put a failed reply on a different parent.
        setUnsent({ ...payload, reason });
      } else {
        setText(text);
        setTitle(title);
        if (res?.verdict?.v === 'block') setBlockedDraft(full);
        setErr(reason);
      }
    }
  };

  return (
    <form className="composer stack" onSubmit={send} noValidate style={{ borderRadius: 20, padding: '.5rem .6rem' }}>
      {outgoing && <div className="composer-preview" role="status">
        <div className="pending-send-state">
          <span className="pull-refresh-spinner" aria-hidden="true" />
          <b>{t('You')}</b>
          {outgoing.replyTo && <span>{t('Replying to')} <b data-no-translate>@{outgoing.replyTo.alias}</b></span>}
          <span>{t('Checking…')}</span>
        </div>
        <div data-no-translate>
          {outgoing.title && <strong>{outgoing.title}</strong>}
          <div>{outgoing.text}</div>
        </div>
      </div>}
      {unsent && !outgoing && <div className="composer-preview" role="alert">
        <div className="row between small">
          <b>{t('Not sent')}</b>
          <button type="button" className="linkbtn" onClick={() => setUnsent(null)}>{t('Dismiss')}</button>
        </div>
        <span className="field-error">{t(unsent.reason)}</span>
        <div data-no-translate>{unsent.title && <strong>{unsent.title}</strong>}<div>{unsent.text}</div></div>
      </div>}
      {replyTo && replyTo !== outgoing?.replyTo && <div className="row between small" style={{ padding: '0 .35rem' }}><span>{t('Replying to')} <b data-no-translate>@{replyTo.alias}</b></span><button type="button" className="linkbtn" onClick={onCancel} aria-label="Cancel reply" title="Cancel reply" style={{ fontSize: 'var(--text-section)', lineHeight: 1, padding: '.1rem .35rem', textDecoration: 'none' }}>×</button></div>}
      {withTitle && <input aria-label="Title" placeholder="Title (max 25 characters)" maxLength={25} value={title} onChange={(e) => { setTitle(e.target.value); setErr(''); setBlockedDraft(null); }} />}
      <div className="row" style={{ alignItems: 'center', gap: '.4rem' }}>
        <textarea
          ref={taRef}
          className="grow"
          aria-label="Message"
          rows={1}
          maxLength={MAX}
          placeholder={replyTo ? 'Write a reply...' : 'Message... (@ to tag)'}
          value={text}
          onChange={handleTextChange}
          style={{ minHeight: 42, height: 42, maxHeight: 110, borderRadius: 22, background: '#f1f5f9', padding: '.55rem .95rem', resize: 'none', lineHeight: 1.35 }}
        />
        {voiceSupported() && (
          <button
            type="button"
            className={`btn icon ${listening ? 'primary' : ''}`}
            onClick={mic}
            aria-pressed={listening}
            aria-label="Voice typing"
            style={{ width: 42, height: 42, minWidth: 42, minHeight: 42, borderRadius: '50%', padding: 0, borderColor: '#cbd5e1' }}
          >
            {listening ? '■' : '🎤'}
          </button>
        )}
        {blocked ? (
          <button
            type="button"
            className="btn primary"
            onClick={() => taRef.current?.focus()}
            aria-label="Edit blocked message"
            style={{ width: 42, height: 42, minWidth: 42, minHeight: 42, borderRadius: '50%', padding: 0, background: '#dc2626', borderColor: '#dc2626' }}
          >
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </button>
        ) : (
          <button
            className="btn primary"
            disabled={!canSend}
            aria-busy={!!outgoing}
            aria-label={t('Send')}
            style={{ width: 42, height: 42, minWidth: 42, minHeight: 42, borderRadius: '50%', padding: 0 }}
          >
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 2L11 13" />
              <path d="M22 2L15 22L11 13L2 9L22 2Z" />
            </svg>
          </button>
        )}
      </div>
      {suggestions.length > 0 && <div className="suggest" role="listbox">{suggestions.map((a) => <button type="button" key={a.id} role="option" onClick={() => pick(a)}>@{a.alias}</button>)}</div>}
      {(text.length > 800 || tooManyTags) && (
        <div className="row between small muted" style={{ padding: '0 .35rem' }}>
          <span>{text.length > 800 ? `${text.length}/${MAX}` : ''}</span>
          <span>{tooManyTags ? 'You can tag up to 3 people.' : ''}</span>
        </div>
      )}
      {err && <div className="field-error" role="alert">{t(err)}</div>}
    </form>
  );
}

// ------------------------------------------------------------------ rooms
export default function Community() {
  useLang();
  const { profile } = useAuth();
  const { rows: rooms } = useRows('rooms', { order: ['sort', true] });
  const { rows: notes } = useRows('notifications', { eq: { read: false, user_id: profile?.id || '-' } }, [profile?.id]);
  const [newRooms, setNewRooms] = useState(() => new Set());

  useEffect(() => {
    if (!notes) return undefined;
    // Notifications already carry their room. Avoid querying every room's
    // thread table just to paint the Community landing screen.
    setNewRooms(new Set(notes.map((n) => n.room_id).filter(Boolean)));
    return undefined;
  }, [notes]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', paddingBottom: '5.5rem' }}>
      <div className="row between"><h1 className="compact-page-heading" style={{ margin: 0 }}>{t('Community')}</h1></div>
      <div className="community-room-list">
        {!rooms ? <Spinner /> : rooms.filter((r) => r.id !== 'excavator-technical' && !/^excavator\s*[-–]\s*technical$/i.test(r.name || '')).map((r) => (
          <Link key={r.id} to={`/app/community/${r.id}`} className="card room" style={{ '--room-bg': `url("${roomBackgrounds[r.id] || '/images/community/excavator.jpg'}")` }}>
            <span className="room-icon"><FeatureIcon name={roomFeatureIcons[r.id] || 'community'} compact /></span>
            <span className="room-divider" aria-hidden="true" />
            <span className="room-copy"><strong>{roomDisplayName(r)} {newRooms.has(r.id) && <span className="community-new-badge">New</span>}</strong><span className="small muted">{r.description}</span></span>
            <span className="room-arrow" aria-hidden="true">›</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ one room
export function Room() {
  useLang();
  const { roomId } = useParams();
  const tbl = getCommunityTables(roomId);
  const { profile } = useAuth();
  const nav = useNavigate();
  const authors = useAuthors();
  const { rows: rooms } = useRows('rooms');
  const { rows: notes } = useRows('notifications', { eq: { read: false, user_id: profile?.id || '-' } }, [profile?.id]);
  const room = rooms?.find((r) => r.id === roomId);
  const isGeneral = roomId === 'general' || room?.name?.toLowerCase() === 'general';
  const [sortBy, setSortBy] = useState('last_activity');
  const { rows: threads, loadMore: loadMoreThreads, hasMore: hasMoreThreads, loading: threadsLoading } = usePagedRows(tbl.threads, { eq: { room_id: roomId, status: 'ok' }, order: [sortBy, false] }, 25, [roomId, sortBy], !isGeneral, 'room_id');
  const { rows: blocks } = useRows('blocks', { eq: { blocker_id: profile.id } });
  const [composing, setComposing] = useState(false);
  const [toast, setToast, toastEl] = useToast();
  const [confirm, confirmEl] = useConfirm();
  const blocked = new Set((blocks || []).map((b) => b.blocked_id));
  const newThreadIds = useMemo(() => new Set((notes || []).map((n) => n.ref_id).filter(Boolean)), [notes]);
  const loadMoreRef = useRef(null);
  const sorted = useMemo(() => [...(threads || [])].filter((x) => !blocked.has(x.author_id)).sort((a, b) => (b.pinned - a.pinned)), [threads, blocks]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loadMoreRef.current || !hasMoreThreads) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) loadMoreThreads();
    }, { rootMargin: '320px 0px' });
    observer.observe(loadMoreRef.current);
    return () => observer.disconnect();
  }, [hasMoreThreads, loadMoreThreads]);

  const post = async ({ title, text, tagged }) => {
    try {
      const res = await db.callFn('post', { roomId, title, text, tagged });
      if (res.ok) {
        setComposing(false);
        setToast(res.verdict?.v === 'hold' ? 'Sent for review.' : 'Posted.');
        if (res.id && res.verdict?.v !== 'hold') nav(`/app/community/${roomId}/t/${res.id}`);
      }
      return res;
    } catch (error) {
      return { ok: false, error: error.message || 'Could not post. Please try again.' };
    }
  };
  const isGeneralRoom = roomId === 'general' || room?.name?.toLowerCase() === 'general';
  const machineChannels = isGeneralRoom ? MACHINE_CHANNELS : EQUIPMENT_TYPES;
  const openChannel = (title) => {
    nav(`/app/community/${roomId}/channel/${encodeURIComponent(title)}`);
  };
  return (
    <div className="stack" style={{ gap: '14px', paddingBottom: '5.5rem' }}>
      {toastEl}
      {confirmEl}
      <div className="row between" style={{ gap: '.6rem' }}>
        <div className="row" style={{ gap: '.6rem', minWidth: 0 }}>
          <BackBtn to="/app/community" />
          <h1 style={{ margin: 0, fontSize: 'var(--text-section)', lineHeight: 1.2 }}>{roomDisplayName(room)}</h1>
        </div>
        {!isGeneral && (
          <select
            aria-label="Sort posts"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            style={{ width: 'auto', minHeight: 34, height: 34, padding: '0 .6rem', fontSize: 'var(--text-label)', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: 'var(--navy)', fontWeight: 'var(--font-bold)' }}
          >
            <option value="last_activity">Most Active</option>
            <option value="created_at">Newest</option>
            <option value="reply_count">Most Replies</option>
          </select>
        )}
      </div>
      {isGeneral ? (
        <div className="stack" style={{ gap: '12px' }}>
          {!isGeneralRoom && (
          <button
            type="button"
            className="card"
            style={{ width: '100%', textAlign: 'left', cursor: 'pointer', margin: 0, padding: '.9rem 1rem', background: 'linear-gradient(135deg, #fff7ed 0%, #ffffff 100%)', border: '1px solid #fed7aa', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '.75rem' }}
            onClick={() => openChannel('General Chat')}
          >
            <div>
              <div style={{ fontWeight: 'var(--font-bold)', fontSize: 'var(--text-body)', color: 'var(--navy)' }}>General Chat</div>
              <div className="small muted" style={{ marginTop: 2 }}>Open discussion for all members</div>
            </div>
            <Chip kind="orange">Open</Chip>
          </button>
          )}
          <div className="machine-channel-heading"><h2>Machine Channels</h2><span>Choose Your Machine To Join The Conversation</span></div>
          <div className={`machine-channel-grid${isGeneralRoom ? ' machine-channel-grid-photos' : ''}`}>
            {machineChannels.map((type, i) => {
              const photo = isGeneralRoom ? channelPhotos[type] : null;
              const displayType = channelLabels[type] || type;
              const palette = [
                ['#fff7ed', '#fed7aa', '#c2410c'],
                ['#eff6ff', '#bfdbfe', '#1d4ed8'],
                ['#ecfdf5', '#a7f3d0', '#047857'],
                ['#fdf4ff', '#f5d0fe', '#a21caf'],
                ['#fefce8', '#fef08a', '#a16207'],
                ['#f0f9ff', '#bae6fd', '#0369a1'],
                ['#fff1f2', '#fecdd3', '#be123c'],
                ['#f5f3ff', '#ddd6fe', '#6d28d9'],
              ];
              const [bg, border, accent] = palette[i % palette.length];
              return (
                <button
                  key={type}
                  type="button"
                  className="machine-channel-card"
                  data-channel={type}
                  aria-label={`Open ${displayType} chat`}
                  style={{ '--channel-tint': bg, '--channel-border': border, '--channel-accent': accent }}
                  onClick={() => openChannel(type)}
                >
                  {photo ? (
                    <div className="machine-channel-visual">
                      <img className="machine-channel-photo" src={photo.src} alt={photo.alt} loading={i === 0 ? 'eager' : 'lazy'} fetchPriority={i === 0 ? 'high' : 'low'} decoding="async" width="720" height="405" />
                      <div className="machine-channel-copy">
                        <strong className="machine-channel-name">{displayType}</strong>
                        <span className="machine-channel-count">{photo.description}</span>
                      </div>
                      <span className="machine-channel-image-action">Join Chat <span aria-hidden="true">→</span></span>
                    </div>
                  ) : (
                    <>
                      <FeatureIcon name="equipment" compact />
                      <strong className="machine-channel-name">{displayType}</strong>
                      <span className="machine-channel-count">Machine discussion</span>
                      <span className="machine-channel-action">Join Chat <span aria-hidden="true">→</span></span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {!composing ? <button className="btn primary block" onClick={() => setComposing(true)}>+ New post</button>
            : <Composer withTitle authors={authors} selfId={profile.id} onSend={post} />}
          {!threads ? <Spinner /> : sorted.length === 0 ? <p className="muted center">No posts yet. Start the conversation.</p> : sorted.map((th) => {
            const a = authors.byId.get(th.author_id);
            return (
              <article key={th.id} className="card thread community-profile-thread">
                <div className="row wrap-r">{th.pinned && <Chip kind="orange">Pinned</Chip>}{th.kind === 'expert' && <Chip kind="ok">Ask an expert</Chip>}</div>
                <Link className="community-thread-open" to={`/app/community/${roomId}/t/${th.id}`}><strong><span data-no-translate>{th.title}</span> {newThreadIds.has(th.id) && <span className="community-new-badge">New</span>}</strong></Link>
                <span className="small muted"><VendorAuthorLink authorId={a?.is_staff ? null : th.author_id}><span data-no-translate>{a?.alias || 'RIGR'}</span></VendorAuthorLink> · {ago(th.created_at)} · {th.reply_count || 0} {th.reply_count === 1 ? 'reply' : 'replies'}</span>
              </article>
            );
          })}
          {threads && hasMoreThreads && <div ref={loadMoreRef} className="small muted center" style={{ minHeight: 24, padding: '.35rem' }}>{threadsLoading ? 'Loading more posts…' : ''}</div>}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ one thread
function MoreMenu({ children }) {
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const toggle = (e) => {
    e.stopPropagation();
    if (pos) { setPos(null); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const below = window.innerHeight - r.bottom - 14;
      const above = r.top - 14;
      const openUp = below < 120 && above > below;
      setPos({
        ...(openUp ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
        right: Math.max(8, window.innerWidth - r.right),
        maxHeight: Math.max(0, openUp ? above : below),
      });
    }
  };
  useEffect(() => {
    if (!pos) return undefined;
    const close = () => setPos(null);
    const outside = (event) => {
      if (!menuRef.current?.contains(event.target) && !btnRef.current?.contains(event.target)) close();
    };
    const scroll = (event) => { if (!(event.target instanceof Node) || !menuRef.current?.contains(event.target)) close(); };
    const dismiss = (event) => {
      if (event.key === 'Escape') { close(); btnRef.current?.focus(); }
    };
    menuRef.current?.querySelector('button')?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', dismiss);
    };
  }, [pos]);
  return (
    <>
      <button ref={btnRef} type="button" className="linkbtn tw-actions-more" aria-label="More actions" aria-expanded={!!pos} onClick={toggle}>•••</button>
      {pos && createPortal(
        <div ref={menuRef} className="tw-menu" role="group" aria-label="Message actions" onClick={(e) => { e.stopPropagation(); if (e.target.closest('button')) setPos(null); }} style={pos}>
          {children}
        </div>,
        document.body
      )}
    </>
  );
}

export function ChannelEntry() {
  const { roomId, channelTitle: title } = useParams();
  const nav = useNavigate();
  const { profile } = useAuth();
  const authors = useAuthors();
  const [error, setError] = useState('');
  const [empty, setEmpty] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const sending = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setError('');
    setEmpty(false);
    const timer = setTimeout(() => setError('This chat is taking longer than expected.'), 10000);
    resolveChannel(profile.id, roomId, title)
      .then((id) => {
        if (cancelled) return;
        if (id) nav(`/app/community/${roomId}/t/${id}`, { replace: true });
        else setEmpty(true);
      })
      .catch(() => {
        if (!cancelled) setError('Couldn’t open this chat.');
      })
      .finally(() => clearTimeout(timer));
    return () => { cancelled = true; clearTimeout(timer); };
  }, [roomId, title, profile.id, nav, attempt]);

  const send = async ({ text }) => {
    if (sending.current) return { ok: false };
    sending.current = true;
    try {
      const result = await db.callFn('post', { roomId, channel: title, text });
      if (result?.ok && result.threadId) {
        nav(`/app/community/${roomId}/t/${result.threadId}`, { replace: true, state: { messageHeld: result.verdict?.v === 'hold' } });
        return result;
      }
      return result?.ok === false ? result : { ok: false };
    } catch (error) {
      return { ok: false, error: error.message };
    } finally {
      sending.current = false;
    }
  };

  return (
    <div className="stack channel-entry">
      <div className="thread-toolbar"><BackBtn to={`/app/community/${roomId}`} label="Back" /></div>
      <ChannelHeading channel={title} />
      {!empty && <div className="channel-entry-status" role="status">
        {error ? <><span role="alert">{error}</span><button type="button" className="btn small" onClick={() => setAttempt((n) => n + 1)}>Try again</button></> : <><Spinner /><span>Opening chat…</span></>}
      </div>}
      {empty && roomId === 'general' && MACHINE_CHANNELS.includes(title) && (
        <ComposerDock>
          <Composer authors={authors} selfId={profile.id} onSend={send} />
        </ComposerDock>
      )}
    </div>
  );
}

function useThreadPullToRefresh(reloadThread, reloadMessages, messagesLoading) {
  const [refreshing, setRefreshing] = useState('');
  const inProgress = useRef(false);

  useEffect(() => {
    const refresh = async (event) => {
      event.preventDefault();
      if (messagesLoading || inProgress.current) return;
      inProgress.current = true;
      setRefreshing('enter');
      try {
        await Promise.allSettled([reloadThread(), reloadMessages()]);
      } finally {
        setRefreshing('exit');
        await new Promise((resolve) => setTimeout(resolve, 180));
        inProgress.current = false;
        setRefreshing('');
      }
    };
    window.addEventListener('rigr:pull-refresh', refresh);
    return () => window.removeEventListener('rigr:pull-refresh', refresh);
  }, [reloadThread, reloadMessages, messagesLoading]);

  return refreshing;
}

export function ThreadView() {
  const { roomId, threadId } = useParams();
  const { profile } = useAuth();
  const location = useLocation();
  const [resolved, setResolved] = useState(null);
  useEffect(() => {
    if (roomId) return undefined;
    let active = true;
    const candidates = [[null, { threads: 'threads' }], ...Object.entries(COMMUNITY_TABLES)];
    Promise.allSettled(candidates.map(async ([room, tables]) => {
      const rows = await db.from(tables.threads).select({ eq: { id: threadId }, columns: 'id', limit: 1 });
      return rows.length ? { room } : null;
    })).then((results) => {
      if (!active) return;
      const found = results.find((result) => result.status === 'fulfilled' && result.value);
      setResolved({ threadId, room: found?.value?.room || null, failed: !found && results.some((r) => r.status === 'rejected') });
    });
    return () => { active = false; };
  }, [roomId, threadId]);
  if (!roomId && resolved?.threadId !== threadId) return <Spinner />;
  if (!roomId && resolved?.failed) return <p role="alert">Could not open this notification. Please try again.</p>;
  if (!roomId && resolved?.room) return <Navigate to={{ pathname: `/app/community/${resolved.room}/t/${threadId}`, search: location.search, hash: location.hash }} replace />;
  return <Thread key={`${profile.id}:${roomId}:${threadId}`} />;
}

function Thread() {
  useLang();
  const location = useLocation();
  const { roomId, threadId } = useParams();
  const notificationMessageId = new URLSearchParams(location.search).get('notification_message');
  const tbl = getCommunityTables(roomId);
  const nav = useNavigate();
  const { profile, isAdmin } = useAuth();
  const authors = useAuthors();
  // Community chat opens with the newest messages at the top. Users can still
  // switch to the helpful ranking when they want the best technical answer.
  const [sort, setSort] = useState('new');
  const [q, setQ] = useState('');
  const threadFilter = roomId ? { id: threadId, room_id: roomId } : { id: threadId };
  const { rows: ths, error: threadError, reload: reloadThread } = useRows(tbl.threads, { eq: threadFilter }, [roomId, threadId], true, 'id');
  const { rows: msgs, reload: reloadMsgs, mergeRows: mergeMessages, loadMore: loadMoreMsgs, hasMore: hasMoreMsgs, error: messageError, loading: messagesLoading } = usePagedRows(
    tbl.messages,
    { eq: { thread_id: threadId }, order: sort === 'helpful' ? ['helpful_count', false] : ['created_at', false] },
    INITIAL_MESSAGE_PAGE_SIZE,
    [roomId, threadId, sort],
    true,
    'thread_id',
    NEXT_MESSAGE_PAGE_SIZE,
  );
  // Keep fetched parents alongside the other rows so each new reply doesn't
  // fetch the same ancestors again. Pagination still follows the server cursor.
  useEffect(() => {
    if (!msgs) return undefined;
    let active = true;
    loadReplyParents(msgs, (ids) => db.from(tbl.messages).select({ eq: { thread_id: threadId, id: ids } }))
      .then((parents) => { if (active) mergeMessages(parents); })
      .catch(() => {});
    return () => { active = false; };
  }, [msgs, tbl.messages, threadId, mergeMessages]);
  const threadMessages = useMemo(() => msgs || [], [msgs]);
  const refreshing = useThreadPullToRefresh(reloadThread, reloadMsgs, messagesLoading);
  const helpfulTable = getHelpfulMarksTable(tbl.messages);
  const { rows: marks, error: helpfulError, reload: reloadMarks } = useRows(helpfulTable, { eq: { user_id: profile.id } }, [helpfulTable, profile.id]);
  const [helpfulVotes, setHelpfulVotes] = useState({});
  const helpfulPending = useRef(new Set());
  const { rows: blocks } = useRows('blocks', { eq: { blocker_id: profile.id } });
  const { rows: mutes, reload: reloadMutes } = useRows('thread_mutes', { eq: { thread_id: threadId } }, [threadId]);
  const [replyTo, setReplyTo] = useState(null); // message
  const [sentId, setSentId] = useState(null);
  const highlightedMessage = useNotificationHighlight(notificationMessageId || threadId);
  const notificationTargetFetchRef = useRef(null);
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [editErr, setEditErr] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editedMap, setEditedMap] = useState({});
  const [deletedIds, setDeletedIds] = useState(() => new Set());
  const [deletingIds, setDeletingIds] = useState(() => new Set());
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMoreRef = useRef(null);
  const [open, setOpen] = useState({});
  const [tr, setTr] = useState({}); // { [id]: { source, text, shown, busy } }
  const [toast, setToast, toastEl] = useToast();
  const [confirm, confirmEl] = useConfirm();
  const thread = ths?.[0];
  const blocked = useMemo(() => new Set((blocks || []).map((b) => b.blocked_id)), [blocks]);

  useEffect(() => { // mark this thread's notifications read
    db.from('notifications').update({ read: true }, { eq: { user_id: profile.id, ref_id: threadId, read: false } }).catch(() => {});
  }, [threadId, profile.id]);

  const visible = useMemo(() => threadMessages
    .filter((m) => !deletedIds.has(m.id) && !blocked.has(m.author_id) && (m.status === 'ok' || m.author_id === profile.id))
    .map((m) => {
      const savedEdit = editedMap[m.id];
      return savedEdit && (!m.edited_at || Date.parse(m.edited_at) < Date.parse(savedEdit.edited_at))
        ? { ...m, ...savedEdit }
        : m;
    })
    .filter((m) => !q.trim() || String(m.body || '').toLowerCase().includes(q.trim().toLowerCase())),
  [threadMessages, deletedIds, blocked, profile.id, editedMap, q]);
  const tree = useMemo(() => buildReplyTree(visible, sort), [visible, sort]);
  useLayoutEffect(() => {
    if (!sentId) return;
    const row = document.getElementById(`community-message-${sentId}`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [sentId]);
  const participantIds = useMemo(() => {
    const ids = new Set();
    if (thread?.author_id) ids.add(thread.author_id);
    threadMessages.forEach((m) => { if (m?.author_id) ids.add(m.author_id); });
    return ids;
  }, [thread, threadMessages]);
  const hasMore = !!msgs && !messageError && hasMoreMsgs;

  const notificationTargetLoaded = !!notificationMessageId && threadMessages.some((message) => message.id === notificationMessageId);
  useEffect(() => {
    if (!notificationMessageId || !msgs || notificationTargetLoaded || notificationTargetFetchRef.current === notificationMessageId) return undefined;
    notificationTargetFetchRef.current = notificationMessageId;
    db.from(tbl.messages).select({ eq: { id: notificationMessageId, thread_id: threadId } })
      .then((targets) => mergeMessages(targets))
      .catch(() => {});
    return undefined;
  }, [notificationMessageId, msgs, notificationTargetLoaded, tbl.messages, threadId, mergeMessages]);

  useEffect(() => {
    if (!notificationMessageId) return;
    setQ('');
    const ancestors = [];
    let message = threadMessages.find((row) => row.id === notificationMessageId);
    const visited = new Set();
    while (message?.parent_id && !visited.has(message.parent_id)) {
      visited.add(message.parent_id); ancestors.push(message.parent_id);
      message = threadMessages.find((row) => row.id === message.parent_id);
    }
    setOpen((current) => ancestors.some((id) => !current[id]) ? { ...current, ...Object.fromEntries(ancestors.map((id) => [id, true])) } : current);
  }, [notificationMessageId, threadMessages]);

  useEffect(() => {
    if (!hasMore || loadingMore || !loadMoreRef.current) return undefined;
    const el = loadMoreRef.current;
    const obs = new IntersectionObserver((entries) => {
      if (!entries[0]?.isIntersecting) return;
      setLoadingMore(true);
      loadMoreMsgs().finally(() => setLoadingMore(false));
    }, { rootMargin: '120px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loadMoreMsgs, loadingMore]);

  if (!ths) {
    return (
      <div className="stack">
        <BackBtn to={roomId ? `/app/community/${roomId}` : '/app/community'} label="Back" />
        <div className="channel-entry-status" role="status">
          {threadError ? <><span>Couldn’t open this chat.</span><button type="button" className="btn small" onClick={reloadThread}>Try again</button></> : <><Spinner /><span>Opening chat…</span></>}
        </div>
      </div>
    );
  }
  if (!thread) return <div className="stack"><BackBtn to="/app/community" label="Back" /><p className="muted">This post is not available.</p></div>;

  const activeRoomId = thread.room_id || roomId;
  const channelKey = activeRoomId === 'general'
    ? Object.keys(channelPhotos).find((key) => key.toLowerCase() === String(thread.title || '').toLowerCase() || (key === 'Exclavator' && String(thread.title || '').toLowerCase() === 'excavator'))
    : null;
  const iAmOP = thread.author_id === profile.id;
  const muted = !!thread.replies_locked;

  const send = async ({ text, tagged }) => {
    const target = replyTo;
    const parentId = target?.id ?? null;
    const scrollAtSend = window.scrollY;
    const res = await db.callFn('post', { roomId: activeRoomId, threadId, parentId, text, tagged, autoTag: target?.author_id });
    if (!res?.ok) return res;
    setReplyTo((selected) => selected === target ? null : selected);
    if (parentId) setOpen((prev) => ({ ...prev, [parentId]: true }));
    if (res.message) {
      // Keep the reader's place if they scrolled while moderation was running.
      if (Math.abs(window.scrollY - scrollAtSend) < 40) setSentId(res.message.id);
      mergeMessages([res.message]);
    } else {
      void reloadMsgs();
    }
    if (res.verdict?.v === 'hold') setToast('Sent for review.');
    return res;
  };

  const startEdit = (m) => {
    if (editBusy) return;
    setEditingId(m.id);
    setEditDraft(m.body);
    setEditErr('');
  };

  const saveEdit = async (m, nextText) => {
    if (editBusy) return;
    const trimmed = String(nextText ?? editDraft).trim();
    if (!trimmed || trimmed.length > MAX) { setEditErr(`Messages must be 1–${MAX} characters.`); return; }
    setEditBusy(true); setEditErr('');
    try {
      const ok = await confirm('Save edited message?', 'Update this message in the community?', 'Save');
      if (!ok) return;
      const res = await db.callFn('edit-message', { roomId: activeRoomId, messageId: m.id, text: trimmed });
      if (res?.ok === false) {
        setEditErr(BLOCK_TEXT[res.verdict?.c] || 'This edit cannot be posted.');
        return;
      }
      if (!res?.ok || typeof res.body !== 'string' || !res.edited_at) throw new Error('Could not confirm the edit was saved.');
      setEditedMap((current) => ({ ...current, [m.id]: { body: res.body, edited_at: res.edited_at } }));
      setTr((current) => {
        const next = { ...current };
        delete next[m.id];
        return next;
      });
      setEditingId(null);
      setToast('Message updated.');
    } catch (e) {
      setEditErr(e.message || 'Could not update message.');
    } finally {
      setEditBusy(false);
    }
  };

  const markHelpful = async (m) => {
    if (!marks || helpfulPending.current.has(m.id)) return;
    const previous = helpfulVotes[m.id];
    const has = previous?.marked ?? marks.some((x) => x.message_id === m.id);
    const count = previous?.count ?? (m.helpful_count || 0);
    helpfulPending.current.add(m.id);
    setHelpfulVotes((current) => ({ ...current, [m.id]: { marked: !has, count: Math.max(0, count + (has ? -1 : 1)), busy: true } }));
    try {
      if (has) await db.from(helpfulTable).delete({ eq: { message_id: m.id, user_id: profile.id } });
      else await db.from(helpfulTable).insert({ message_id: m.id, user_id: profile.id });
      // Read the authoritative row after the database trigger has counted the
      // vote. Do not depend on a Realtime event or a paginated reload winning a race.
      const [saved] = await db.from(tbl.messages).select({ eq: { id: m.id, thread_id: threadId }, limit: 1 });
      if (!saved) throw new Error('Could not confirm the saved Helpful count. Refresh and try again.');
      mergeMessages([saved]);
      await reloadMarks();
      setHelpfulVotes((current) => { const next = { ...current }; delete next[m.id]; return next; });
    } catch (error) {
      setHelpfulVotes((current) => { const next = { ...current }; if (previous) next[m.id] = previous; else delete next[m.id]; return next; });
      setToast(error.message || 'Could not update your helpful vote. Please try again.');
    } finally {
      helpfulPending.current.delete(m.id);
    }
  };
  const solve = async (m) => { try { await db.rpc('mark_solved', { msg: m.id }); setToast('Marked as the fix.'); } catch (e) { setToast(e.message); } };
  const del = async (m) => {
    if (m.author_id !== profile.id && !isAdmin) return;
    const ok = await confirm('Delete this message?', 'Remove this message permanently?', 'Delete');
    if (!ok) return;
    setDeletingIds((s) => new Set(s).add(m.id));
    await new Promise((r) => setTimeout(r, 200));
    setDeletingIds((s) => { const n = new Set(s); n.delete(m.id); return n; });
    setDeletedIds((s) => new Set(s).add(m.id));
    try {
      const removed = await db.from(getCommunityTables(activeRoomId).messages).delete({ eq: { id: m.id, thread_id: thread.id } });
      if (!removed?.some((row) => row.id === m.id)) throw new Error('The message could not be deleted. Refresh and try again.');
      // Refill the current page after deletion so the next message takes the
      // removed message's place without forcing the user back to the top.
      await reloadMsgs();
      setToast('Deleted.');
    } catch (e) {
      setDeletedIds((s) => { const n = new Set(s); n.delete(m.id); return n; });
      setToast(e.message || 'Could not delete.');
    }
  };
  const delThread = async () => {
    if (!isAdmin && !iAmOP) return;
    const ok = await confirm('Delete this chat?', 'This permanently deletes the thread and all its messages for everyone.', 'Delete');
    if (!ok) return;
    try {
      const removed = await db.from(getCommunityTables(activeRoomId).threads).delete({ eq: { id: thread.id, room_id: activeRoomId } });
      if (!removed?.some((row) => row.id === thread.id)) {
        setToast('The chat could not be deleted. Refresh and try again.');
        return;
      }
      nav(activeRoomId ? `/app/community/${activeRoomId}` : '/app/community', { replace: true });
    } catch (e) {
      setToast(e.message || 'Could not delete post.');
    }
  };
  const block = async (m) => { await db.from('blocks').insert({ blocker_id: profile.id, blocked_id: m.author_id }); setToast('Blocked. You will no longer see their messages.'); };
  const report = async (m) => {
    if (m.author_id === profile.id) return;
    try {
      await db.rpc('report_community_message', { p_room: activeRoomId, p_message: m.id });
      setToast('Message reported. RIGR will review it.');
    } catch (e) {
      setToast(e.message || 'Could not report this message.');
    }
  };
  const toggleMute = async () => {
    try {
      await db.from(tbl.threads).update({ replies_locked: !muted }, { eq: { id: thread.id } });
    } catch (e) {
      setToast(e.message || 'Could not update lock state.');
    }
  };

  const toggleTranslate = async (id, raw) => {
    const cur = tr[id];
    if (cur?.source === raw) {
      if (cur.busy) return;
      if (cur.text) {
        setTr((s) => ({ ...s, [id]: { ...cur, shown: !cur.shown } }));
        return;
      }
    }
    const isHindi = /[\u0900-\u097F]/.test(raw);
    const tl = isHindi ? 'en' : 'hi';
    const pending = { source: raw, busy: true };
    setTr((s) => ({ ...s, [id]: pending }));
    try {
      const res = await db.callFn('translate', { text: raw, targetLang: tl });
      if (typeof res?.text !== 'string' || !res.text.trim()) throw new Error('Translation unavailable');
      setTr((s) => s[id] === pending ? { ...s, [id]: { source: raw, text: res.text, shown: true } } : s);
    } catch {
      setTr((s) => s[id] === pending ? { ...s, [id]: { source: raw, busy: false } } : s);
      setToast('Could not translate right now.');
    }
  };

  const initials = (name) => String(name || 'M').replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'M';

  const renderNode = (m, depth = 0) => {
    const a = authors.byId.get(m.author_id);
    const translation = tr[m.id]?.source === m.body ? tr[m.id] : null;
    const mine = m.author_id === profile.id;
    const maskedSelf = !!a?.is_staff;
    const kids = tree.get(m.id) || [];
    const key = m.id;
    const collapsed = kids.length > 2 && !open[key];
    const shown = collapsed ? kids.slice(0, 2) : kids;
    const vote = helpfulVotes[m.id];
    const marked = vote?.marked ?? (marks || []).some((x) => x.message_id === m.id);
    const helpfulCount = vote?.count ?? (m.helpful_count || 0);
    const tagNames = (m.tagged || []).map((id) => authors.byId.get(id)?.alias).filter(Boolean);
    return (
      <Fragment key={m.id}>
      <div id={`community-message-${m.id}`} className={`tw-node ${depth > 0 ? 'tw-flat-reply' : ''} ${m.solved ? 'solved' : ''} ${deletingIds.has(m.id) ? 'tw-deleting' : ''}`}>
        <div data-notification-ref={m.id} className={`tw-row ${highlightedMessage === m.id ? 'notification-highlight' : ''}`}>
          {highlightedMessage === m.id && <span className="notification-highlight-label">New chat update</span>}
          <div className="tw-gutter">
            <VendorAuthorLink authorId={maskedSelf ? null : m.author_id} name={a?.alias || 'Member'}><span className={`tw-avatar ${a?.is_expert && !maskedSelf ? 'expert' : ''}`}>{initials(a?.alias || 'Member')}</span></VendorAuthorLink>
          </div>
          <div className="tw-content">
            <div className="tw-head">
              <VendorAuthorLink authorId={maskedSelf ? null : m.author_id} name={a?.alias || 'Member'}><b data-no-translate={a?.alias ? '' : undefined}>{a?.alias || 'Member'}</b></VendorAuthorLink>
              {a?.is_expert && !maskedSelf && <Chip kind="ok">RIGR Expert</Chip>}
              {m.solved && <Chip kind="ok">Fix</Chip>}
              <span className="muted">· {ago(m.created_at)}</span>
              {m.edited_at && <span className="muted">Edited</span>}
              {mine && m.status !== 'ok' && <span className={m.edited_at ? 'muted' : 'ticks'}>Under review</span>}
            </div>
            {tagNames.length > 0 ? <div className="tw-replying">Replying to <span>{tagNames.map((n) => `@${n}`).join(' ')}</span></div> : m.parent_id && depth === 0 && <div className="tw-replying">Reply to an earlier message</div>}
            {editingId === m.id ? (
              <EditBox
                initial={editDraft}
                busy={editBusy}
                err={editErr}
                onSave={(txt) => saveEdit(m, txt)}
                onCancel={() => { setEditingId(null); setEditErr(''); }}
              />
            ) : (
              <p id={`message-text-${m.id}`} className="tw-text" aria-live="polite" data-no-translate>
                {translation?.shown ? <span className="tw-translated-text">{translation.text}</span> : m.body}
              </p>
            )}
            <div className="tw-actions">
              <button type="button" className={`linkbtn helpful-vote ${marked ? 'on' : ''} ${vote?.busy && marked ? 'is-voting' : ''}`} disabled={(!marks && !helpfulError) || vote?.busy} onClick={() => helpfulError ? (setToast('Could not load Helpful votes. Please retry.'), reloadMarks()) : markHelpful(m)} aria-pressed={marked} aria-label={`Helpful, ${helpfulCount} votes`}>
                <svg className="helpful-vote-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" /></svg>
                <span>Helpful</span><span key={`${helpfulCount}`} className="helpful-vote-count" aria-live="polite">{helpfulCount}</span>
              </button>
              {depth < 3 && <button className="linkbtn" onClick={() => setReplyTo({ id: m.id, author_id: m.author_id, alias: a?.alias || 'Member' })}>{t('Reply')}</button>}
              <button type="button" className={`linkbtn translate-action ${translation?.shown ? 'on' : ''}`}
                disabled={translation?.busy} aria-busy={!!translation?.busy}
                aria-controls={`message-text-${m.id}`} onClick={() => toggleTranslate(m.id, m.body)}>
                {translation?.busy && <span className="pull-refresh-spinner translate-spinner" aria-hidden="true" />}
                {t(translation?.busy ? 'Translating…' : translation?.shown ? 'Show original' : 'Translate')}
              </button>
              <MoreMenu>
                {mine && <button type="button" disabled={editBusy} onClick={() => startEdit(m)}>Edit</button>}
                {!mine && <button type="button" onClick={() => report(m)}>Report</button>}
                {(mine || isAdmin) && <button type="button" className="danger" onClick={() => del(m)}>{t('Delete')}</button>}
              </MoreMenu>
            </div>
          </div>
        </div>
      </div>
      {shown.map((child) => renderNode(child, depth + 1))}
      {collapsed && <button type="button" className="linkbtn small tw-show-replies" onClick={() => setOpen((prev) => ({ ...prev, [key]: true }))}>
        {t(`Show ${kids.length - 2} more ${kids.length === 3 ? 'reply' : 'replies'}`)}
      </button>}
      </Fragment>
    );
  };
  const a0 = authors.byId.get(thread.author_id);
  const maskedRoot = !!a0?.is_staff;
  const roots = tree.get('root') || [];
  const showThreadCard = ['delhi-ncr', 'breakdown-support'].includes(activeRoomId);

  return (
    <div data-notification-ref={!notificationMessageId || notificationMessageId === threadId ? threadId : undefined} className="stack" style={{ gap: '14px', paddingBottom: '5.5rem' }}>
      {toastEl}
      {confirmEl}
      <div className="row between thread-toolbar">
        <div className="thread-heading-group">
          <BackBtn to={`/app/community/${activeRoomId}`} label="Back" />
          {activeRoomId !== 'general' && !showThreadCard && <h1 className="thread-heading-title" title={thread.title} data-no-translate>{thread.title}</h1>}
        </div>
        {refreshing && <span className={`pull-refresh-inline is-${refreshing}`} role="status" aria-label="Refreshing chat"><span className="pull-refresh-spinner" aria-hidden="true" /></span>}
        {(isAdmin || iAmOP) && (
          <div className="row" style={{ gap: '.25rem' }}>
            {isAdmin && <button type="button" className="thread-pause-btn" onClick={toggleMute}>{muted ? 'Resume' : 'Pause'}</button>}
            <button type="button" onClick={delThread} style={{ padding: '.35rem .8rem', borderRadius: 999, fontSize: 'var(--text-caption)', fontWeight: 'var(--font-bold)', background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', cursor: 'pointer' }}>{t('Delete')}</button>
          </div>
        )}
      </div>
      {channelKey && <ChannelHeading channel={channelKey} />}
      {showThreadCard && <ChannelHeading title={thread.title} message={thread.body} />}
      <div className="community-thread-author small muted">{t('Posted by')} <VendorAuthorLink authorId={maskedRoot ? null : thread.author_id}><span data-no-translate>{a0?.alias || 'Member'}</span></VendorAuthorLink></div>
      {location.state?.messageHeld && !msgs && <p className="small" role="status">Message saved for review.</p>}
      <div className="row wrap-r between" style={{ gap: '.5rem', alignItems: 'center' }}>
        <label className="row small muted" style={{ margin: 0, gap: '.35rem', fontWeight: 'var(--font-semibold)' }}>
          <span>Sort by:</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            style={{ width: 'auto', minHeight: 34, height: 34, padding: '0 .6rem', fontSize: 'var(--text-label)', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff', color: 'var(--navy)', fontWeight: 'var(--font-bold)' }}
          >
            <option value="helpful">Helpful</option>
            <option value="new">Newest</option>
          </select>
        </label>
        <input
          type="search"
          aria-label="Search comments"
          placeholder="Search comments"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ width: 'auto', flex: 1, minWidth: 140, maxWidth: 220, minHeight: 34, height: 34, padding: '0 .8rem', fontSize: 'var(--text-label)', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff' }}
        />
      </div>
      {messageError ? (
        <div className="channel-entry-status" role="status">
          <span>Couldn’t load messages.</span>
          <button type="button" className="btn small" onClick={msgs ? loadMoreMsgs : reloadMsgs}>Try again</button>
        </div>
      ) : !msgs && <div className="channel-entry-status" role="status"><Spinner /><span>Loading messages…</span></div>}
      {(roots.length > 0 || (msgs && hasMore)) && (
        <div className="tw-feed">
          {roots.map((m) => renderNode(m))}
          {hasMore && (
            <div ref={loadMoreRef} className="tw-load-more" role="status" aria-label="Loading more messages">
              {loadingMore || messagesLoading ? <><span className="pull-refresh-spinner" aria-hidden="true" /><span>Loading more messages…</span></> : (
                <button type="button" className="linkbtn" onClick={() => { setLoadingMore(true); loadMoreMsgs().finally(() => setLoadingMore(false)); }}>
                  Load more messages
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <ComposerDock>
        {muted ? (
          <div className="card small muted center" style={{ margin: 0, padding: '.75rem' }}>
            Replies are muted for this post.
          </div>
        ) : (
          <Composer authors={authors} selfId={profile.id} participantIds={participantIds} onSend={send} replyTo={replyTo} onCancel={() => setReplyTo(null)} />
        )}
      </ComposerDock>
    </div>
  );
}

function EditBox({ initial, busy, err, onSave, onCancel }) {
  const [draft, setDraft] = useState(initial);
  return (
    <div className="stack" style={{ gap: '.4rem', marginTop: '.35rem' }}>
      <textarea
        aria-label="Edit message"
        rows={2}
        maxLength={MAX}
        disabled={busy}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        autoFocus
        style={{ minHeight: 60 }}
      />
      {err && <div className="field-error small" role="alert">{err}</div>}
      <div className="row" style={{ gap: '.4rem' }}>
        <button type="button" className="btn primary small" disabled={busy} onClick={() => onSave(draft)}>{busy ? 'Checking…' : 'Save'}</button>
        <button type="button" className="btn small" disabled={busy} onClick={onCancel}>{t('Cancel')}</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ fixes library
export function Fixes() {
  useLang();
  const { rows: solved } = useRows('messages', { eq: { solved: true, status: 'ok' }, order: ['created_at', false], limit: 50 });
  const { rows: threads } = useRows('threads', { order: ['last_activity', false], limit: 50 });
  const [q, setQ] = useState('');
  const items = useMemo(() => {
    const tm = new Map((threads || []).map((x) => [x.id, x]));
    return (solved || []).map((m) => ({ m, th: tm.get(m.thread_id) })).filter((x) => x.th)
      .filter((x) => !q || `${x.th.title} ${x.th.body} ${x.m.body}`.toLowerCase().includes(q.toLowerCase()));
  }, [solved, threads, q]);
  return (
    <div className="stack" style={{ gap: '14px', paddingBottom: '5.5rem' }}>
      <div className="row" style={{ gap: '.6rem' }}><BackBtn to="/app/community" /><h1 style={{ margin: 0 }}>Fixes library</h1></div>
      <p className="small muted">Solved questions. Search before you ask.</p>
      <input type="search" aria-label="Search fixes" placeholder="Search, e.g. hydraulic, starter" value={q} onChange={(e) => setQ(e.target.value)} />
      {!solved || !threads ? <Spinner /> : items.length === 0 ? <p className="muted center">No fixes found yet.</p> : items.slice(0, 20).map(({ m, th }) => (
        <Link key={m.id} to={`/app/community/t/${th.id}`} className="card stack" style={{ color: 'inherit', textDecoration: 'none' }}>
          <strong data-no-translate>{th.title}</strong><p className="small muted" data-no-translate>{th.body}</p><p className="small"><Chip kind="ok">Fix</Chip> <span data-no-translate>{m.body}</span></p>
        </Link>
      ))}
    </div>
  );
}
