import { InitialRoutePending } from './lib/AppLoader.jsx';
import { useTopbarScroll } from './lib/useTopbarScroll.js';
import { Component, Fragment, lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, useRows } from './lib/auth.jsx';
import { db } from './lib/db.js';
import { useLang } from './lib/i18n.js';
import { Brand, DemoFlag, InstallBanner, PolicyFooter, Spinner, TabBar } from './components/ui.jsx';
import PhonePushReminder from './components/PhonePushReminder.jsx';
import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import RegistrationSubmitted from './pages/RegistrationSubmitted.jsx';
import { ForgotVendorPassword, ResetVendorPassword } from './pages/VendorPasswordRecovery.jsx';
import Status from './pages/Status.jsx';
import { communityProfileOrigin } from './components/admin/VendorAuthorLink.jsx';
import { Privacy, Terms } from './pages/Legal.jsx';

// Heavier screens load only when opened, to keep the first load small.
const EquipmentList = lazy(() => import('./pages/Equipment.jsx'));
const EquipmentForm = lazy(() => import('./pages/Equipment.jsx').then((m) => ({ default: m.EquipmentForm })));
const Community = lazy(() => import('./pages/Community.jsx'));
const Room = lazy(() => import('./pages/Community.jsx').then((m) => ({ default: m.Room })));
const ChannelEntry = lazy(() => import('./pages/Community.jsx').then((m) => ({ default: m.ChannelEntry })));
const ThreadView = lazy(() => import('./pages/Community.jsx').then((m) => ({ default: m.ThreadView })));
const Fixes = lazy(() => import('./pages/Community.jsx').then((m) => ({ default: m.Fixes })));
const Orders = lazy(() => import('./pages/Orders.jsx'));
const Parking = lazy(() => import('./pages/Parking.jsx'));
const Me = lazy(() => import('./pages/Me.jsx'));
const ChooseUsername = lazy(() => import('./pages/ChooseUsername.jsx'));
const Admin = lazy(() => import('./pages/admin/Admin.jsx'));
const VendorProfile = lazy(() => import('./pages/admin/VendorProfile.jsx'));

class PageBoundary extends Component {
  constructor(props) { super(props); this.state = { err: null, retry: 0 }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidUpdate(prev) { if (prev.resetKey !== this.props.resetKey && this.state.err) this.setState({ err: null }); }
  hardReload = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      if (navigator.serviceWorker) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((registration) => registration.unregister()));
      }
    } finally {
      const url = new URL(window.location.href);
      url.searchParams.set('__rigr_reload', String(Date.now()));
      window.location.replace(url.href);
    }
  };
  render() {
    if (!this.state.err) return <Fragment key={this.state.retry}>{this.props.children}</Fragment>;
    return (
      <div className="card stack" role="alert">
        <strong>Something went wrong on this screen.</strong>
        <p className="small muted" style={{ margin: 0 }}>{this.state.err.message || 'Unexpected error'}</p>
        <div className="row" style={{ gap: '.5rem' }}>
          <button type="button" className="btn primary small" onClick={() => this.setState((state) => ({ err: null, retry: state.retry + 1 }))}>Try again</button>
          <button type="button" className="btn small" onClick={this.hardReload}>Reload</button>
        </div>
      </div>
    );
  }
}

function NoIndex() {
  useEffect(() => {
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex, nofollow';
    document.head.appendChild(m);
    return () => m.remove();
  }, []);
  return null;
}

