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
