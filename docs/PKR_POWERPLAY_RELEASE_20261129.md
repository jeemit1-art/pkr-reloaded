# PKR Power Play identity release – 29 November 2026

## Approved identity
- **P:** citron-lime with negative-space spade.
- **K:** silver-white (dark outline on light surfaces).
- **R:** electric-blue; blue upper-motion arc and coral lower swish.
- **Tagline:** The Night Is On.
- **Installed PWA icon:** matching spade P in a navy square with citron perimeter; do not use a full small-screen tagline.

## Surface coverage
- Header/navigation/player cards/results and sharing: existing canonical `pkr-night-*.svg` URLs are replaced with the approved Power Play SVGs so no legacy placements are missed.
- Brand kit and light/dark wordmarks, website and social assets: Power Play aliases are provided.
- iPhone, Android and desktop PWA: new versioned `pkr-powerplay-icon-v3-*.png`, Apple metadata, Android maskable icon, website/favicon routes.
- Notification tests and active service-worker notification artwork: versioned Power Play v3 icon; existing monochrome Android badge retained for reliable OS rendering.
- Previous V1/V2 files are retained as compatibility assets for older installs.

## Constraints
- No change to poker game, buy-ins, funds, payment ledger, membership, subscriptions or Cloudflare Worker routes.
- PWA updates appear through the existing release flow. Home Screen icons of already-installed iPhones/Androids may be cached by the OS; users may need to remove and re-add a synced installation after confirming login recovery.
- Cloudflare D1 notification history, category settings and quiet hours were merged previously but remain gated until remote migration and `PKR_NOTIFICATION_CENTRE_V1` activation. This branding release does not imply those functions are activated.
- All other concurrent `main` changes are preserved through a normal GitHub PR merge without a force-push.

## Verification
- Next.js production build and brand/notification tests, including PWA manifest, favicon and versioned icon names.
- Visual proof: transparent full wordmark, standalone spade P, centred 192px/512px PWA icon, 512px maskable safe-area version and light-background wordmark.
- Confirm Vercel deploy target and exact commit, plus new icon and manifest URLs.
- Rollback branch `milestone/pkr-pre-powerplay-20261129`.

