# PKR non-gameplay Power Play refinement

Owner direction, 28 December 2026: retain the approved Power Play identity and existing functionality; refine the whole signed-in app, never the live gameplay design or controls. PWA session recovery and visual refinement are one candidate.

- Home and Games: calm felt/slate feature, no diagonal paint, contained decorative art, readable information and full touch actions.
- Home: four real record actions retained, shared Command Centre/Live Poker ordering unchanged, more legible action rows and compact invitation inbox. Account links to the actual inbox. Guest acceptance, scopes and invitation API remain unchanged.
- Players, player profile, Results, Payments, Account, scheduling, Game Hub and invitations: scoped consistent typography, panel treatment, focus and mobile form sizes. Preserve existing controllers, links, financial actions and permissions.
- Native: corresponding Home, Games, Results/Payments/Players workspace, Account and invitation presentation; no changes to the live engine, offline clock, table, worker, schema or global theme.
- Verification: canonical CSS survives the compiler; new selectors exclude all three live surfaces; mobile session recovery, responsive shell, five-page and reference browser suites, Cloudflare runtime, native test/typecheck and unsigned iOS and Android bundles. Actual screenshot review and physical-device testing remain separate. No staging publication until this exact candidate passes. The frontend-only rollout must not repeat the completed invitation migration.

## Narrow mobile correction

Review of the actual 390px installed dashboard screenshot showed the attention cards retaining three tablet grid tracks and overlapping copy. Set an explicit single track below 800px, constrain icon/copy/chevron within each full-width action, allow long labels to wrap, and constrain header and feature actions at 320px. Browser tests require the full row width, readable copy, non-overlapping bounds, and no page overflow in both appearance modes. Every visual suite now runs even if an earlier suite fails.
