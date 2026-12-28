# PKR clean-room workspace
Independent Next application, based on the owner-provided PKR-Power-Play-Workspace-Preview(1).html (SHA-256 53b8aa2f94144f04ee909fad75d34607293646a7b92d97646779936302125771). The old frontend, native application and Worker are intentionally untouched. This is an incremental clean-room implementation, NOT the approved whole-app replacement or a deployment.

## Architecture
- Standalone root layout and exactly one new stylesheet. Original preview tokens, shell, responsive breakpoints, component measurements and Home ordering; no old CSS, theme compilers or UI imports. Local Inter and brand assets are shared assets, not styles.
- Only explicit domain dependencies: existing API/session contract, game status helpers and verified read-only room settlement loader. No copied backend or fake runtime records. CI uses synthetic, blocked-network read-only fixtures.
- Initial real-data Home, primary shell, club selection, Games lists, directory, results, account and appearance. Payments now has the approved personal/club scopes, Outstanding, Confirmations, History, Reconciliation, summary, search, status/direction filters and read-only record details. Totals use only persisted validated transfers, exclude legacy status and are withheld for incomplete evidence. Existing authorised payment mutations/reminders and other write workflows retain clearly identified staging links until their controllers and financial checks have been ported.
- New package is local/review-only, not connected to existing staging publisher. New-origin login/PWA session migration, all mutation flows, authenticated ledger verification, complete game hub, invitations, profile details, real mobile/native parity and all original functionality remain required before cutover.
- Active gameplay and its original presentation are unchanged. Handoff links do not constitute migration; final routing must retain gameplay URL/session behaviour exactly.
- API origin restricted to loopback or existing staging API, no production target. No runtime sample records or silent fake actions. Do not copy credentials between origins.

## Run
From frontend-clean, npm ci, npm test, npm run build. CI tests the actual rendered application with an isolated fixture and retains screenshots. Visual parity is not certified by source token assertions alone; compare every screen against the approved HTML before requesting a protected release.
