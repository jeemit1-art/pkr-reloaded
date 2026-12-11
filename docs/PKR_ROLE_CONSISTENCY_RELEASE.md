# PKR role consistency release gate
This frontend-only release extends the existing member table fix. It uses the existing authorised game, tournament, invitation and results APIs; no Worker or database deployment is required.

- Lobby and scoreboard use one saved game-detail snapshot. Recorded buy-in cents are not the number of buy-ins. Preserve saved net amounts and distinguish confirmed zero cash-outs from unrecorded ones. Where an old record lacks a buy-in total, a club-default reconstruction is labelled an estimate and never used to infer a net result.
- Tournament display uses the current authenticated API, saved paused elapsed time and a responsive blind structure. No writes or automatic level changes from TV. Failed reads freeze the last confirmed estimate.
- Shared results retain verified payer/recipient and host controls. After a payment update, read the actual saved status instead of fabricating a paid timestamp. Failed reads label old data and disable settlement edits and reminders.
- Both invitation methods use the approved compact wordmark and shared entry styling; existing host approvals and recovery paths remain in force.
- Polling is foreground-aware, non-overlapping and backs off. Explicit membership denial removes displayed private records. The same role-specific regression workflow verifies 9/13-player tables, member/host lobby, tournament authentication, paused time, outage/recovery, access rejection, shared results, invitation entry and responsive viewports using fictional data only.
- Do not mark as deployed until all exact-head required checks pass, the production branch contains this commit and Vercel serves the reviewed build at mypkr.app.