function Shell() {
  useLang();
  const { session, profile, loading, isAdmin, isSuperAdmin } = useAuth();
  const loc = useLocation();
  const navigate = useNavigate();
  const userId = session?.user?.id;
  const [notificationUser, setNotificationUser] = useState(null);
  useEffect(() => {
    if (loading || !userId || profile?.status !== 'approved') return;
    const timer = setTimeout(() => setNotificationUser(userId), 350);
    return () => clearTimeout(timer);
  }, [loading, userId, profile?.status]);
  useEffect(() => {
    if (loading || !userId || profile?.id !== userId || profile.status !== 'approved') return;
    const params = new URLSearchParams(loc.search);
    const id = params.get('notification');
    if (!id) return;
    let active = true;
    let busy = false;
    let retry;
    const markRead = async () => {
      if (!active || busy) return;
      busy = true;
      try {
        await db.from('notifications').update({ read: true }, { eq: { id, user_id: userId, read: false } });
        if (!active) return;
        params.delete('notification');
        navigate({ pathname: loc.pathname, search: params.toString(), hash: loc.hash }, { replace: true, state: loc.state });
      } catch {
        if (active && !retry) retry = setTimeout(markRead, 2000);
      } finally {
        busy = false;
      }
    };
    void markRead();
    window.addEventListener('online', markRead);
    return () => {
      active = false;
      clearTimeout(retry);
      window.removeEventListener('online', markRead);
    };
  }, [loading, userId, profile?.id, profile?.status, loc, navigate]);
  const { rows: unread } = useRows('notifications', { columns: 'id,kind', eq: { read: false, user_id: userId || '-' } }, [userId], !!userId && userId === notificationUser && profile?.status === 'approved');
  const inCommunityRoom = loc.pathname.startsWith('/app/community/') && loc.pathname !== '/app/community/fixes';
  const hideTabBar = inCommunityRoom || loc.pathname.startsWith('/app/equipment/') || loc.pathname === '/app/choose-username';
  if (loading) return <div className="wrap"><Spinner /></div>;
  if (!session || !profile) return <Navigate to="/login" replace state={{ from: loc.pathname, notificationReturn: new URLSearchParams(loc.search).has('notification') ? loc.pathname + loc.search + loc.hash : undefined }} />;
  if (profile.status !== 'approved') return <Navigate to="/app/status" replace />;
  if ((profile.role === 'admin' || profile.role === 'super_admin') && !profile.alias_id && loc.pathname !== '/app/choose-username') {
    return <Navigate to="/app/choose-username" replace />;
  }
  return (
    <div className={hideTabBar ? '' : 'shell'}>
      <NoIndex />
      <DemoFlag />
      <header className="topbar">
        <div className="row" style={{ gap: '.5rem', alignItems: 'center' }}>
          <Brand />
          {isAdmin && (
            <span className={isSuperAdmin ? 'chip navbar-super-admin' : 'chip'} style={isSuperAdmin ? undefined : { background: 'rgba(255,255,255,0.16)', color: '#fff', fontSize: 'var(--text-caption)', fontWeight: 'var(--font-bold)' }}>
              {isSuperAdmin ? 'Super Admin' : 'Admin'}
            </span>
          )}
        </div>
      </header>
      <main className={`wrap ${hideTabBar ? 'nobar' : ''} ${loc.pathname === '/app/community' ? 'with-community-notice' : ''}`}>
        <PhonePushReminder key={profile.id} userId={profile.id} />
        <div key={loc.pathname} className="page-flow">
          <PageBoundary resetKey={loc.pathname}>
            <Suspense fallback={<><InitialRoutePending /><Spinner /></>}><Outlet /></Suspense>
          </PageBoundary>
        </div>
      </main>
      <InstallBanner withBar={!hideTabBar} />
      {loc.pathname === '/app/community' && <div className="community-policy-dock"><PolicyFooter /></div>}
      {!hideTabBar && <TabBar unread={(unread || []).filter((n) => n.kind === 'reply').length} profileUnread={(unread || []).length} isAdmin={isAdmin} isSuperAdmin={isSuperAdmin} />}
    </div>
  );
}

function useLiquidScroll(key) {
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('in-view');
            io.unobserve(e.target);
          }
        }
      },
      { threshold: 0.06, rootMargin: '0px 0px -24px 0px' },
    );
    const scan = () => {
      document.querySelectorAll('.card, .eq-card, .thread, .room, .lp-card, .lp-feature-card, .lp-steps-card, .lp-section-head, .mp-section, .mp-yard-card, .mp-req-card, .adm-mc-card').forEach((el) => {
        if (!el.classList.contains('in-view')) {
          el.classList.add('liquid-reveal');
          io.observe(el);
        }
      });
    };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); };
  }, [key]);
}

