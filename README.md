# RIGR Owners App

A mobile-first, login-only web app (PWA) for verified heavy equipment owners in India. Includes Equipment management, Community rooms, Orders, Membership Benefits (Free Parking, Operator Support, Expert Service), a logged-out teaser landing page, and a Staff/Admin panel.

---

## Tech Stack

- **Frontend:** React 19 + Vite 7 + React Router 7 (SPA / PWA)
- **Serverless Backend:** Vercel Functions (Node.js, Web Request/Response API)
- **Database, Auth & Storage:** Supabase (Postgres with Row-Level Security, Auth, private Storage buckets, Realtime)
- **AI Features:** OpenAI API — chat moderation and application translation only; vendor registration and machine/KYC review are manual
- **Notifications:** WhatsApp Business (Meta Cloud API) + Web Push (`web-push`)

---

## Quick Start (Demo Mode)

No Supabase or API keys are required to run locally:

```bash
npm install
npm run dev
```

With `.env` left blank, the app runs in **Demo Mode** (data stays in browser `localStorage`):
- **Pre-seeded Approved Owner:** Mobile `9876543210` with OTP `123456`
- **New Owner Registration:** Open `/register` to walk through Business Details → KYC Documents → Community Name → Review
- **Staff / Admin Panel:** Open `/admin` (any email/password, authenticator code `123456`)

---

## Key Features

- **Landing & Teaser (`/`):** Logged-out overview with live weekly enquiry counts, blurred sample previews, and Login / Register actions.
- **Equipment (`/app/equipment`):** Add, edit, and delete machinery with brand-specific vehicle dropdowns, calendar model year, monthly rate, fast photo uploads, ownership proof uploads (`RC`, `Insurance`, `Invoice`), owner availability controls, RIGR administrative disable controls, and a manual Go-Live checklist.
- **Community (`/app/community`):** Topic rooms (`General`, `Delhi NCR`, `Breakdown Support`, `Excavator - Technical`), each backed by its own dedicated database tables (`community_<room>_threads` & `community_<room>_messages`), server-side sorting, inline moderated message editing, deletion, helpful marks, and solved fixes library.
- **Fast moderated chat:** Messages are checked by server-side deterministic policy rules before being stored. Greetings, ordinary equipment conversation, obvious restricted content, and simple gibberish do not call OpenAI. Only ambiguous, multilingual, context-dependent, or policy-sensitive messages use one OpenAI moderation path, with a fail-closed fallback. Moderation history is capped to the small context needed for safety.
- **Large-thread loading:** Threads are loaded in batches of 3 messages. The next 3 are fetched when the user reaches the bottom of the currently loaded messages, keeping 10,000-reply threads responsive instead of loading the entire thread at once.
- **Chat notifications:** Replies and mentions create in-app and phone notifications. Selecting one opens the correct thread and message, scrolls to it, and highlights that message for exactly 3 seconds.
- **Orders (`/app/orders`):** View confirmed orders and payment advices.
- **Membership Benefits (`/app/parking`):** Book complimentary parking bays at RIGR yards, request vetted operators, and request complimentary technician/expert service visits.
- **Request notifications:** New machinery, technician, operator, and free-parking requests open the correct Admin queue and exact card. The matching card is highlighted for exactly 3 seconds from both phone notifications and the Admin notification panel. Owner-side benefit status notifications open the Benefits page and highlight the matching request.
- **Admin Panel (`/admin`):** KYC approval queue, machine review queue, held-message moderation, flagged photos, parking/operator/technician requests, and system health alerts.
- **Authentication:** Vendors use a required mobile number and WhatsApp OTP only. Vendor email is optional contact information. Admin and Super Admin accounts retain email/password and WhatsApp OTP sign-in with staff MFA.

---

## Site Flow

RIGR has three connected journeys: a public landing experience, a verified owner app, and a protected staff console.

### 1. Public visitor flow

```text
Landing page (/)
   ├── Login (/login)
   ├── Register (/register)
   ├── Usage terms (/terms)
   └── Privacy policy (/privacy)
```

- Visitors can browse the logged-out teaser page and choose Login or Register.
- Login sends owners through WhatsApp OTP verification. Staff can use the Staff Login link to open the admin sign-in flow.
- Registration collects owner/business details, KYC documents, a community name, and consent before submitting the application for review.

### 2. Owner registration and approval flow

```text
Register
  → Business details
  → KYC documents
  → Community name / username
  → Submit for review
  → Pending status (/app/status)
  → Staff approval or rejection
  → Approved owner app (/app/equipment)
```

- Draft or rejected applications return to registration so the owner can continue or correct the submission.
- Pending or suspended owners see the status screen instead of the main app.
- Approved owners who still need an alias are sent to `/app/choose-username` before entering the app.

### 3. Verified owner app flow

After approval, the bottom navigation provides the main product areas:

```text
Equipment (/app/equipment)
  ├── Add/edit machine (/app/equipment/:id)
  └── Submit photos, ownership proof, rate, city, and availability

Community (/app/community)
  ├── Select a room (/app/community/:roomId)
  ├── Open a channel or thread
  ├── Post, reply, edit, delete, mark helpful, or solve
  └── Browse the fixes library (/app/community/fixes)

Orders (/app/orders)
  └── View confirmed orders and payment advice

Benefits (/app/parking)
  ├── Request free parking
  ├── Request operator support
  └── Request expert technician/service support

Me (/app/me)
  ├── View profile and notifications
  ├── Manage notification settings
  ├── Read terms
  └── Sign out
```

Machine submissions and benefit requests are persisted and become visible to staff queues. Community content passes through moderation rules; held or flagged content is routed to staff review. Notification links carry the relevant machine, request, thread, and message IDs so navigation never depends on loading unrelated records first.

### 4. Staff and admin flow

```text
Staff Login (/admin)
  → Email/password or WhatsApp OTP
  → Authenticator MFA
  → Role-based admin console
  → Review queues and system alerts
```

The console exposes only the queues allowed for the signed-in role:

- Owner approvals and KYC review
- Machine requests and ownership-proof review
- Parking, operator, and technician requests
- Flagged or held community chat
- Staff management for Super Admins
- Settings and system health alerts for permitted roles

Staff actions update the owner or request status, trigger notifications where configured, and return the owner to the appropriate status or app screen on their next visit.

### 5. Authentication and routing rules

- Unauthenticated users are redirected to `/login` when opening protected owner routes.
- Only approved owner profiles can access `/app/*`.
- Staff accounts are authenticated separately at `/admin` and must complete MFA before queue data is shown.
- Unknown routes redirect to `/`.
- Demo Mode keeps data in browser `localStorage`; production mode uses Supabase Auth, Postgres, Storage, Realtime, server routes, WhatsApp, and Web Push.

---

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
   - For existing projects, run every file in `supabase/migrations/` in filename order. These migrations include manual registration and machine review, staff notifications and sessions, reply notification targets and the notification outbox, staff/vendor mobile requirements, vendor mobile authentication, and machine administrative disable controls.
   - Run `supabase/seed_nicknames.sql` once to seed the 40,000 community aliases.
   - **Authentication > Providers:** Disable "Allow new users to sign up" (accounts are created server-side) and enable TOTP MFA for staff.
   - **First Admin:** Create a user in Authentication > Users, then promote them in SQL Editor:
     ```sql
     insert into profiles (id, business_name, role, status)
     values ('<user-id>', 'RIGR Admin', 'admin', 'approved');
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

## Tests

- **Unit & Function Tests:**
  ```bash
  npm test
  ```
- **Database RLS & Isolation Tests:**
  ```bash
  bash tests/db/run.sh
  ```
