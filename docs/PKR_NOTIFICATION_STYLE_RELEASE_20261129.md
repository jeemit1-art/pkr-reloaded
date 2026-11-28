# PKR Option C — notification presentation and Settings tester

Date: 29 November 2026

## Experience

- Real push notifications retain server-supplied titles, descriptions, destinations, deduplication tags, urgency, click actions and existing club subscriptions.
- Native notification image: /brand/pkr-option-c-icon-v1-192.png (Option C, full colour).
- Android notification badge: /brand/pkr-notification-badge-v1.png, generated at build from a transparent SVG bearing a monochrome spade. OS controls badge tint.
- Notification Settings contain a visual lab with five synthetic examples (Game night, RSVP, Results, Payments, Host alerts).
- "Preview top banner" shows a temporary, dismissible, safe-area-aware PKR banner **within the app**. This is not a server push or delivery confirmation.
- "Test device appearance" invokes the platform notification UI directly; does not establish server delivery.
- "Send real push test" uses the existing registered room and server push path, without showing a synthetic successful banner.
- Colours of the in-app banner use midnight navy #0B0D14, electric blue #1046F8, citron #C7FF3A and coral #FF5A4D. Native OS notification background, font and colour cannot be directly controlled by a PWA.
- No auto-reload of active games, new service-worker caches, permissions granted in background, payment or membership changes.

## Verification

- Run `cd frontend && npm run build` and `node tests/notification-style.cjs`.
- Test the category selector, top banner placement, text wrapping and close action at 320, 390, 430px and desktop widths in light and dark app themes.
- On iPhone PWA and Android PWA, compare local device appearance and actual push delivery. Check notification icon contrast and OS badge.
- Existing device subscriptions remain intact. Notification display varies with user settings, silent modes, focus and OS versions.

Rollback point: `milestone/pkr-pre-notification-styling-20261129`.

