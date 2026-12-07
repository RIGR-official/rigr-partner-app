import { Component, lazy, Suspense, useEffect } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, useRows } from './lib/auth.jsx';
import { useLang } from './lib/i18n.js';
import { Brand, DemoFlag, InstallBanner, LangSwitch, PolicyFooter, Spinner, TabBar } from './components/ui.jsx';
import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Status from './pages/Status.jsx';
import { Privacy, Terms } from './pages/Legal.jsx';

// Heavier screens load only when opened, to keep the first load small.
const EquipmentList = lazy(() => import('./pages/Equipment.jsx'));
const EquipmentForm = lazy(() => import('./pages/Equipment.jsx').then((m) => ({ default: m.EquipmentForm })));
const Community = lazy(() => import('./pages/Community.jsx'));
const Room = lazy(() => import('./pages/Community.jsx').then((m) => ({ default: m.Room })));
const ThreadView = lazy(() => import('./pages/Community.jsx').then((m) => ({ default: m.ThreadView })));
const Fixes = lazy(() => import('./pages/Community.jsx').then((m) => ({ default: m.Fixes })));
const Orders = lazy(() => import('./pages/Orders.jsx'));
const Parking = lazy(() => import('./pages/Parking.jsx'));
const Me = lazy(() => import('./pages/Me.jsx'));
const ChooseUsername = lazy(() => import('./pages/ChooseUsername.jsx'));
const Admin = lazy(() => import('./pages/admin/Admin.jsx'));

class PageBoundary extends Component {
  constructor(props) { super(props); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidUpdate(prev) { if (prev.resetKey !== this.props.resetKey && this.state.err) this.setState({ err: null }); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="card stack" role="alert">
        <strong>Something went wrong on this screen.</strong>
        <p className="small muted" style={{ margin: 0 }}>{this.state.err.message || 'Unexpected error'}</p>
        <div className="row" style={{ gap: '.5rem' }}>
          <button type="button" className="btn primary small" onClick={() => this.setState({ err: null })}>Try again</button>
          <button type="button" className="btn small" onClick={() => window.location.reload()}>Reload</button>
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
  const { rows: unread } = useRows('notifications', { eq: { read: false, user_id: profile?.id || '-' } }, [profile?.id]);
  const inCommunityRoom = loc.pathname.startsWith('/app/community/') && loc.pathname !== '/app/community/fixes';
  const hideTabBar = inCommunityRoom || loc.pathname.startsWith('/app/equipment/') || loc.pathname === '/app/me' || loc.pathname === '/app/choose-username';
  if (loading) return <div className="wrap"><Spinner /></div>;
  if (!session || !profile) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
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
          <Brand to="/app/equipment" />
          {isAdmin && (
            <span className="chip" style={{ background: isSuperAdmin ? '#f97316' : 'rgba(255,255,255,0.16)', color: '#fff', fontSize: '.72rem', fontWeight: 700 }}>
              {isSuperAdmin ? 'Super Admin' : 'Admin'}
            </span>
          )}
        </div>
        <div className="row">
          <LangSwitch />
          <Link
            to="/app/me"
            className="linkbtn"
            aria-label="Profile and notifications"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', position: 'relative', minWidth: 44 }}
          >
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20a8 8 0 0 1 16 0" />
            </svg>
            {(unread || []).length > 0 && <span className="dot inline" style={{ marginLeft: '.15rem' }}>{unread.length}</span>}
          </Link>
        </div>
      </header>
      <main className={`wrap ${hideTabBar ? 'nobar' : ''} ${loc.pathname === '/app/community' ? 'with-community-notice' : ''}`}>
        <div key={loc.pathname} className="page-flow">
          <PageBoundary resetKey={loc.pathname}>
            <Suspense fallback={<Spinner />}><Outlet /></Suspense>
          </PageBoundary>
        </div>
      </main>
      <InstallBanner withBar={!hideTabBar} />
      {loc.pathname === '/app/community' && <div className="community-policy-dock"><PolicyFooter /></div>}
      {!hideTabBar && <TabBar unread={(unread || []).filter((n) => n.kind === 'reply').length} isAdmin={isAdmin} isSuperAdmin={isSuperAdmin} />}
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

function useTopbarScroll() {
  useEffect(() => {
    let lastY = window.scrollY || document.documentElement.scrollTop || 0;
    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const hidden = y > 8 && y > lastY + 3;
      const visible = y <= 8 || y < lastY - 3;
      if (hidden || visible) document.querySelectorAll('.topbar').forEach((bar) => bar.classList.toggle('topbar-hidden', hidden));
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, []);
}

export default function App() {
  const loc = useLocation();
  useLiquidScroll(loc.pathname);
  useTopbarScroll();
  return (
    <div key={loc.pathname.startsWith('/app') || loc.pathname.startsWith('/admin') ? 'app' : loc.pathname} className="page-slide">
      <Routes location={loc}>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<><NoIndex /><Register /></>} />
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
        <Route path="community/:roomId" element={<Room />} />
        <Route path="orders" element={<Orders />} />
        <Route path="parking" element={<Parking />} />
        <Route path="me" element={<Me />} />
        <Route path="choose-username" element={<ChooseUsername />} />
      </Route>
      <Route path="/admin/*" element={<><NoIndex /><Suspense fallback={<div className="wrap"><Spinner /></div>}><Admin /></Suspense></>} />
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}
