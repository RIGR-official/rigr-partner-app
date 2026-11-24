# RIGR Owners app

A login-only, phone-first web app (PWA) for verified equipment owners: Equipment, Community, Orders, Parking, plus a logged-out teaser and an admin panel. Suggested address: `app.rigr.in`.

* Front end: React + Vite (single-page app).
* Server code: Netlify Functions (Node 22). There is no separate Node server to run.
* Data, logins and files: Supabase (Postgres with row-level security, Auth, private Storage, Realtime).
* Message and photo checking: Anthropic API (Claude Haiku). All moderation decisions are made by the AI agent; the app only cleans up the text before the agent sees it.

## Try it now (no accounts needed)

```
npm install
npm run dev
```

With the Supabase variables left blank the app runs in **demo mode**: data stays in your browser, OTP code is `123456`, the admin authenticator code is `123456`. Open `/admin` for the staff panel. Demo mode is for looking and testing only; it is not secure and never used in production.

## Go-live steps

1. **Supabase** (new project, region Mumbai).
   * SQL editor: run `supabase/schema.sql` once.
   * Authentication > Providers: turn **off** "Allow new users to sign up" (accounts are created only by the server). Turn **on** multi-factor (TOTP).
   * Storage: the schema creates two private buckets (`owner-docs`, `machine-photos`) with a 5 MB and file-type limit.
   * First staff account: Authentication > Users > Add user (email + password). Then in the SQL editor:
     `insert into profiles (id, business_name, role, status) values ('<that user id>', 'RIGR Admin', 'admin', 'approved');`
     On first login the screen shows a QR code to set up the authenticator app.
2. **Community names**: in the Supabase SQL editor run `supabase/seed_nicknames.sql` once (200 first words x 200 second words = 40,000 names, from your nicknames sheet). Later you can add more words in Admin > Settings (CSV, column A x column B). A name an owner has taken is permanent and can never be reused, even if the owner leaves.
3. **Netlify**: new site from this GitHub repo. Add the variables from `.env.example` (Site settings > Environment variables). Never commit real keys.
   * `VITE_*` values are public by design (the Supabase anon key is safe in the browser because of the row rules). Everything else is server-only.
4. **Anthropic**: create an API key, set a monthly spending limit in the console, confirm the exact model name and put it in `ANTHROPIC_MODEL`.
5. **WhatsApp Business (Meta Cloud API)**: get two templates approved: an authentication template for the login code (`WHATSAPP_OTP_TEMPLATE`, with a copy-code button) and, later, the weekly digest.
6. **Phone notifications**: `npx web-push generate-vapid-keys`; put the public key in `VITE_VAPID_PUBLIC_KEY` and `VAPID_PUBLIC_KEY`, the private key in `VAPID_PRIVATE_KEY`.
7. **Domain**: add `app.rigr.in` in Netlify and the CNAME at your DNS provider.
8. Replace the draft wording in `src/pages/Legal.jsx` with text approved by your lawyer.

## Tests

* `npm test` : unit tests (validation, disguised-number handling, capacity alerts, name lists) and attacks on the server functions (no login, forged token, bad input).
* `bash tests/db/run.sh` : builds a throw-away Postgres, loads `supabase/schema.sql` and checks that owners cannot see or change each other's data, cannot edit their community name, identity details, documents, requests, parking notes or photo flags, that logged-out visitors get nothing, and that staff need two-step verification.

## Where things are

* `src/pages` screens, `src/pages/admin` the admin queues, `src/lib` shared code (`demo.js` = demo data layer, `supa.js` = real one).
* `netlify/functions` server code: `post.js` (the only way to create a message, moderation first), `moderate.js` (draft check while typing), `send-otp.js` / `verify-otp.js`, `doc-url.js` (short-lived private document links, every view logged), `photo-check.js`, `teaser.js`, `notify.js`, `digest.js` (weekly), `health-alert.js` (daily capacity alert).
* `shared/` text clean-up for the agent and the capacity-alert rules (used by both browser and server).

## Things to watch (see also the alerts panel at the top of the admin screen)

* Supabase free plan: 1 GB files and 500 MB database; free projects are paused after a week of no activity. Move to a paid plan before launch.
* Community names: each new owner uses one and holds up to 9 for 24 hours while signing up. The admin screen warns when the free names run low.
* AI message-checking has a monthly call cap; when it is reached new messages are held for manual review (never let through).
* Hindi screens are a first draft and need a native-speaker review.
