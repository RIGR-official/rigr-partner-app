# RIGR owner interface

The front page helps equipment owners decide whether to join and gather the documents they need. Once signed in, owners should be able to check a machine's availability, follow a payment or request service from a phone at a job site.

## Foundations

| Element | Usage |
| --- | --- |
| Navy `#142944` | Headings, navigation, active segments and high-contrast text |
| Orange `#ff7924` | Primary action with dark text, active navigation marker and industrial stripe |
| Paper `#f5f7fa` and white | App background and content surfaces |
| Manrope | Everyday labels and body text, with system Devanagari fallback |
| Barlow Condensed 700 | Short English homepage headline |
| Lucide and MachineIcon | Consistent line icons, including the excavator drawn for the fleet |
| Spacing and shape | 4px spacing increments, 8–10px control corners, 12–14px panels |

Shared tokens and controls live in `src/styles.css` and `src/components/ui.jsx`. The public site, access forms and signed-in workflows use `src/landing.css`, `src/auth.css` and `src/owner.css` respectively. Fonts ship with the application.

## Interaction patterns

- Lead with one action per task. Keep the homepage sign-in accessible alongside registration.
- Display enquiry counts only when returned by the public teaser. Keep private listings out of the public view.
- The homepage GST selector previews a checklist. Only the registration form records the applicant’s actual choice.
- Put the model, rate, location, status and support actions together. Availability and disabling a listing are separate decisions. Keep both controls labeled.
- Use text alongside status color and format rupee values with Indian digit grouping.
- On narrow screens, keep navigation above the device safe area. At 900px and wider, use the left rail. Conversations retain the dedicated keyboard-aware composer.
- Use a visible focus indicator. Dialogs return focus to their trigger. Respect reduced motion and browser zoom.
- Put new interface strings in `src/lib/hi.js`. Keep company names, usernames and machine models out of automatic translation.

## Review

Run `npm run test:owner-ui` with Edge installed, or set `RIGR_BROWSER=chrome` for Chrome. The test builds a temporary demo with Supabase disabled and exercises the UI with browser-local fixtures. Use an actual phone for the final keyboard, safe-area and touch check.
