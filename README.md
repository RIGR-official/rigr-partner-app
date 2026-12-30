# RIGR Owners App

RIGR is a mobile-first web app for heavy equipment owners in India. Owners can list machines, discuss repairs, track orders and request services. Staff review applications, ownership documents and community reports in a separate console.

[Features](#features) · [Tech stack](#tech-stack) · [Run the demo](#run-the-demo) · [Architecture](#architecture) · [Development](#development) · [Production setup](#production-setup) · [Location dictionary](#community-location-dictionary)

## Features

### For equipment owners

- **Registration and verification.** Sign in with a WhatsApp code, save a draft application, upload business and identity documents, and choose a community name. If staff request corrections, update the application and resubmit it.
- **Equipment listings.** Add machines such as excavators, cranes and loaders. Record the model year, city and monthly rate, attach photos and ownership proof, then submit the listing for review. Owners can change availability once a machine goes live.
- **Community and repairs.** Ask a question in a topic room, reply to a thread, mark helpful answers and save a resolution for others to find in the fixes library.
- **Orders and benefits.** Check confirmed orders and payment advice, request complimentary yard parking, find an operator or arrange a technician visit. Track progress from the initial request through operator matching or technician assignment.
- **Mobile access.** Install the web app on supported devices, switch between English and Hindi, and open replies, mentions and service updates directly from notifications.

### For staff

- **Application and machine review.** Check KYC documents and ownership proof before approval. Staff can disable a listing independently of the owner's availability setting.
- **Service queues.** Open a request from a notification and update its status as the team assigns a technician, matches an operator or handles parking.
- **Community moderation.** Review held messages and flagged photos. The server checks posts, replies and edits against community rules, including restrictions on sharing or requesting locations.
- **Administration.** Super admins manage staff access. Authorized staff can review system health alerts and monitor notification delivery.

## Tech stack

| Layer | Technology | Role |
| --- | --- | --- |
| Interface | React 19, React Router 7, Vite 7 | Screens, client-side routing, development server and production builds |
| Progressive web app | Web app manifest, service worker, Web Push | Installation, static asset caching and notification handling |
| Backend | Node.js, Vercel Functions | API routes, identity checks, moderation and service integrations |
| Data and identity | Supabase Auth, PostgreSQL, Storage, Realtime | Sessions, row-level access policies, private uploads and live updates |
| Messaging | Meta WhatsApp Cloud API, `web-push`, VAPID | Login codes, delivery webhooks and browser push notifications |
| Language and moderation | OpenAI API, server rules, India place index | Translation, review of ambiguous messages and local place-name matching |
| Scheduled jobs | Vercel Cron | Health alerts, weekly digests and queued notification delivery |
| Testing | Node.js test runner, PostgreSQL, Bash | Application tests and database access checks |

## Run the demo

Use Node.js 22.12+ and npm. From a fresh checkout, run the following commands in the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The app uses browser storage when either `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is missing. Leave both unset for the demo. Use fictional details and sample documents.

| Demo role | Page | Mobile number | Code |
| --- | --- | --- | --- |
| Approved owner | `/login` | `9876543210` | `123456` |
| Admin | `/admin` | `9999900000` | `123456` |
| Super admin | `/admin` | `9999900001` | `123456` |

Choose mobile sign-in for staff. To try registration, open `/register` with a different number, enter business details, upload sample KYC documents and choose a community name. Submit the application, then sign in as an admin in the same browser profile to review it.

## Architecture

The browser selects a data layer using [the app configuration](src/lib/config.js). In demo mode, [the demo adapter](src/lib/demo.js) stores records in the browser. With Supabase configured, [the production adapter](src/lib/supa.js) connects to Supabase and calls `/api/*` for operations that need server credentials or additional checks.

### Routes

| Audience | Entry points |
| --- | --- |
| Visitors | `/`, `/login`, `/register`, `/terms`, `/privacy` |
| Pending or suspended owners | `/app/status` |
| Approved owners who need a community name | `/app/choose-username` |
| Approved owners | `/app/equipment`, `/app/community`, `/app/community/fixes`, `/app/orders`, `/app/parking`, `/app/me` |
| Staff | `/admin` |

### Access and notifications

In production, staff sign in with email and password or WhatsApp OTP, then complete authenticator verification. The [document endpoint](server/routes/doc-url.js) checks staff permissions, issues a signed link valid for 60 seconds and records the access in the audit log.

The [service worker](public/sw.js) caches the app shell and static assets. API requests and Supabase traffic bypass its cache. Notification links carry the identifiers needed to open a specific message or request. See the [notification inventory](NOTIFICATION_INVENTORY.md) for delivery channels and destinations.

## Development

### Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the frontend with Vite. |
| `npx vercel dev` | Run the frontend and API routes with the configured services. |
| `npm test` | Run the Node.js test suite. |
| `npm run build` | Build `dist/` and check the location data bundle. |
| `npm run preview` | Serve the built frontend locally. |

For integration work, copy [.env.example](.env.example) to `.env` and supply development credentials. Only put public values in variables prefixed with `VITE_`. Keep the Supabase service role key and messaging credentials on the server.

**Database tests drop and recreate the database named `rigr_test`.** Use a disposable local PostgreSQL instance with `psql` installed. Check `PGHOST` and `PGUSER` before running `bash tests/db/run.sh`.

## Project Structure

```text
├── api/                 # One Vercel Hobby compatible catch-all Node.js endpoint
├── server/routes/       # Named backend handlers dispatched by api/[...route].js
├── server/              # Shared server-only auth, moderation, notification helpers
├── shared/              # Shared logic used by browser & server (communityTables.js, nicknames.js, health.js, etc.)
├── src/
│   ├── components/      # Shared UI components (TabBar, BackBtn, Sheet, InstallBanner, etc.)
│   ├── lib/             # Data layers (supa.js, demo.js), auth, i18n (en/hi), validation
│   └── pages/           # Screens (Landing, Login, Register, Equipment, Community, Orders, Parking, Me, admin/)
├── supabase/
│   ├── schema.sql       # Full Postgres schema, per-community tables, RLS policies, triggers, storage buckets
│   └── seed_nicknames.sql
└── tests/               # Unit tests and DB RLS tests
```

---

## Production Setup

1. **Supabase** (create project, region Mumbai):
   - Run `supabase/schema.sql` in the SQL Editor.
   - Apply `supabase/migrations/20261222120000_batch_community_send.sql` before starting the app so the community send functions are installed.
   - For existing projects, run every file in `supabase/migrations/` in filename order. These migrations include manual registration and machine review, staff notifications and sessions, reply notification targets and the notification outbox, staff/vendor mobile requirements, vendor mobile authentication, and machine administrative disable controls.
   - Run `supabase/seed_nicknames.sql` once to seed the 40,000 community aliases.
   - **Authentication > Providers:** Disable "Allow new users to sign up" (accounts are created server-side) and enable TOTP MFA for staff.
   - **First Admin:** Create a user in Authentication > Users, then promote them in SQL Editor:
     ```sql
     insert into profiles (id, mobile, email, business_name, role, status)
     values ('<user-id>', '<unique-mobile>', '<staff-email>', 'RIGR Admin', 'admin', 'approved');
     ```
2. **Vercel:**
   - Import this repository with the project root as Root Directory. The Vite build publishes `dist`; `api/[...route].js` dispatches all `/api/*` URLs through one Node.js Function, which stays within Vercel Hobby's 12-function limit. `vercel.json` handles SPA deep links, security headers, and cron schedules.
   - Configure environment variables from `.env.example` in **Project Settings > Environment Variables** for Production. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for the browser, and `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the server. The URLs should point to the same Supabase project. Never commit real keys.
   - Set a strong, random `OTP_PEPPER` and `CRON_SECRET`. Vercel sends `Authorization: Bearer <CRON_SECRET>` for cron requests; jobs refuse requests if the secret is absent or wrong.
   - Add the other integrations you use (OpenAI, WhatsApp, optional WhatsApp alerts, Web Push, optional GST API) from `.env.example`. `VITE_*` values are embedded into the public build; keep service keys unprefixed. Redeploy after changing a build-time variable.
   - The schedules run in UTC: health alert daily at 03:30 UTC (09:00 IST), digest Mondays at 04:00 UTC (09:30 IST), and the notification worker daily at 05:00 UTC (10:30 IST). The worker delivers queued chat-reply pushes without delaying the message-save response. Cron runs on production deployments.
3. **OpenAI:** Create an API key, set a monthly spending limit, and set `OPENAI_MODEL`, `OPENAI_MODERATION_MODEL` (normally `omni-moderation-latest`), and `OPENAI_MONTHLY_CALL_CAP`. OpenAI moderation remains required for chat; the fast moderation model only reduces request and payload overhead.
4. **WhatsApp OTP:** Configure the server-only WhatsApp settings in `.env.example` and `OTP_PEPPER` in each deployment. Use the production Phone Number ID and an approved authentication template matching the language and button settings. The backend stores only an HMAC of the six-character code for ten minutes. Existing SMS-named database functions and rate limits are retained.
   - For delivery reports, set `WHATSAPP_WEBHOOK_VERIFY_TOKEN` to a private random string and `WHATSAPP_APP_SECRET` to the Meta application's App Secret in Vercel Production. Keep both server-side and redeploy.
   - In Meta's webhook settings, use `https://partner.rigr.in/api/whatsapp-webhook` and the same verify token. Click **Verify and save**, subscribe to **messages**, and check the app's subscription to the production WhatsApp account. Publish the Meta app to receive production events.
   - The GET handler returns the verification challenge. POST checks the signature against the original bytes and logs aggregate delivery counts and numeric errors. It does not store incoming messages or change login state. Sending OTPs requires separate messaging permissions.
5. **Web Push:** Run `npx web-push generate-vapid-keys` and set `VITE_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, and `VAPID_PRIVATE_KEY`.
6. **Legal:** Replace the draft wording in `src/pages/Legal.jsx` with counsel-approved terms before launch.

For local testing with the real API routes, run `npx vercel dev` after linking a Vercel project or supplying the environment variables. `npm run dev` runs Vite alone, which is suitable for Demo Mode.

---

## Community location dictionary

The separate backend phrase list in `server/_locationRequestTerms.js` covers requests for locations even when no place is named. Add alternate spellings to the matching language using `|` between variants. The matcher combines nearby words across languages, so a Hindi question can contain an English machine name. Use `explicit` only for unambiguous requests that still apply when someone mentions a repair. Add both a blocked example and an ordinary conversation to `tests/location-requests.test.js` when extending the rules. These changes require a backend deployment only.

The server checks new posts, replies, draft checks and edits using the existing location rules and the partitioned name index in `server/data/india-places.bin`. Ship this file alongside the server. No database migration or external lookup is required. The importer runs offline, independently of the Vite build.

To refresh the index, use the India Area Directory ZIP (18-column CSV, one record per line), the [GeoNames India dump](https://download.geonames.org/export/dump/IN.zip) and the separate [India postal ZIP](https://download.geonames.org/export/zip/IN.zip). Keep these ZIPs outside the deployed code. The script uses Windows tar or Unix unzip.

```sh
node --max-old-space-size=4096 scripts/build-india-places.mjs /path/India-areas-CSV.zip /path/dump/IN.zip /path/postal/IN.zip
node --test tests/india-places.test.js tests/community-send.test.js tests/moderation.test.js
```

Review the new counts in `server/data/india-places.json` and ship both generated files together. Counts include variant spellings and duplicates across source records. See [source credits](public/location-sources.html). The original directory is the 16 December 2026 export. It includes the 8 December LGD snapshot, older Census, street and postal datasets. Newer boundaries, informal names and some scripts may be missing. Avoid adding fuzzy matches across the entire index. A small curated list handles typos while new place names match whole words and phrases.

### Notification retention

Saved notifications (read and unread) expire after **7 days**. Supabase pg_cron checks every minute. Apply `supabase/migrations/20261229160000_notification_retention_seven_days.sql` to existing databases; it replaces the previous 48-hour cleanup job. Users can still clear notifications earlier. Already deleted notifications cannot be recovered by extending retention.

### Technician tracking

Admin and vendor tracking, request messages, private staff notes, work updates and optional feedback use the database-enforced workflow in [Technician tracking](docs/technician-tracking.md). Apply `supabase/migrations/20261229170000_technician_tracking.sql` with the coordinated backend/frontend release; old direct technician updates are intentionally disabled.