function usePullToRefresh(routeKey) {
  const [refreshPhase, setRefreshPhase] = useState('');

  useEffect(() => {
    let start = null;
    let enterTimer = null;
    let reloadTimer = null;
    const atTop = (element) => {
      for (let node = element; node; node = node.parentElement) {
        if (node.scrollTop > 0) return false;
      }
      return (document.scrollingElement?.scrollTop || 0) <= 0;
    };
    const begin = (event) => {
      start = null;
      const target = event.target;
      if (reloadTimer !== null || event.touches.length !== 1 || !(target instanceof Element) || !atTop(target)) return;
      if (target.closest('button, a, input, select, textarea, [contenteditable], [role="dialog"], .tw-menu')) return;
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY, target };
    };
    const cancel = () => { start = null; };
    const finish = (event) => {
      if (!start) return;
      const { x, y, target } = start;
      cancel();
      const touch = event.changedTouches[0];
      if (!touch || event.touches.length || !atTop(target)) return;
      const down = touch.clientY - y;
      if (down < 70 || down <= Math.abs(touch.clientX - x) * 1.5) return;
      // A mounted page can refresh its data in place by handling this event.
      if (!window.dispatchEvent(new Event('rigr:pull-refresh', { cancelable: true }))) return;
      setRefreshPhase('enter');
      enterTimer = setTimeout(() => setRefreshPhase('exit'), 520);
      reloadTimer = setTimeout(() => window.location.reload(), 700);
    };

    setRefreshPhase('');
    window.addEventListener('touchstart', begin, { passive: true });
    window.addEventListener('touchend', finish, { passive: true });
    window.addEventListener('touchcancel', cancel);
    return () => {
      clearTimeout(enterTimer);
      clearTimeout(reloadTimer);
      window.removeEventListener('touchstart', begin);
      window.removeEventListener('touchend', finish);
      window.removeEventListener('touchcancel', cancel);
    };
  }, [routeKey]);

  return refreshPhase;
}

export default function App() {
  const loc = useLocation();
  const reloading = usePullToRefresh(loc.key);
  useLiquidScroll(loc.pathname);
  useTopbarScroll(loc.pathname);
  return (
    <div key={loc.pathname.startsWith('/app') || loc.pathname.startsWith('/admin') ? 'app' : loc.pathname} className="page-slide">
      {reloading && <div className={`pull-refresh-status is-${reloading}`} role="status" aria-label="Refreshing"><span className="pull-refresh-spinner" aria-hidden="true" /></div>}
      <Routes location={loc.state?.vendorProfileBackground && communityProfileOrigin(loc.state.vendorProfileBackground) ? loc.state.vendorProfileBackground : loc}>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/forgot-password" element={<ForgotVendorPassword />} />
      <Route path="/reset-password" element={<ResetVendorPassword />} />
      <Route path="/register" element={<><NoIndex /><Register /></>} />
      <Route path="/registration-submitted" element={<><NoIndex /><RegistrationSubmitted /></>} />
      <Route path="/app/status" element={<><NoIndex /><Status /></>} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/app" element={<Shell />}>
        <Route index element={<Navigate to="equipment" replace />} />
        <Route path="equipment" element={<EquipmentList />} />
        <Route path="equipment/:id" element={<EquipmentForm />} />
        <Route path="community" element={<Community />} />
        <Route path="community/fixes" element={<Fixes />} />
        <Route path="community/t/:threadId" element={<ThreadView />} />
        <Route path="community/:roomId/t/:threadId" element={<ThreadView />} />
        <Route path="community/:roomId/channel/:channelTitle" element={<ChannelEntry />} />
        <Route path="community/:roomId" element={<Room />} />
        <Route path="orders" element={<Orders />} />
        <Route path="parking" element={<Parking />} />
        <Route path="parking/requests" element={<Parking requestsOnly />} />
        <Route path="me" element={<Me />} />
        <Route path="me/terms" element={<Terms backTo="/app/me" />} />
        <Route path="choose-username" element={<ChooseUsername />} />
      </Route>
      <Route path="/admin/vendors/:vendorId" element={<><NoIndex /><Suspense fallback={<Spinner />}><VendorProfile /></Suspense></>} />
      <Route path="/admin/*" element={<><NoIndex /><Suspense fallback={<div className="wrap"><InitialRoutePending /><Spinner /></div>}><Admin /></Suspense></>} />
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {loc.state?.vendorProfileBackground && communityProfileOrigin(loc.state.vendorProfileBackground) && <Routes location={loc}>
        <Route path="/admin/vendors/:vendorId" element={<><NoIndex /><Suspense fallback={<Spinner />}><VendorProfile modal /></Suspense></>} />
      </Routes>}
    </div>
  );
}
