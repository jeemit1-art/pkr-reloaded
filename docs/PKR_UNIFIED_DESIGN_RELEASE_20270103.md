# PKR unified invitation-led design — 3 January 2027

Owner-approved visual direction: navy canvas and cards, Inter typography, lime primary actions, raised navy secondary actions, consistent spacing and status/financial semantics. Retain active gameplay unchanged.

## Consolidated scope
- Home and My Clubs: reusable responsive cards, separated next session/tasks, exact AUD amounts to cents, current-club indicator, visible primary and secondary actions. Both dashboard and Club tools use the same presentation. Legacy home uses identical card markup; native implements an equivalent reusable component.
- Games, Players, Results, Payments, Account, Club tools and secondary views: scoped shared typography, controls, field labels, inputs, navigation/action styles, notices, panels, dialogs and tool choices. Preserve existing responsive geometry and existing business actions. Access/sign-in, invitations and guest routes share the production palette; the QR retains its white quiet zone for reliable scanning.
- Native: shared non-game Panel and Action styles aligned to the web contract; existing reference palette/font and protected active-game provider retained.
- No data model, API, auth, payment, notification, account entitlement, or gameplay logic change.

## Evidence and acceptance
The existing cross-club reconciliation and authorisation checks remain. Tests now assert individual visible exact-cent amounts, two actions, colour, no card overflow and retained navigation across browser roles/viewports. Existing production candidate checks assert shared palette and primary actions on Games/Players/Results/Payments; native parity test checks the shared card and protected gameplay scope. Existing browser/device and native checks remain required. No claim of completed authenticated live or physical-device review before those tests occur.

## Release
One protected main PR and exact frontend-only production candidate; no separate staging deployment, API republish, migration or database change. Existing API version and bindings and routes must remain identical. Roll back only this verified frontend version if post-publication checks fail. Native app distribution and physical devices require separate acceptance. Do not merge unrelated work during this release.
