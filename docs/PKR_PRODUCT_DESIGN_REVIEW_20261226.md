# PKR product design review — 26 December 2026

## Scope and decisions

Source-level review of all 32 page routes, shared shell, host/player workspaces, native navigation, visual tokens, artwork and user-facing content. This is not an authenticated browser screenshot audit or physical-device sign-off. Preserve existing data, entitlement rules, role permissions, settlement semantics, offline recovery, native functionality, OAuth verification and legal disclosures. Do not introduce new application functions or publish to production.

Direction: a restrained, premium poker management product rather than a promotional landing page inside the signed-in application.

- One primary purpose per screen; one prominent next action; secondary tools in relevant sections or disclosures.
- Functional page titles, concise explanatory copy only where it assists a decision, consistent verbs, actionable empty/error states. Distinguish scheduled, active, historical and settled records; never imply an unconfirmed transaction has completed.
- Use the existing ink/slate/paper palette (#0B0D14, #18243A, #F5F5EF) and citron accent (#C7FF3A) selectively. Retain semantic success, warning, loss and payment colours; not every green or red value is decorative. Neutral supporting text. Compact type hierarchy; 32–40 px principal headings, readable body text and 44 px minimum touch targets. Avoid decorative hero cuts, fake number stamps, redundant badges and repeated logo treatments.
- Flat PKR app wordmark: exact existing P/spade/K/R letterforms, citron and white, without gradient, swooshes or tagline. Use in signed-in navigation and the isolated design preview. Keep verified public brand, external icons and installed app icons unchanged; the brand guide records the distinction.
- One five-section navigation: Home, Games, Players, Results, Payments. Account and club selection are utilities. Preserve the integrated native navigation improvements. Player and host actions must reflect permission, and club changes must retain a valid area without cross-club data leakage.

## Route-by-route review

"Revised" means source changes in this branch, not deployed or visually accepted. "Protected" means reviewed at source level but not changed blindly: existing operation, disclosures, or external verification must be preserved. All relevant screens still require final rendered acceptance.

| Route | Purpose and assessment | Treatment |
|---|---|---|
| /dashboard | Next game, personal/club overview; duplicated banners and shortcuts competed with the main action | Revised hierarchy, role-aware copy and no-club state |
| /events/[id] | Game schedule, player roster and club operations; overlapping filters, stats and tools | Revised navigation, filters, primary Start Game, player headings and collapsible secondary tools |
| /games/[id] | Individual game overview, players and history | Revised headings and historic state description; preserve start/status |
| /games/[id]/rsvp | Attendance and seating | Revised title, instructions and role-specific actions |
| /games/[id]/lobby | Pre-game coordination and player records | Revised heading and content; preserve attendance/seat controls |
| /games/[id]/play | Live cash and tournament operations, hand and settlement state | Protected functional UI; dedicated tablet/phone visual and gameplay acceptance required |
| /games/[id]/analysis | Analyse recorded game | Revised action and explanation; do not imply guaranteed AI output |
| /games/[id]/share | Compatibility route for sharing | Revised opening message; preserve redirect |
| /games/[id]/tv | Tournament clock and display | Protected; verify distance readability and clock state |
| /games/live/[token] | Shared live view | Protected; verify link access, read-only state and mobile layout |
| /games/results/[token] | Shared results | Protected; verify privacy and saved result semantics |
| /schedule | Calendar and upcoming games | Revised heading, description and navigation |
| /results | Performance and historical records | Revised hierarchy, terminology, remove duplicate podium |
| /payments | Balances and settlement records | Revised dedicated financial workspace, neutral supporting text and actions |
| /insights | Historical/performance reporting | Revised report wording; keep separate from settlement actions |
| /account | Account, appearance and administration | Revised grouping and clear settings descriptions |
| /account/deletion | Deliberate account deletion | Protected; retain confirmation and deletion instructions |
| /install | Optional installation, account connection, notifications | Revised practical setup copy; retain all existing steps |
| /mobile-login | Sign in and restore access | Revised title; retain identity recovery |
| /invite/[token] | Club invitation | Protected; verify signed-out, signed-in, expired, already-member and wrong-club states |
| /phone-invite/[token] | Device invitation | Protected; preserve pairing and membership validation |
| /instant | Legacy entry redirect | Protected compatibility; preserve selected room |
| /design-review | Fictional design preview | Revised preview title, compact mark, filters and simulated host action; no real mutations |
| /brand | Brand assets and guidance | Revised distinction between application and external identity |
| / | Public acquisition and sign-in | Protected external brand and verified legal links; audit separately before public rollout |
| /pricing | Subscription plans and disclosures | Protected price, entitlement and checkout claims; no billing changes |
| /home-poker-game-tracker | Public feature information | Protected; check consistency against actual verified capabilities |
| /home-poker-settlement | Public settlement feature information | Protected; no unsupported payment claims |
| /poker-tournament-manager | Public tournament feature information | Protected; no unsupported gameplay claims |
| /support | Support and account assistance | Protected established contact and recovery instructions |
| /privacy | Verified privacy policy | Protected legal text |
| /terms | Verified terms | Protected legal text |
| /responsible-use | Responsible use information | Protected safety disclosures |

## Release acceptance

1. Exact-head source build, typecheck, branding and content assertions, responsive synthetic browser suites. Preserve existing regression tests, adjusting obsolete presentation expectations only where equivalent behavior is proven.
2. Review rendered light/dark Home, Games, Players, Results, Payments and Account, on narrow mobile, tablet and desktop; check overflow, clipping, touch targets, focus, contrast and long names or empty states.
3. Review real authorised host and player accounts on staging: upcoming/active/historical games, invitation and attendance, player profiles, reports and settlement states. Verify direct Start Game remains available and valid.
4. Test live cash and tournament screens, offline operation and recovery, device switching and share/TV views. Do not infer successful live gameplay from a static design preview.
5. Verify public pages, unchanged legal documents, verified sign-in branding, installed icon and commercial gates. Test native role navigation on actual iOS and Android devices.
6. Release only after exact-head checks and required protected review. Staging application currently remains unchanged; no production, financial data or subscription mutation in this branch.

## Limitations

This branch consolidates presentation and page copy in the signed-in experience while retaining operational components. It does not constitute a full rewrite of all CSS, an approved external rebrand, a live accessibility audit, or proof of pixel-perfect layout on all devices. The preview is fictional and must not be substituted for signed-in acceptance. The user has not yet approved the new app-only mark.
