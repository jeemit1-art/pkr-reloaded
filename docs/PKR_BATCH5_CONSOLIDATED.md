# Batch 5 — Native parity, offline recovery and devices
Development-only continuation authorised by Jimmy on 1 January 2027: postpone deployment and continue with the next batch. Base: frozen Batch 4 PR #332, c717a458a4f45356677efde8ebdf3e49b6687ca8. Batch 4 principal Worker and browser suites passed, broader exact-head CI and hosted/physical acceptance remained outstanding at this handoff. Preserve PR #332 and separate protected staging release PR #333; no merge, staging request, activation, deployment or production changes authorised here. Batch 5 is cumulative over the frozen application, not the staging publisher branch. Do not mark prior gates accepted merely because development moved ahead.

## M04 (137) — source-based handoff matrix
Reviewed original native App, NativeWorkspace, HostWorkspace, native API, NativeClubExperience, NativeInvitations, PrivacyWorkspace and principal native planning/reporting components. This is a source review, not physical iOS/Android acceptance. CI inventory test lists explicit external handoff sites across all native source files. Any additional discovered site requires a role and return-path review.

| Action | Web/PWA | iOS source / Android source | Roles and remaining gap |
|---|---|---|---|
| Scheduling, saved templates, chip inventory, practice, structures | Games hosting tools | Existing HostWorkspace, NativePlanningTools and NativeAdvancedTournamentTools | Host/co-host; native navigation added in Batch 4; verify equivalent outputs on devices |
| Saved game integrity and payment review | Payments reconciliation | V5ClubPayments and NativePaymentGameReview; original amounts reconciled | Host/co-host; personal scope stays limited to member; existing controls retained |
| Club payment CSV | Filtered CSV download | Before this commit: host browser-only shortcut; after: review and export native CSV | Host/co-host with verified club access; file handoff physically unverified |
| Personal payment CSV | Filtered personal records | Before: no payment file action; after: scoped native CSV | Member only own records; filter selection and cancellation verified by tests when run |
| Personal results CSV, calendar | Existing download | Batch 4 native file export helper | Existing identity and game checks; physical file/import acceptance open |
| Advanced host settings | Web console | Native host tools now explicit in App; browser-only exception console retained | Host/co-host; exceptional reopened/imported audited corrections not expanded here |
| Full active game console | Existing table | Explicit HostWorkspace web console | Host/co-host, independent website authentication; no gameplay changes (GP items test only) |
| Legacy openGamePlanning and ClubWorkspace all-section helper | Web planning | Retained legacy helpers; normal current tabs use native controls | Source inventory, confirm any remaining reachable fallback |
| Google sign-in/linking | OAuth | System browser then native return | Intended provider boundary; no token appended to ordinary web links; physical return/recovery open |
| WhatsApp/email/invitation sharing | External client / share | Native explicit external share | User-initiated draft only; delivery not inferred |
| Legal, support, installation, original billing help | Public web/mail | Native links intentionally external | Public information or independently authenticated website; no new purchase or provider change |
| Native file export | Download | Android selected folder; iOS share sheet | Verify file content and permission at handoff, actual import/saving on device open |

## M05 (138) — implemented development increment
Native payment export for both scopes uses existing authorised ledger, fresh account/club/manager verification, exact comparison of all filtered saved rows including revision and names, explicit preview and repeat check before file handoff. Distinguishes incomplete history from matching saved-list coverage; no credential, results token, phone or unrelated personal transfers in file. Reuses installed file-system helper and OS share, no dependency upgrade or server write. Native host panel now links to existing hosting tools and club payments directly. Exception web console is clearly labelled; no live gameplay view or logic changed. Synthetic tests added; CI and actual file handling remain pending. Independent dependency review M10 is not satisfied by this change.

## Remaining fixed positions 139–162 (not accepted)
139 M10 independent exact native lockfile/picker review; 140 M11 actual permissions; 141 M06 upgrade and interrupted recovery; 142 M07 installed web update deferral; 143 M08 native/PWA delivery; 144 N10 closed-app receipt; 145 N11 multi-club notifications; 146 I11 external links; 147 M09 orientation/keyboard.
148–159 GP01–GP12 are test-only: long sessions, power loss, mid-hand restoration, internet loss, offline registration, conflicting edits, emergency replacement, three-device convergence, separate clocks, duplicate financial actions, offline reconciliation, interruptions. Record real recovery evidence and cent-exact results; no gameplay changes authorised.
160 M01 physical iPhone; 161 M02 physical Android; 162 M03 physical tablets. Independent review, actual device receipts and three-device recovery journal are blockers to final acceptance, not development estimates. No physical acceptance or live notification tests claimed.
