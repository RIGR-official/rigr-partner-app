if (import.meta.env.DEV) {
  import("react-grab");
}

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './lib/auth.jsx';
import { initInstall } from './lib/install.js';
import { startTranslator } from './lib/i18n.js';
import '@fontsource/barlow-condensed/latin-700.css';
import './styles.css';
import './landing.css';
import './owner.css';
import './auth.css';

initInstall();
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);

startTranslator();
