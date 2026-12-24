# App typography

RIGR uses self-hosted Inter for English and Noto Sans Devanagari for Hindi. The shared stack also handles mixed English/Hindi content; Latin text and currency amounts use Inter while Devanagari glyphs use Noto. System fonts remain the fallback during loading. Existing image-based brand assets are unchanged.

## Roles

Use the tokens in `src/styles.css` instead of adding arbitrary sizes or weights.

| Token | Default size | Use |
| --- | --- | --- |
| `--text-caption` | 12px | Compact metadata and navigation |
| `--text-label` | 14px | Labels and supporting text |
| `--text-body` | 16px | Body text and form controls |
| `--text-subheading` | 18px | Subheadings |
| `--text-section` | 20px | Section headings |
| `--text-large` | 24px | Prominent content |
| `--text-title` | 28px | App page headings |
| `--text-page` | 32px | Larger page headings |
| `--text-display` | 40px | Display headings |
| `--text-hero` | 48px | Marketing hero headings |

All sizes are defined in rem. Existing responsive display sizes and relative icon sizes remain responsive. Use regular (400), medium (500), semibold (600) or bold (700) via the corresponding `--font-*` token. Hindi gets extra leading through `:root:lang(hi)`. Browser zoom is enabled, and editable form controls use at least the shared 16px default to avoid focus zoom on iOS.

## Loading and caching

- Two variable WOFF2 assets cover weights 400–700: Inter is 52,028 bytes and Noto Sans Devanagari is 120,056 bytes. No runtime font service or new package dependency is required.
- Only Inter is preloaded. Unicode ranges load Noto when Hindi characters appear. Inter includes the rupee sign, so English price screens do not download Noto just for ₹.
- Both use `font-display: swap` so fallback text remains visible during loading.
- Content-hashed filenames have one-year immutable cache headers in `vercel.json`. The `/fonts/` path bypasses the SPA rewrite and works with the existing self-only font CSP.
- The service worker caches same-origin font files after use. It does not cache API responses or uploaded documents.
- Replace a font with a new content-hashed filename, update its references, preload and metadata, and bump the service-worker shell cache when changing the font setup. Never replace immutable bytes at an existing URL.

Font provenance, character coverage and SHA-256 hashes are in `public/fonts/sources.json`. Both SIL Open Font License notices are included alongside the binaries. The standalone location-sources page shares the same local font faces.

## Verification

`node --test tests/typography.test.js` checks font signatures and hashes, preload/subset setup, production routing and cache headers, and service-worker cache isolation.

Local Edge browser checks rendered the actual components with isolated fixture data in English and Hindi at 320, 390, 768 and 1280px: equipment create/edit/list, Profile, Terms, Community, Benefits, Orders, login, registration steps, the staff queue and landing page. The checks inspect horizontal overflow, clipped buttons, navigation-label overlap, font selection, external requests and JavaScript errors. The fixtures do not write to live accounts or validate production KYC services.

Separate loading checks delayed fonts by 1.5 seconds: text stayed visible and the representative text/control fixture measured zero layout shift in both languages. Repeat navigation transferred no font bytes; the actual service worker served both previously cached font files offline. This is local desktop Edge coverage at mobile viewport sizes, not a substitute for a physical iOS/Android device check or a production deployment check.

Final local results: all 112 viewport/language/page combinations passed without page overflow, clipped buttons, navigation-label overlaps or JavaScript errors; all visible form controls measured 16px. Fourteen focused font/cache, photo-upload, insurance-expiry, availability and ownership-document checks passed, as did the production build. Existing machine-action and Profile interaction checks also passed. The typography scanner only flagged Inter as commonly used; it is intentionally retained because the user explicitly selected it.
