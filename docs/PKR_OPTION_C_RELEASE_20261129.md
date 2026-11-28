# PKR — Option C branding release (29 November 2026)

## Production assets
- Full logo: `/brand/pkr-night-logo.svg` for dark surfaces, `/brand/pkr-night-logo-light.svg` for light surfaces.
- Compact symbol: `/brand/pkr-night-mark.svg` for navigation, player passes, small browser icons and sharing.
- Installed PWA: versioned `/brand/pkr-option-c-icon-v1-192.png` and `-512.png` (any); `/brand/pkr-option-c-maskable-v1-512.png` (Android adaptive mask).
- Apple: versioned `/brand/pkr-option-c-icon-v1-180.png` for metadata and `/apple-icon` dynamically generated from the matching SVG.
- Legacy PNG routes `/icon-192.png`, `/icon-512.png`, `/apple-touch-icon.png` regenerated at build; notifications still have compatible icon paths.
- Browser favicon uses the simplified symbol. The full brand appears on marketing, results sharing, light/dark identity, and social cover artwork.

## Release behaviour
- No backend, game, settlement, membership or push-subscription changes.
- Built-in PKR version checker advertises new release and allows safe user-initiated refresh. No auto reload while playing a live game or with pending unsynced actions.
- Home-screen shortcut imagery is cached by iOS/Android. Replacing site files cannot guarantee the existing launcher icon changes in-place. New installs use Option C. Installed users whose icon remains stale may need to remove and re-add the shortcut **after** confirming synced game changes and account recovery.

## Validation
- Run `npm run build` with the brand and existing release tests.
- Verify fresh manifest and generated PNG paths; validate icon sizes and Android maskable safe-zone.
- Review screenshots on 320/390/430px and desktop in light/dark mode, and test the update checker.
- Confirm Vercel production deployment and website status; do not claim an already-installed icon has changed until checked on device.

