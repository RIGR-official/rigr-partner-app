# Mobile session recovery

## Cause and changes

The old browser cookie name included an ID held in sessionStorage. Recreating a mobile tab lost that ID, so the existing login cookie became unreachable. Browser sessions now use a stable per-origin namespace; installed apps use a separate namespace and Supabase broadcast key. The storage adapter persists to localStorage with a chunked-cookie fallback and recovers unambiguous legacy cookies. It prefers the current legacy tab when available and refuses to guess between different stored accounts.

Session restoration previously converted getSession failures into a missing session, and cleared the logged-in state when session-policy or profile checks failed. Restoration now distinguishes transient transport failures from confirmed rejection. A previously verified, unexpired session retains its screen during temporary failures. Cold restoration without a verified profile shows Reconnect to continue; it does not mount protected screens or delete credentials. Checks retry on foreground/online events, manual retry and a bounded visible/online interval. Requests have timeouts.

Known server deadlines remain enforced offline. A confirmed expired/rejected session is cleared. Long installed-app deadlines use a capped timer rather than overflowing the browser's 32-bit timeout limit. No server session duration, MFA requirement or database permission was extended or bypassed.

Manual logout clears local storage immediately, notifies other browser tabs and blocks a refresh already in flight from saving the same server session again. A fresh login has a new server session ID and can persist normally. The existing online global revocation is attempted using the captured token; automatic expiry revokes locally. Network failure cannot prevent local logout; server revocation necessarily requires connectivity. Installed and browser storage/logout signals remain separate. Push cleanup cannot hold local logout open.

## Verification

- `node tests/session-recovery.browser.mjs`: actual Supabase client, AuthProvider, native cookies/localStorage and isolated local HTTP endpoints in Edge at a mobile viewport. Covers tab recreation; full browser-process restart using a persistent profile; foreground/offline and cold-start failures; online/retry recovery; real SDK token refresh; expired access token plus refresh-service 503; explicit offline/logout; server rejection; server deadline and offline timer expiry; late profile and token-refresh races; installed-app isolation; long deadlines; Unicode chunking; legacy migration; storage fallbacks; and fail-closed handling when no storage works.
- `node --test tests/session-recovery.test.js tests/admin-password-recovery.test.js tests/auth-rate-limits.test.js`: session identity, rejection versus temporary failures, timeout/abort and existing authentication regressions.
- Production build and whitespace checks.

No database migration or new environment variable is required for this auth change. Existing session-policy endpoints and migrations must already be deployed. The tests use fixture accounts/tokens and do not touch production. Physical Android/iOS browsers have not been tested here. Ambiguous pre-update legacy sessions may need one fresh login; the adapter deliberately does not select an account for the user.
