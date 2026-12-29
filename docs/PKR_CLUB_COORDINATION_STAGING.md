# Private club coordination — isolated candidate
Source only; no live changes.
- Approved active members can view host/co-host plain-text announcements. Hosts can publish and withdraw. No public share or automatic push.
- Members set or clear their own standard/vegetarian/no-meal choice for a future scheduled/lobby game. Managers see aggregate counts only; small groups can still permit inference. No allergy management, ordering, payment or RSVP changes.
- Additive migration 20261229_club_coordination.sql. Membership removal cascades meal choices; game deletion cascades meal choices; club deletion cascades both tables. Withdrawn announcements are retained. Review deletion/retention handling before production.
- Requires PKR_ENV=staging and PKR_CLUB_COORDINATION_V1=1; no flag activation in this candidate.
- Before staging activation: exact CI, staging backup/restore and repeatable migration evidence, protected coordinated API and frontend publication, explicit flag activation, authenticated host/member acceptance. Do not use the frontend-only publisher for API changes.
