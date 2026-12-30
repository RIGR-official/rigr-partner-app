if (import.meta.env.DEV) {
  import("react-grab");
}

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';
import App from './App.jsx';
import { LoaderProvider } from './lib/AppLoader.jsx';
import { AuthProvider } from './lib/auth.jsx';
import { initInstall } from './lib/install.js';
import { startTranslator } from './lib/i18n.js';
import './styles.css';
import './lib/appLoader.css';
import './components/admin/VendorProfile.css';
import './components/RigrExcavatorLoader.css';

initInstall();
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

function AuthenticatedApp() {
  const { pathname } = useLocation();
  const authPage = /^\/(?:login|register)\/?$/.test(pathname);
  return <LoaderProvider disabled={authPage}><AuthProvider><App /></AuthProvider></LoaderProvider>;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthenticatedApp />
    </BrowserRouter>
  </StrictMode>,
);

startTranslator();
