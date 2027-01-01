# Batch 3 — legacy route and device acceptance checklist

Candidate PR #321, register UI11–UI16, PAY16, PL14, A08–A09. This is an acceptance matrix, not a declaration that each case passed. Use fictional staging records; never submit an actual privacy deletion or financial mutation on production. Retain screenshot, role, exact build, device/browser, action, saved record IDs, before/after and outcome. All protected release checks must pass on the exact candidate. Previous approved gameplay visuals and original controls remain unchanged.

| Existing entry or surface | Expected destination / access | Remaining independent verification |
|---|---|---|
| Game share (payments/settlements/results) | Exact authorised saved game, role-specific ledger or saved game detail | Host, co-host, member, unknown/foreign game and return to same club |
| Game lobby, RSVP and one-game access | Existing exact RSVP, arrival options, waitlist, account proof; earlier lobby retained for compatibility | Legacy and current RSVP, deadline, blocked access, keyboard and retry |
| Game analysis, historical results and original game detail | Original route and saved records; no alternate game substituted | Back into selected club; native equivalent result context; older links |
| Player directory, profile, invitations, approvals and phone recovery | Exact club and permitted player; retained search/expanded player where verified; no bearer information in return ticket | Host/member/co-host, historic request, revoked permission, account switch |
| Notification inbox and legacy alert targets | Authorised existing account/club/game; no automatic seat/payment update | Real approved device receipt and exact target; denied permission and expired invite |
| Payments, ledger, record details, corrections, group sharing | Original saved figures; scoped record and review; Cancel makes no change | 320/390 narrow, 768/1024 tablets and short visual viewport; keyboard and screen reader; financial fixtures |
| Account and shared layout | Saved club, separate unsaved preview, role restrictions; device-local settings separate | Preview/cancel, change Club A, confirm member view and Club B unchanged; font scaling |
| Legacy QR, phone invitation, mobile login, install | Original token/approved-device recovery; no duplicate account | Valid, expired and revoked invitation, recovery on original device; back navigation |
| Account deletion/privacy | Explicit verified status, no submission on failed read, no claim of completed deletion | Synthetic staging only; cancel/failed read/lost acknowledgement; personal scope |
| Active gameplay, live scores, tournament display, offline recovery | Original presentation, behaviour, state and controls | Original screenshots and game regression; no changes permitted |

## Device and accessibility gate

- iPhone Safari and installed PWA; native iPhone; Android Chrome, PWA and native; iPad and Android tablet (portrait, landscape and split view). Physical devices are not simulated by a successful build. Test reduced keyboard height, safe areas, tab focus, screen-reader order, 200% browser text or platform accessibility font size, both themes and long names/amounts.
- Review payment, scheduler, invitation, notification, account, club and player dialogs independently; include record drawer, sharing sheet, confirmation, recovery and errors. Save/cancel reachable; focus restored; background doesn't scroll; no accidental writes.
- Compare each non-gameplay screen with approved V5 reference and record differences. Legacy screens retained until parity independently verified; no broad redirection or removal of approved existing functionality. Live table and offline tests must remain identical.
- An unverified or unavailable state is not a pass. Record each failed/blocked case and repeat affected full regression. No deployment, credential or database changes to obtain a pass.
