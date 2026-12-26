# PKR editorial redesign — screenshot-driven correction

Owner screenshot after c92c72a shows boxed slate Games heading, duplicate actions, empty upcoming section above an available live session, expanded archival data, and outlined navigation. Prior review tested old design expectations and was not visual acceptance.

This source batch replaces both old Games compositions with one actual layout: unboxed header, inline section tabs, one schedule action, live sessions listed first, compact upcoming rows and separate History view. Attendance metrics are mounted only on request; saved records and their detail dialogs remain available. Existing role checks, guarded StartGameButton, scheduling, sharing, seat management, cancel/delete confirmation, reporting and archive callbacks remain. No game state, API, database, payment, native, public logo or production mutation.

New isolated first cascade layer owns the new layout and signed-in chrome (muted green, warm charcoal/paper, no bright bordered tiles). The main Games page no longer uses old casino-ticket or hero DOM. This is a meaningful first screen and shell redesign, not completion of every workspace. Existing historical/browser presentation contracts referring to old layout must be reconciled with real rendered testing; do not bypass gates. Need actual screenshots on desktop/phone, light/dark, host/player, plus full regression before staging. Remaining pages and live game presentation require their own deliberate layout work after proving this direction.

## Cross-workspace batch

Host and player Home now use compact page headings, one game summary row, flat record links and a simple shortcut list without the repeated branded pass. Players and Results have functional unboxed headings and real counters. Payments and Account replace promotional banners and outer bordered panels with open sections and dividers while retaining every existing financial and settings operation. New original, upright vector PKR wordmark and matching proposed icon use sage and ivory. The icon is a candidate only; no manifest/store or externally verified brand has changed. All changes are source-level and require exact rendered and functional acceptance. Existing detailed dashboard and live game controls are retained.


## Build-colour regression

Run 51903153790: gameplay, smart-host and dashboard-overflow passed; five visual shards failed. Actual output proves the exclusive appearance compiler was converting `--ed-*` values into older blue/green semantic roles. Keep the editorial stylesheet on the existing explicit canonical paint path; declare its important-layer order, preserve the native root/body status-bar contract, pair dark shell colours with legible foregrounds, and set the directory count to mode-aware ink. Retain all safe-area, contrast, role, financial and gameplay tests. Add a compiler byte-preservation regression and actual rendered canvas/title/tab/CTA assertions. Fix the nested browser locator for the new header. No release or data change.


## Shared-style corrections

Run 51904121190 verified the intended Games palette and all 12 new Games checks. Five of eight browser shards passed, including broad viewport, installed-header, gameplay and hosting checks. Remaining failures shared four causes: RSVP tap width, outdated 1600px Home cap, light-mode duplicate muted text override and the full-dashboard payment test requiring an opaque white box despite the flat surface. Consolidate canonical legacy muted colour for remaining sections, remove Home width cap, enforce 44px RSVP touch targets, make flat payment surface explicit and verify its actual painted light ancestor with the existing contrast and record assertions. No changes to game operations or financial calculations.


## Selected Players tab — last failed regression group

Run 51906843300 completed with seven of eight shards green, 110/110 responsive layouts, 32/32 standings, 12/12 game archive and all 12 editorial Games scenarios. Only tab-contrast failed: four dark-mode Players cases rendered the correct selected text but a blue-grey underline (65,87,121) instead of the selected accent. The first editorial paint layer now owns the selected directory and role-filter underline, using the existing mode-aware accent. The actual browser test also requires a solid underline at least 2px thick. Run tab-contrast first in its shard for faster feedback, retaining every suite and the aggregate gate. No gameplay, data, API, production or billing changes.
