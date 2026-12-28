import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import {documentVerificationConfig} from './server/_documentVerificationConfig.js';

const SERVER_ENV_KEYS = [
  'APP_ENV', 'DOCUMENT_VERIFICATION_MOCK_ENABLED', 'DOCUMENT_VERIFICATION_MOCK_ENVIRONMENT_ID', 'DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL', 'DOCUMENT_VERIFICATION_MOCK_OWNER_IDS', 'DOCUMENT_VERIFICATION_MOCK_SCENARIO', 'DOCUMENT_VERIFICATION_MOCK_FAILURE_STAGE', 'DOCUMENT_VERIFICATION_MOCK_DOCUMENT_KIND', 'DOCUMENT_VERIFICATION_MOCK_IDENTITY_TYPE', 'DOCUMENT_VERIFICATION_MOCK_ADDRESS_TYPE', 'DOCUMENT_VERIFICATION_MOCK_DELAY_MS',
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'OTP_PEPPER', 'CRON_SECRET',
  'VITE_SUPABASE_ANON_KEY', 'SUPABASE_AUTH_SECRET_KEY',
  'OPENAI_API_KEY', 'OPENAI_MODEL', 'OPENAI_MONTHLY_CALL_CAP', 'GST_API_KEY', 'GSTINAPI_KEY',
  'OPENAI_KYC_MODEL', 'KYC_PREPROCESSING_ENABLED', 'KYC_EXTRACTION_ENABLED', 'KYC_NAME_RECOVERY', 'KYC_NAME_ROUTING', 'KYC_PAN_REREAD',
  'WHATSAPP_REGISTRATION_CORRECTION_TEMPLATE', 'WHATSAPP_REGISTRATION_CORRECTION_LANG',
  'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER', 'TWILIO_MESSAGING_SERVICE_SID',
  'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_API_VERSION',
  'WHATSAPP_OTP_TEMPLATE', 'WHATSAPP_OTP_LANGUAGE', 'WHATSAPP_OTP_HAS_URL_BUTTON',
  'WHATSAPP_WEBHOOK_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET',
  'WHATSAPP_ALERT_TEMPLATE', 'WHATSAPP_DIGEST_TEMPLATE', 'ADMIN_ALERT_MOBILE',
  'SUPABASE_SEND_EMAIL_HOOK_SECRET', 'BREVO_API_KEY', 'BREVO_AUTH_FROM_EMAIL',
  'VITE_VAPID_PUBLIC_KEY', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT',
];

function localApi(env) {
  return {
    name: 'rigr-local-node-api',
    configureServer(server) {
      for (const key of SERVER_ENV_KEYS) if (env[key] && !process.env[key]) process.env[key] = env[key];
      const apiHandler = import('./api/[...route].js').then((module) => module.default);
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.originalUrl || req.url || '/', `http://${req.headers.host || 'localhost'}`);
        if (!url.pathname.startsWith('/api/')) return next();
        const remote = req.socket?.remoteAddress || '';
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) {
          res.statusCode = 403;
          res.end('Local API access is restricted to this computer.');
          return;
        }
        try {
          await (await apiHandler)(req, res);
        } catch (error) {
          console.error('Local API request failed', error);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'The local API could not complete this request.' }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  documentVerificationConfig({...env,...process.env});
  return {
    plugins: [react(), localApi(env)],
    server: {
      fs: {
        // Preserve Vite's default exclusions and keep the server index off HTTP.
        deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/server/data/**', '**/india-places.*'],
      },
    },
    build: {
      target: 'es2019',
      sourcemap: false,
      chunkSizeWarningLimit: 200,
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom', 'react-router-dom'],
            supabase: ['@supabase/supabase-js'],
          },
        },
      },
    },
  };
});
