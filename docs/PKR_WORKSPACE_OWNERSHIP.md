# PKR information architecture — 26 December 2026

Owner confirms protected Start Game update works. Actual staging frontend 7974940d9fa1be6da8fd42d08173e63e3ce6ba11, API af69285b30697fdc3ed796d087d277914e616792, production unchanged. API health confirms revisions, stacks, hands/antes/stages, offline guests, late-registration policy, settlement v2, historical import, financial actor audit, notification centre, phone members and club planning/extras. Paid checkout/native push held. Source features are not proof of physical-device acceptance.

| Area | Owns | Avoid |
| --- | --- | --- |
| Home | Current/next game, alerts, small action summary and club selection | Repeated full RSVP details and settlements |
| Games | Upcoming/live/complete, start/resume, RSVP/sharing/calendar, session history and collapsed host tools | Repeated navigation/counts, permanent archive charts |
| Players | Directory, profiles, invites, approvals | Rankings and settlements |
| Results | Standings, history, analytics and detailed reports | Repeated podium/history actions |
| Payments | Outstanding, payment records, ledger, reminders and balances | Performance/game trend charts in payment ledger |
| Account | Identity, subscription, appearance, notifications and devices | Club selection retains the area |

Use existing brand palette and components. Remove duplicate Games hero filters and secondary links, fold game administration/history and host planning into labelled disclosure, retain direct Start Game, name pages by function, route detailed analytics away from Payments while retaining access from Results. Preserve alternative Home dashboards, record drilldowns, existing financial operations and invitation planning. Native PR #172's four-file navigation improvements are carried forward after exact byte comparison of each existing modified native file with its original base; native source integration only. No gameplay engine, API, D1, billing, DNS or production changes. Requires exact-head web/native CI, responsive screenshot review, protected stage update, actual host/player and physical-device acceptance. First cross-workspace structural correction, not full visual acceptance of every subpage.
