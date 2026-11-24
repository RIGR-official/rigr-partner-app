import { lazy, Suspense, useEffect } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, useRows } from './lib/auth.jsx';
import { useLang } from './lib/i18n.js';
import { DemoFlag, InstallBanner, LangSwitch, PolicyFooter, Spinner, TabBar } from './components/ui.jsx';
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
const Admin = lazy(() => import('./pages/admin/Admin.jsx'));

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
  const { session, profile, loading } = useAuth();
  const loc = useLocation();
  const { rows: unread } = useRows('notifications', { eq: { read: false, user_id: profile?.id || '-' } }, [profile?.id]);
  if (loading) return <div className="wrap"><Spinner /></div>;
  if (!session || !profile) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (profile.status !== 'approved') return <Navigate to="/app/status" replace />;
  return (
    <div>
      <NoIndex />
      <DemoFlag />
      <header className="topbar">
        <Link to="/app/equipment" className="brand">RIG<b>R</b></Link>
        <div className="row"><LangSwitch /><Link to="/app/me" className="linkbtn" aria-label="Me and notifications">Me{(unread || []).length > 0 && <span className="dot inline">{unread.length}</span>}</Link></div>
      </header>
      <main className="wrap">
        <Suspense fallback={<Spinner />}><Outlet /></Suspense>
        <PolicyFooter />
      </main>
      <InstallBanner />
      <TabBar unread={(unread || []).filter((n) => n.kind === 'reply').length} />
    </div>
  );
}

export default function App() {
  return (
    <Routes>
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
        <Route path="community/:roomId" element={<Room />} />
        <Route path="orders" element={<Orders />} />
        <Route path="parking" element={<Parking />} />
        <Route path="me" element={<Me />} />
      </Route>
      <Route path="/admin/*" element={<><NoIndex /><Suspense fallback={<div className="wrap"><Spinner /></div>}><Admin /></Suspense></>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
