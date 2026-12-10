import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { db } from '../lib/db.js';
import { EQUIPMENT_TYPES, RIGR_WHATSAPP } from '../lib/config.js';
import { useAuth, usePagedRows, useRows } from '../lib/auth.jsx';
import { startVoice, voiceSupported } from '../lib/voice.js';
import { getLang, t, useLang } from '../lib/i18n.js';
import { getCommunityTables, MACHINE_CHANNELS } from '../../shared/communityTables.js';
import { buildReplyTree, loadReplyParents } from '../../shared/communityReplies.js';
import { hasPersonalInfo } from '../../shared/normalize.js';
import { BackBtn, Chip, PolicyFooter, Sheet, Spinner, fmtDate, useConfirm, useToast } from '../components/ui.jsx';
import { sendMobileNotification } from '../lib/push.js';

const MAX = 500;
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

function ChannelHeading({ channel }) {
  const label = channelLabels[channel] || channel;
  const description = channelPhotos[channel]?.description || 'Machine discussion';
  return (
    <section className="community-thread-channel-simple" data-channel={channel} aria-label={`${label} chat`}>
      <div><strong>{label}</strong><span>{description}</span></div>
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

function RoomIcon({ roomId }) {
  if (roomId === 'delhi-ncr') {
    return <img className="room-icon-image" src="/images/community/delhi-ncr-icon.png" alt="" aria-hidden="true" />;
  }
  if (roomId === 'breakdown-support') {
    return <img className="room-icon-image" src="/images/community/gyan-center-icon.png" alt="" aria-hidden="true" />;
  }
  return <img className="room-icon-image" src="/images/community/technical-icon.png" alt="" aria-hidden="true" />;
}
const BLOCK_TEXT = {
  abuse: 'Abusive language is not allowed here.', sexual: 'Sexual content is not allowed here.',
  contact: 'Contact details cannot be shared here. Please ask RIGR to connect you.',
  location: 'Exact or personal location details cannot be shared here. Please ask RIGR to connect you.',
  link: 'Links to outside websites are not allowed. Only rigr.in links can be shared.',
  rates: "Rates can't be discussed here. Please ask RIGR.", business: 'Please do not name your own business here.', spam: 'This looks like spam.',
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
// Checks the draft while typing so the verdict is ready when Send is pressed. The server checks again every time.
function Composer({ onSend, withTitle = false, replyTo = null, onCancel, authors, selfId, participantIds = null }) {
  useLang();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [check, setCheck] = useState(null);       // {text, v, c}
  const [listening, setListening] = useState(false);
  const [cool, setCool] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fbMsg, setFbMsg] = useState('');
  const [fbLeaving, setFbLeaving] = useState(false);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const stop = useRef(null);
  const taRef = useRef(null);
  const seq = useRef(0);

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
    setFeedbackError('');
    setErr('');
    setText(e.target.value);
  };

  const personalInfo = useMemo(() => hasPersonalInfo(full), [full]);
  const hasBadWord = useMemo(() => /\b(fuck|shit|bitch|asshole|bastard|dick|cock|pussy|cunt|whore|slut|madarchod|behenchod|bhosdike|chutiya|gaandu|harami|kamina|randi|lund|chut|nude|nudity|porn|sex|xxx|boobs|naked|price|rate|cost|rupees|rs\.?|quote|amount|payment|budget)\b|₹|https?:\/\/|www\./i.test(full), [full]);
  const blocked = !!text.trim() && (personalInfo || hasBadWord || (check && check.text === full && check.v === 'block') || /not allowed|abusive|blocked/i.test(err));
  const canSend = !!text.trim() && (!withTitle || !!title.trim()) && text.length <= MAX && !blocked && !personalInfo && !tooManyTags && !cool;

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
    if (!canSend) return;
    setErr(''); setCool(true); setTimeout(() => setCool(false), 3000); // about one message per 3 seconds
    const payload = { title: title.trim().slice(0, 25), text: text.trim(), tagged: manualTags.slice(0, 3).map((a) => a.id) };
    setTitle(''); setText(''); setCheck(null);
    setSendBusy(true);
    try {
      const res = await onSend(payload);
      if (res && res.ok === false) { setText((draft) => draft || payload.text); setTitle(payload.title); setErr(BLOCK_TEXT[res.verdict?.c] || res.error || 'This message cannot be posted.'); }
    } finally { setSendBusy(false); }
  };

  return (
    <form className="composer stack" onSubmit={send} noValidate style={{ borderRadius: 20, padding: '.5rem .6rem' }}>
      {replyTo && <div className="row between small" style={{ padding: '0 .35rem' }}><span>Replying to <b>@{replyTo.alias}</b></span><button type="button" className="linkbtn" onClick={onCancel} aria-label="Cancel reply" title="Cancel reply" style={{ fontSize: '1.35rem', lineHeight: 1, padding: '.1rem .35rem', textDecoration: 'none' }}>×</button></div>}
      {withTitle && <input aria-label="Title" placeholder="Title (max 25 characters)" maxLength={25} value={title} onChange={(e) => setTitle(e.target.value)} />}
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
            disabled={feedbackBusy}
            aria-busy={feedbackBusy}
            onClick={async () => {
              if (feedbackBusy) return;
              setFeedbackBusy(true);
              setFeedbackError('');
              try {
                await db.rpc('submit_blocked_message_feedback', { p_text: full });
                setText((draft) => draft === text ? '' : draft);
                setErr('');
                setFbLeaving(false);
                setFbMsg('Sent to RIGR for review.');
                setTimeout(() => setFbLeaving(true), 2700);
                setTimeout(() => { setFbMsg(''); setFbLeaving(false); }, 3000);
              } catch (e) {
                setFeedbackError('Could not send feedback. Your draft is still here. Try again.');
              } finally {
                setFeedbackBusy(false);
              }
            }}
            aria-label="Report blocked message"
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
            disabled={!canSend || sendBusy}
            aria-busy={sendBusy}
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
      {sendBusy && <span className="composer-sending" role="status"><span className="pull-refresh-spinner" aria-hidden="true" /> Sending…</span>}
      {suggestions.length > 0 && <div className="suggest" role="listbox">{suggestions.map((a) => <button type="button" key={a.id} role="option" onClick={() => pick(a)}>@{a.alias}</button>)}</div>}
      {(text.length > 800 || tooManyTags) && (
        <div className="row between small muted" style={{ padding: '0 .35rem' }}>
          <span>{text.length > 800 ? `${text.length}/${MAX}` : ''}</span>
          <span>{tooManyTags ? 'You can tag up to 3 people.' : ''}</span>
        </div>
      )}
      {personalInfo && !blocked && <div className="field-error" role="alert">Personal details (phone numbers or emails) cannot be shared.</div>}
      {feedbackError && <div className="field-error" role="alert">{feedbackError}</div>}
      {fbMsg && createPortal(
        <>
          <style>{'@keyframes rigrToastIn{from{opacity:0;transform:translate(-50%,10px) scale(.95)}to{opacity:1;transform:translate(-50%,0) scale(1)}}@keyframes rigrToastOut{from{opacity:1;transform:translate(-50%,0) scale(1)}to{opacity:0;transform:translate(-50%,10px) scale(.95)}}'}</style>
          <div role="status" style={{ position: 'fixed', bottom: '5.75rem', left: '50%', transform: 'translateX(-50%)', zIndex: 1000, padding: '.5rem 1.05rem', borderRadius: 999, background: '#16a34a', color: '#fff', fontSize: '.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '.4rem', boxShadow: '0 8px 24px rgba(22, 163, 74, 0.35)', whiteSpace: 'nowrap', animation: `${fbLeaving ? 'rigrToastOut 0.3s' : 'rigrToastIn 0.25s'} cubic-bezier(0.22, 1, 0.36, 1) forwards` }}>
            <span aria-hidden="true">✓</span> {fbMsg}
          </div>
        </>,
        document.body
      )}
      {err && !blocked && <div className="field-error" role="alert">{err}</div>}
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
            <span className="room-icon"><RoomIcon roomId={r.id} /></span>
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
  const { rows: threads, loadMore: loadMoreThreads, hasMore: hasMoreThreads, loading: threadsLoading } = usePagedRows(tbl.threads, { eq: { room_id: roomId, status: 'ok' }, order: [sortBy, false] }, 25, [roomId, sortBy], !isGeneral);
  const { rows: blocks } = useRows('blocks', { eq: { blocker_id: profile.id } });
  const [composing, setComposing] = useState(false);
  const [pendingPost, setPendingPost] = useState(null);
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
    const optimistic = { key: `pending-${Date.now()}`, title: String(title || '').trim().slice(0, 25), text };
    setPendingPost(optimistic);
    try {
      const res = await db.callFn('post', { roomId, title: optimistic.title, text, tagged });
      if (res.ok) {
        setPendingPost(null);
        setComposing(false);
        setToast(res.verdict?.v === 'hold' ? 'Sent for review.' : 'Posted.');
        if (res.id && res.verdict?.v !== 'hold') nav(`/app/community/${roomId}/t/${res.id}`);
      } else setPendingPost(null);
      return res;
    } catch (error) {
      setPendingPost(null);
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
          <h1 style={{ margin: 0, fontSize: '1.3rem', lineHeight: 1.2 }}>{roomDisplayName(room)}</h1>
        </div>
        {!isGeneral && (
          <select
            aria-label="Sort posts"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            style={{ width: 'auto', minHeight: 34, height: 34, padding: '0 .6rem', fontSize: '.82rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: 'var(--navy)', fontWeight: 700 }}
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
              <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--navy)' }}>General Chat</div>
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
                      <span className="machine-channel-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H8l-4 3v-6a7.5 7.5 0 1 1 16-4.5Z" /><path d="M8 10h8M8 14h5" /></svg></span>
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
            : <Composer withTitle authors={authors} selfId={profile.id} onSend={post} onCancel={() => { setComposing(false); setPendingPost(null); }} />}
          {pendingPost && <div className="card thread optimistic-post" role="status"><strong>{pendingPost.title}</strong><span className="small muted">You · Sending…</span><span>{pendingPost.text}</span><span className="composer-sending"><span className="pull-refresh-spinner" aria-hidden="true" /> Saving post…</span></div>}
          {!threads ? <Spinner /> : sorted.length === 0 ? <p className="muted center">No posts yet. Start the conversation.</p> : sorted.map((th) => {
            const a = authors.byId.get(th.author_id);
            return (
              <Link key={th.id} to={`/app/community/${roomId}/t/${th.id}`} className="card thread">
                <div className="row wrap-r">{th.pinned && <Chip kind="orange">Pinned</Chip>}{th.kind === 'expert' && <Chip kind="ok">Ask an expert</Chip>}</div>
                <strong>{th.title} {newThreadIds.has(th.id) && <span className="community-new-badge">New</span>}</strong>
                <span className="small muted">{a?.alias || 'RIGR'} · {ago(th.created_at)} · {th.reply_count || 0} {th.reply_count === 1 ? 'reply' : 'replies'}</span>
              </Link>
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
    } catch {
      return { ok: false };
    } finally {
      sending.current = false;
    }
  };

  return (
    <div className="stack channel-entry">
      <div className="thread-toolbar"><BackBtn to={`/app/community/${roomId}`} label="Back" /></div>
      <ChannelHeading channel={title} />
      {!empty && <div className="channel-entry-status" role="status">
        {error ? <><span>{error}</span><button type="button" className="btn small" onClick={() => setAttempt((n) => n + 1)}>Try again</button></> : <><Spinner /><span>Opening chat…</span></>}
      </div>}
      {empty && roomId === 'general' && MACHINE_CHANNELS.includes(title) && (
        <div className="tw-composer-dock">
          <Composer authors={authors} selfId={profile.id} onSend={send} />
        </div>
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
  useLang();
  const location = useLocation();
  const { roomId, threadId } = useParams();
  const tbl = getCommunityTables(roomId);
  const nav = useNavigate();
  const { profile, isAdmin } = useAuth();
  const authors = useAuthors();
  const [sort, setSort] = useState('helpful');
  const [q, setQ] = useState('');
  const threadFilter = roomId ? { id: threadId, room_id: roomId } : { id: threadId };
  const { rows: ths, error: threadError, reload: reloadThread } = useRows(tbl.threads, { eq: threadFilter }, [roomId, threadId]);
  const { rows: msgs, reload: reloadMsgs, loadMore: loadMoreMsgs, hasMore: hasMoreMsgs, error: messageError, loading: messagesLoading } = usePagedRows(
    tbl.messages,
    { eq: { thread_id: threadId }, order: sort === 'helpful' ? ['helpful_count', false] : ['created_at', false] },
    25,
    [roomId, threadId, sort],
  );
  const [parentPage, setParentPage] = useState(null);
  useEffect(() => {
    if (!msgs) return undefined;
    let active = true;
    loadReplyParents(msgs, (ids) => db.from(tbl.messages).select({ eq: { thread_id: threadId, id: ids } }))
      .then((parents) => { if (active) setParentPage({ threadId, parents }); })
      .catch(() => {});
    return () => { active = false; };
  }, [msgs, tbl.messages, threadId]);
  const threadMessages = useMemo(() => {
    const rows = new Map();
    if (parentPage?.threadId === threadId) parentPage.parents.forEach((parent) => rows.set(parent.id, parent));
    (msgs || []).forEach((message) => rows.set(message.id, message));
    return [...rows.values()];
  }, [msgs, parentPage, threadId]);
  const refreshing = useThreadPullToRefresh(reloadThread, reloadMsgs, messagesLoading);
  const { rows: marks, reload: reloadMarks } = useRows('helpful_marks', { eq: { user_id: profile.id } });
  const { rows: blocks } = useRows('blocks', { eq: { blocker_id: profile.id } });
  const { rows: mutes, reload: reloadMutes } = useRows('thread_mutes', { eq: { thread_id: threadId } }, [threadId]);
  const [replyTo, setReplyTo] = useState(null); // message
  const [pending, setPending] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [editErr, setEditErr] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editedMap, setEditedMap] = useState({});
  const [deletedIds, setDeletedIds] = useState(() => new Set());
  const [deletingIds, setDeletingIds] = useState(() => new Set());
  const [visibleCount, setVisibleCount] = useState(5);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMoreRef = useRef(null);
  const [open, setOpen] = useState({});
  const [tr, setTr] = useState({}); // { [id]: { text, shown, busy } }
  const [toast, setToast, toastEl] = useToast();
  const [confirm, confirmEl] = useConfirm();
  const thread = ths?.[0];
  const blocked = useMemo(() => new Set((blocks || []).map((b) => b.blocked_id)), [blocks]);

  useEffect(() => { // mark this thread's notifications read
    db.from('notifications').update({ read: true }, { eq: { user_id: profile.id, ref_id: threadId, read: false } }).catch(() => {});
  }, [threadId, profile.id]);

  const visible = useMemo(() => threadMessages
    .filter((m) => !deletedIds.has(m.id) && !blocked.has(m.author_id) && (m.status === 'ok' || m.author_id === profile.id))
    .filter((m) => !q.trim() || String(m.body || '').toLowerCase().includes(q.trim().toLowerCase()))
    .map((m) => (editedMap[m.id] ? { ...m, ...editedMap[m.id] } : m)),
  [threadMessages, deletedIds, blocked, profile.id, editedMap, q]);
  const tree = useMemo(() => buildReplyTree(visible, sort), [visible, sort]);
  const participantIds = useMemo(() => {
    const ids = new Set();
    if (thread?.author_id) ids.add(thread.author_id);
    threadMessages.forEach((m) => { if (m?.author_id) ids.add(m.author_id); });
    return ids;
  }, [thread, threadMessages]);
  useEffect(() => { setVisibleCount(5); }, [threadId, sort, q]);

  const isPaginated = visible.length > 100;
  const hasClientMore = isPaginated && visibleCount < (tree.get('root')?.length || 0);
  const hasMore = !!msgs && !messageError && (hasMoreMsgs || hasClientMore);

  useEffect(() => {
    if (!hasMore || loadingMore || !loadMoreRef.current) return undefined;
    const el = loadMoreRef.current;
    const obs = new IntersectionObserver((entries) => {
      if (!entries[0]?.isIntersecting) return;
      setLoadingMore(true);
      if (hasMoreMsgs) {
        loadMoreMsgs().finally(() => setLoadingMore(false));
      } else {
        setVisibleCount((c) => c + 5);
        setLoadingMore(false);
      }
    }, { rootMargin: '120px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, hasMoreMsgs, loadMoreMsgs, loadingMore, visibleCount]);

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
    const key = `p${Date.now()}`;
    setPending((p) => [...p, { key, text, parentId, state: 'sent' }]); // single tick: instantly visible to the sender
    let res;
    try {
      res = await db.callFn('post', { roomId: activeRoomId, threadId, parentId, text, tagged, autoTag: target?.author_id });
    } catch (e) {
      setPending((p) => p.filter((x) => x.key !== key));
      return { ok: false, error: e.message };
    }
    if (res.ok === false) {
      setPending((p) => p.filter((x) => x.key !== key));
      return res;
    }
    setReplyTo((selected) => selected === target ? null : selected);
    // Keep the optimistic message visible until the persisted Supabase row reloads.
    // This avoids a blank gap between the sending indicator and the real message.
    await reloadMsgs();
    setPending((p) => p.filter((x) => x.key !== key));
    if (res.verdict?.v === 'hold') setToast('Sent for review.');
    else {
      if (tagged?.length > 0) {
        sendMobileNotification('RIGR Community', `${profile.alias || 'Someone'} mentioned you in a chat`, { url: `/app/community/t/${threadId}` });
      }
    }
    return res;
  };

  const startEdit = (m) => {
    setEditingId(m.id);
    setEditDraft(m.body);
    setEditErr('');
  };

  const saveEdit = async (m, nextText) => {
    const trimmed = String(nextText ?? editDraft).trim();
    if (!trimmed || trimmed.length > MAX) { setEditErr(`Messages must be 1–${MAX} characters.`); return; }
    const ok = await confirm('Save edited message?', 'Update this message in the community?', 'Save');
    if (!ok) return;
    setEditBusy(true); setEditErr('');
    const prev = editedMap[m.id];
    const stamp = new Date().toISOString();
    // Show edited text immediately on the community message, then persist to database
    setEditedMap((s) => ({ ...s, [m.id]: { body: trimmed, edited_at: stamp } }));
    setEditingId(null);
    try {
      const res = await db.callFn('edit-message', { roomId: activeRoomId, messageId: m.id, text: trimmed });
      if (res && res.ok === false) {
        setEditedMap((s) => { const n = { ...s }; if (prev) n[m.id] = prev; else delete n[m.id]; return n; });
        setEditingId(m.id);
        setEditDraft(trimmed);
        setEditErr(BLOCK_TEXT[res.verdict?.c] || 'This edit cannot be posted.');
      } else {
        setToast('Message updated.');
        reloadMsgs();
      }
    } catch (e) {
      setEditedMap((s) => { const n = { ...s }; if (prev) n[m.id] = prev; else delete n[m.id]; return n; });
      setToast(e.message || 'Could not update message.');
    }
    setEditBusy(false);
  };

  const markHelpful = async (m) => {
    const has = (marks || []).some((x) => x.message_id === m.id);
    if (has) await db.from('helpful_marks').delete({ eq: { message_id: m.id, user_id: profile.id } });
    else await db.from('helpful_marks').insert({ message_id: m.id, user_id: profile.id });
    reloadMarks();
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
      await db.from(tbl.messages).delete({ eq: { id: m.id } });
      setToast('Deleted.');
      reloadMsgs();
    } catch (e) {
      setDeletedIds((s) => { const n = new Set(s); n.delete(m.id); return n; });
      setToast(e.message || 'Could not delete.');
    }
  };
  const delThread = async () => {
    const ok = await confirm('Delete this post?', 'Remove this post and all its replies?', 'Delete');
    if (!ok) return;
    try {
      await db.from(tbl.threads).delete({ eq: { id: thread.id } });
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
    if (cur?.text) { setTr((s) => ({ ...s, [id]: { ...cur, shown: !cur.shown } })); return; }
    const isHindi = /[\u0900-\u097F]/.test(raw);
    const tl = isHindi ? 'en' : 'hi';
    const cacheKey = `${tl}:${raw}`;
    try {
      const saved = JSON.parse(localStorage.getItem('rigr_tr_cache') || '{}');
      if (saved[cacheKey]) {
        setTr((s) => ({ ...s, [id]: { text: saved[cacheKey], shown: true, busy: false } }));
        return;
      }
    } catch { /* ignore */ }
    setTr((s) => ({ ...s, [id]: { busy: true } }));
    try {
      const res = await db.callFn('translate', { text: raw, targetLang: tl });
      const out = res?.text || raw;
      try {
        const saved = JSON.parse(localStorage.getItem('rigr_tr_cache') || '{}');
        saved[cacheKey] = out;
        localStorage.setItem('rigr_tr_cache', JSON.stringify(saved));
      } catch { /* ignore */ }
      setTr((s) => ({ ...s, [id]: { text: out, shown: true, busy: false } }));
    } catch {
      setTr((s) => ({ ...s, [id]: { busy: false } }));
      setToast('Could not translate right now.');
    }
  };

  const initials = (name) => String(name || 'M').replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'M';

  const renderNode = (m, depth = 0) => {
    const a = authors.byId.get(m.author_id);
    const mine = m.author_id === profile.id;
    const maskedSelf = !!a?.is_staff;
    const kids = tree.get(m.id) || [];
    const key = m.id;
    const collapsed = kids.length > 2 && !open[key];
    const shown = collapsed ? kids.slice(0, 2) : kids;
    const marked = (marks || []).some((x) => x.message_id === m.id);
    const tagNames = (m.tagged || []).map((id) => authors.byId.get(id)?.alias).filter(Boolean);
    const pend = pending.filter((p) => p.parentId === m.id);
    const hasChildren = shown.length > 0 || pend.length > 0;
    return (
      <div key={m.id} className={`tw-node ${m.solved ? 'solved' : ''} ${deletingIds.has(m.id) ? 'tw-deleting' : ''}`}>
        <div className="tw-row">
          <div className="tw-gutter">
            <div className={`tw-avatar ${a?.is_expert && !maskedSelf ? 'expert' : ''}`}>{initials(a?.alias || 'Member')}</div>
            {hasChildren && <div className="tw-line" aria-hidden="true" />}
          </div>
          <div className="tw-content">
            <div className="tw-head">
              <b>{a?.alias || 'Member'}</b>
              {a?.is_expert && !maskedSelf && <Chip kind="ok">RIGR Expert</Chip>}
              {m.solved && <Chip kind="ok">Fix</Chip>}
              <span className="muted">· {ago(m.created_at)}{m.edited_at ? ' (edited)' : ''}</span>
              {mine && m.status !== 'ok' && <span className="ticks">Under review</span>}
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
              <p className="tw-text">{tr[m.id]?.shown ? tr[m.id].text : m.body}</p>
            )}
            <div className="tw-actions">
              <button className={`linkbtn ${marked ? 'on' : ''}`} onClick={() => markHelpful(m)} aria-pressed={marked}>This fixed it{m.helpful_count ? ` (${m.helpful_count})` : ''}</button>
              {depth < 3 && <button className="linkbtn" onClick={() => setReplyTo({ id: m.id, author_id: m.author_id, alias: a?.alias || 'Member' })}>{t('Reply')}</button>}
              <button className={`linkbtn ${tr[m.id]?.shown ? 'on' : ''}`} disabled={tr[m.id]?.busy} onClick={() => toggleTranslate(m.id, m.body)}>
                {tr[m.id]?.busy ? '...' : tr[m.id]?.shown ? 'Show original' : 'Translate'}
              </button>
              <MoreMenu>
                {mine && <button type="button" onClick={() => startEdit(m)}>Edit</button>}
                {!mine && <button type="button" onClick={() => report(m)}>Report</button>}
                {(mine || isAdmin) && <button type="button" className="danger" onClick={() => del(m)}>{t('Delete')}</button>}
              </MoreMenu>
            </div>
            {hasChildren && (
              <div className="tw-children" style={depth >= 1 ? { paddingLeft: 0, marginLeft: 0, borderLeft: 'none' } : undefined}>
                {shown.map((k) => renderNode(k, depth + 1))}
                {pend.map((p) => <PendingMsg key={p.key} p={p} />)}
                {collapsed && <button className="linkbtn small" onClick={() => setOpen({ ...open, [key]: true })}>Show {kids.length - 2} more {kids.length - 2 === 1 ? 'reply' : 'replies'}</button>}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };
  const rootPending = pending.filter((p) => !p.parentId);
  const a0 = authors.byId.get(thread.author_id);
  const maskedRoot = !!a0?.is_staff;
  const roots = tree.get('root') || [];

  return (
    <div className="stack" style={{ gap: '14px', paddingBottom: '5.5rem' }}>
      {toastEl}
      {confirmEl}
      <div className="row between thread-toolbar">
        <div className="thread-heading-group">
          <BackBtn to={`/app/community/${activeRoomId}`} label="Back" />
          {activeRoomId !== 'general' && <h1 className="thread-heading-title" title={thread.title}>{thread.title}</h1>}
        </div>
        {refreshing && <span className={`pull-refresh-inline is-${refreshing}`} role="status" aria-label="Refreshing chat"><span className="pull-refresh-spinner" aria-hidden="true" /></span>}
        {isAdmin && (
          <div className="row" style={{ gap: '.25rem' }}>
            <button type="button" className="thread-pause-btn" onClick={toggleMute}>{muted ? 'Resume' : 'Pause'}</button>
            <button type="button" onClick={delThread} style={{ padding: '.35rem .8rem', borderRadius: 999, fontSize: '.8rem', fontWeight: 700, background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', cursor: 'pointer' }}>{t('Delete')}</button>
          </div>
        )}
      </div>
      {channelKey && <ChannelHeading channel={channelKey} />}
      {location.state?.messageHeld && !msgs && <p className="small" role="status">Message saved for review.</p>}
      <div className="row wrap-r between" style={{ gap: '.5rem', alignItems: 'center' }}>
        <label className="row small muted" style={{ margin: 0, gap: '.35rem', fontWeight: 600 }}>
          <span>Sort by:</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            style={{ width: 'auto', minHeight: 34, height: 34, padding: '0 .6rem', fontSize: '.82rem', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff', color: 'var(--navy)', fontWeight: 700 }}
          >
            <option value="helpful">This fixed it</option>
            <option value="new">Newest</option>
          </select>
        </label>
        <input
          type="search"
          aria-label="Search comments"
          placeholder="Search comments"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ width: 'auto', flex: 1, minWidth: 140, maxWidth: 220, minHeight: 34, height: 34, padding: '0 .8rem', fontSize: '.82rem', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff' }}
        />
      </div>
      {messageError ? (
        <div className="channel-entry-status" role="status">
          <span>Couldn’t load messages.</span>
          <button type="button" className="btn small" onClick={msgs ? loadMoreMsgs : reloadMsgs}>Try again</button>
        </div>
      ) : !msgs && <div className="channel-entry-status" role="status"><Spinner /><span>Loading messages…</span></div>}
      {(roots.length > 0 || rootPending.length > 0 || (msgs && hasMore)) && (
        <div className="tw-feed">
          {(isPaginated ? roots.slice(0, visibleCount) : roots).map((m) => renderNode(m, 0))}
          {rootPending.map((p) => <PendingMsg key={p.key} p={p} />)}
          {hasMore && (
            <div ref={loadMoreRef} style={{ padding: '.75rem 0', display: 'flex', justifyContent: 'center' }}>
              <Spinner />
            </div>
          )}
        </div>
      )}
      <div className="tw-composer-dock">
        {muted ? (
          <div className="card small muted center" style={{ margin: 0, padding: '.75rem' }}>
            Replies are muted for this post.
          </div>
        ) : (
          <Composer authors={authors} selfId={profile.id} participantIds={participantIds} onSend={send} replyTo={replyTo} onCancel={() => setReplyTo(null)} />
        )}
      </div>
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
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        autoFocus
        style={{ minHeight: 60 }}
      />
      {err && <div className="field-error small" role="alert">{err}</div>}
      <div className="row" style={{ gap: '.4rem' }}>
        <button type="button" className="btn primary small" disabled={busy} onClick={() => onSave(draft)}>{busy ? '...' : 'Save'}</button>
        <button type="button" className="btn small" disabled={busy} onClick={onCancel}>{t('Cancel')}</button>
      </div>
    </div>
  );
}

function PendingMsg({ p }) {
  return (
    <div className="tw-node pending">
      <div className="tw-row">
        <div className="tw-gutter"><div className="tw-avatar">YO</div></div>
        <div className="tw-content">
          <div className="tw-head"><b>You</b><span className="pending-send-state" role="status"><span className="pull-refresh-spinner" aria-hidden="true" /> Sending</span></div>
          <p className="tw-text">{p.text}</p>
        </div>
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
          <strong>{th.title}</strong><p className="small muted">{th.body}</p><p className="small"><Chip kind="ok">Fix</Chip> {m.body}</p>
        </Link>
      ))}
    </div>
  );
}
