# Same-origin branded staging review

The actual clean workspace is built as a separate static client document at
`/pkr-review/index.html` only within the existing credential-free branded
Cloudflare build. It uses the same approved stylesheet, local Inter font and
real API-backed components, with the existing staging origin storage and
`https://api-staging.mypkr.app`. This is not a demonstration-data application.
The normal application, existing sign-in/callback/guest links, active gameplay
and original PWA stay in place. The review entry is noindex, rejects unexpected
origins or callback query values and does not register or replace a service
worker. Sensitive billing, deletion and device push enrolment are deliberately
kept outside this review entry. Normal authorised staging club/game/record
controls still work through the existing staging backend; do not use production
records. Browser tests intercept every API request and use fictional accounts.

The build uses the already reviewed frontend Vite/React dependency graph and
appends only a separate public asset namespace. Existing Worker config,
provider credentials, production resources, deployment controls and original
routes are unchanged. Actual compiled Worker browser verification is required
before a protected release request. The review URL becomes available only
after the protected staging publication succeeds. The full default workspace
switch, live Google return migration, PWA migration, device acceptance and
commercial launch remain separate acceptance gates.

### Consolidated staging reference acceptance
The compact staging marker no longer consumes content height. The branded build now applies a reversible dashboard handoff after existing authentication, only on the exact HTTPS staging origin and only for an ordinary online dashboard with verified membership in an active club. Original OAuth redemption remains first; pending plan intents, other query/hash journeys, legacy escape, no-club state, offline and every other route retain the existing application. Existing PWA manifest ID, start URL and scope remain unchanged; its next ordinary online launch opens the redesigned workspace. The review page links the same manifest and never installs a second service worker. Explicit legacy access is `/dashboard?workspace=legacy`. A virtual-staging-origin browser test uses local compiled assets and blocked fictional API traffic, not a production or real club login. This is source and synthetic browser acceptance, not physical-device or authenticated live acceptance.

## V2 annotated design review (staging only)

After protected publication and signing in, open `https://staging.mypkr.app/pkr-review/index.html?review=1`. The optional read-only review strip and amber outlines identify updated regions across Home, Games, Players, Results, Payments and Account. Hide review markers removes only the review flag and keeps the active screen, identity and club. The normal `/dashboard` or `/pkr-review/index.html` has no annotation markup. The staging entry alone imports the markers; production entry and existing gameplay remain unchanged. No API calls, writes, credentials or storage are introduced by the review layer. Only one literal `review=1` is allowed; other unexpected queries still fail closed. Existing authenticated and physical-device review gates remain mandatory.
