# RIGR application loader

The root LoaderProvider owns one RigrAppLoader. Startup begins active; successful sign-in and MFA completion can start a new launch. Ordinary requests never start a launch. No database or environment changes are required.

## Files

- src/components/RigrAppLoader.jsx: original SVG R path, official wordmark, status and recovery actions.
- src/lib/AppLoader.jsx: stable context, useAppLoader, useInitialPageLoading, focus/scroll handling, inert obscured content, root error boundary.
- src/lib/appLoaderStore.js: launch-only pending-operation set, rendering readiness barrier, watchdog and exit lifecycle.
- src/lib/appLoader.css: SVG masks, underline/wordmark reveal, indeterminate activity, responsive layout and reduced motion.
- index.html and src/main.jsx: navy branded pre-JavaScript fallback and one provider outside authentication.
- src/App.jsx: lazy destination readiness.
- src/lib/auth.jsx: restoration/sign-in handoff and initial row/paged-row readiness. The user-scoped profile read overlaps server deadline verification. Its result is not published until verification succeeds; alias lookup and MFA state then run concurrently.
- src/lib/useOwnerApplications.js, src/lib/useAdminQueueRows.js and src/pages/admin/Admin.jsx: initial owner/queue/count readiness.
- src/pages/Login.jsx and src/pages/admin/Admin.jsx: local credential feedback and successful authentication handoff.
- src/pages/Equipment.jsx: auxiliary service requests explicitly do not block launch. Notification reads are also non-critical.

## Lifecycle

Loading -> all registered operations settle -> two animation frames for destination effects -> 300 ms exit -> idle. There is no minimum animation duration or fake percentage. Fast launches may finish before the artwork sequence completes.

begin() returns an idempotent completion function. Hooks release it when data/errors render or the component unmounts. Concurrent operations have separate tokens. Work arriving during exit cancels that exit. Idle begin() calls do nothing, so filters, tabs, uploads, forms and routine navigation retain local loading states.

After 30 seconds, a stalled launch shows Try again and Return to login. Retry reloads the page; it never replays a write automatically. The pre-React fallback also offers retry if JavaScript does not load. Existing session expiry, reconnect handling, role checks and MFA guards still determine whether protected pages render. Completing the loader never authorizes a user.

For custom critical initial data, call useInitialPageLoading(waitingForInitialData && !error) unconditionally in the page hook. Do not include notification refreshes, background transfers or optional data. useRows accepts an optional sixth launchCritical argument (defaults true except notifications). For explicit post-authentication work, call start() only after successful authentication, then release begin() in finally. Never wrap credential submission itself in the global loader.

## Verification

- npm test
- node tests/app-loader.browser.mjs
- node tests/app-loader-startup.browser.mjs
- node tests/session-recovery.browser.mjs
- npm run build

Browser tests use isolated fixtures with no production requests: guest and restored startup, expired sessions, failed connection, concurrent initial data, OTP success/failure, staff credentials, manual logout, timeout recovery, routine navigation, keyboard exclusion, 390/768/1440 px layouts and reduced motion.

Motion evidence can be regenerated in two terminals: set RIGR_LOADER_MOTION_SERVER=1 and run node tests/app-loader.browser.mjs, then run node tests/app-loader-motion.browser.mjs. The fixture binds only 127.0.0.1:5198. Capture normal/reduced entrance and exit frames under .impeccable/review/motion. Stop this fixture server afterward. These controls exist only in test files and are not bundled into the application.

The R body and diagonal leg use separate, connected reveal strokes. The leg begins after the bowl reaches its junction. There is no detached subpath or second fill-in layer. A raster comparison checks that the completed mask exactly matches the original unmasked vector. The artwork reveal completes in 780 ms, but never delays a ready page.

The controlled startup benchmark compares the previous sequential profile read with the current parallel read under identical delays. Three runs measured medians of 1161 ms before and 932 ms after (229 ms saved). This is fixture evidence, not a measurement of a signed-in production account.

The installed Impeccable capture command could not launch its browser on this machine; motion evidence uses Playwright with Edge instead. Timed screenshots establish visual states, not continuous frame pacing. Physical low-end mobile performance remains a manual-device check.
