# Batch 4 consolidated development (positions 96–136)

Base: verified production release 204e812992efbb974ca5940c3376de43500fee90. Development only; do not publish or merge until the complete Batch 4 gate is accepted. The supplied register still has unreconciled Batch 2/3 tracking, even though the respective releases were published. Existing production data, gameplay, membership, payment records and billing remain protected.

Initial implemented candidate:
- G01: persistent History in web and native Games navigation; browser regression updated to exercise Calendar → History and back.
- G02/G03: web compact date counts, agenda toggle, individual game links and scoped saved records; native agenda mode and saved player count. Calendar dates retain existing Brisbane semantics.
- G04: distinct labels in calendar, including cancelled in web; full cancelled action acceptance on all platforms remains outstanding.
- G05: exact cutoff countdown and resume/poll refresh in the actual web RSVP and native screens. Server-side write rules unchanged.
- G06: account-scoped queue position based on existing offered/waiting order, no held-seat claim, explicit expiry and readback; existing server authorization, mutation and schema unchanged.
- G07: confirmed RSVPs, unique reservations and assignments kept distinct; no fabricated physical attendance.

All 41 IDs remain open until their individual tests and the gate are evidenced. Existing functions must be reused and tested, not declared newly implemented. G08–G15, PL02/03/05/06/08/09/11/12/13/15, R01–R07/R09–R13, T11 and N13–N15 require remaining source review, implementation and/or verification in register order. Full host + guest journey, 200-game reconciliation, scoped exports, real sharing outcomes and web/native acceptance are mandatory. No release request, migration, production write, gameplay changes or paid services in this candidate.

Reporting and directory development tranche (pending checks): PL06 name/last recorded game/count/net ordering in both clients, unknown values sorted last; PL05 existing role/search preserved, clear order included. R01–R03 explicit rolling six calendar months, month/quarter/year/Australian financial year/custom inclusive Brisbane dates in web and native player results; R04 web accessible chart point selection, exact underlying session on player profile; R05 competition ranking ties; R06 signed average, win rate, break-even and best/worst on web (existing native metrics retained); R09/R10 show known affected session references and refresh without guessed amounts; R13 own reconciled web results CSV with exact scoped IDs, dates, signed AUD, blank unavailable amounts and spreadsheet formula protection. Native export and full permission-scoped report parity remain open. Existing reporting fetch strategy is unchanged; T11 and 200-game performance acceptance are outstanding.
