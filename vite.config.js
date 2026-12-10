import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const SERVER_ENV_KEYS = [
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'OTP_PEPPER', 'CRON_SECRET',
  'OPENAI_API_KEY', 'OPENAI_MODEL', 'OPENAI_MONTHLY_CALL_CAP', 'GST_API_KEY',
  'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_API_VERSION', 'WHATSAPP_OTP_TEMPLATE',
  'WHATSAPP_ALERT_TEMPLATE', 'WHATSAPP_DIGEST_TEMPLATE', 'ADMIN_ALERT_MOBILE',
  'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT',
];

function localApi(env) {
  return {
    name: 'rigr-local-node-api',
    configureServer(server) {
      for (const key of SERVER_ENV_KEYS) if (env[key] && !process.env[key]) process.env[key] = env[key];
      const routes = import('./server/routes/index.js').then((module) => module.default);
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
          const routeName = url.pathname.slice('/api/'.length).replace(/\/$/, '');
          const route = (await routes)[routeName];
          const handler = route?.[String(req.method || 'GET').toUpperCase()];
          if (!handler) {
            res.statusCode = route ? 405 : 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: route ? 'Method not allowed' : 'Not found' }));
            return;
          }
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const method = String(req.method || 'GET').toUpperCase();
          const webRequest = new Request(url, {
            method,
            headers: req.headers,
            ...(['GET', 'HEAD'].includes(method) ? {} : { body: Buffer.concat(chunks) }),
          });
          const response = await handler(webRequest);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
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
  return {
    plugins: [react(), localApi(env)],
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
