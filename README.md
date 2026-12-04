# RIGR Owners App

A mobile-first, login-only web app (PWA) for verified heavy equipment owners in India. Includes Equipment management, Community rooms, Orders, Membership Benefits (Free Parking, Operator Support, Expert Service), a logged-out teaser landing page, and a Staff/Admin panel.

---

## Tech Stack

- **Frontend:** React 19 + Vite 7 + React Router 7 (SPA / PWA)
- **Serverless Backend:** Netlify Functions (Node 22)
- **Database, Auth & Storage:** Supabase (Postgres with Row-Level Security, Auth, private Storage buckets, Realtime)
- **AI Moderation:** Anthropic API (Claude Haiku) — all moderation decisions are made server-side before messages or photos are published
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
- **Equipment (`/app/equipment`):** Add, edit, and delete machinery with brand-specific vehicle dropdowns, calendar model year, monthly rate, photo uploads (with AI photo check), ownership proof uploads (`RC`, `Insurance`, `Invoice`), availability toggle, and Go-Live checklist.
- **Community (`/app/community`):** Topic rooms (`General`, `Delhi NCR`, `Breakdown Support`, `Excavator - Technical`), each backed by its own dedicated database tables (`community_<room>_threads` & `community_<room>_messages`), server-side sorting, inline moderated message editing, deletion, helpful marks, and solved fixes library.
- **Orders (`/app/orders`):** View confirmed orders and payment advices.
- **Membership Benefits (`/app/parking`):** Book complimentary parking bays at RIGR yards, request vetted operators, and request complimentary technician/expert service visits.
- **Admin Panel (`/admin`):** KYC approval queue, machine review queue, held-message moderation, flagged photos, parking/operator/technician requests, and system health alerts.

---

## Project Structure

```text
├── netlify/functions/   # Serverless endpoints (post, edit-message, moderate, send-otp, verify-otp, doc-url, photo-check, teaser, notify, digest, health-alert)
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
   - For existing projects, also run `supabase/migrations/20261204_equipment_proof_replacements.sql` in the SQL Editor.
   - Run `supabase/seed_nicknames.sql` once to seed the 40,000 community aliases.
   - **Authentication > Providers:** Disable "Allow new users to sign up" (accounts are created server-side) and enable TOTP MFA for staff.
   - **First Admin:** Create a user in Authentication > Users, then promote them in SQL Editor:
     ```sql
     insert into profiles (id, business_name, role, status)
     values ('<user-id>', 'RIGR Admin', 'admin', 'approved');
     ```
2. **Netlify:**
   - Connect this repository and configure environment variables from `.env.example` in **Site settings > Environment variables**. Never commit real keys.
   - `VITE_*` variables are public by design; all other keys are server-only.
3. **Anthropic:** Create an API key, set a monthly spending limit, and set `ANTHROPIC_MODEL`.
4. **WhatsApp Business (Meta Cloud API):** Configure approved templates for OTP (`WHATSAPP_OTP_TEMPLATE`) and weekly digests.
5. **Web Push:** Run `npx web-push generate-vapid-keys` and set `VITE_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, and `VAPID_PRIVATE_KEY`.
6. **Legal:** Replace the draft wording in `src/pages/Legal.jsx` with counsel-approved terms before launch.

---

## Tests

- **Unit & Function Tests:**
  ```bash
  npm test
  ```
- **Database RLS & Isolation Tests:**
  ```bash
  bash tests/db/run.sh
  ```
