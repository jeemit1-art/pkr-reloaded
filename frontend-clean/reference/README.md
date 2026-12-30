# Approved visual source and exact-source contract
Owner-provided PKR-Power-Play-Workspace-Preview(1).html SHA-256:
53b8aa2f94144f04ee909fad75d34607293646a7b92d97646779936302125771

The original style element is retained losslessly as approved-style.css.gz.b64.
Uncompressed style bytes SHA-256:
0510af7374b176c003d8f5f0f68e88d321d05e63c4dbcfa9b82711660b4d7def

Every dev/build/test regenerates app/workspace.css from that exact source plus
the explicit runtime-adaptations.css. The preview's original selectors remain
unmodified, including its reduced-motion rule. The app does not mount the
preview toolbar, phone frame, mock records or sample-save interactions.
Runtime adaptations: full viewport height without preview toolbar; local Inter
font asset; actual links and account photographs; accessible focus; native
dialog instead of the example overlay; unavailable-chart/record states; calendar
multi-event cells; long names; narrow-width controls and actual checkbox sizing. No historical styles or
theme compilers are imported. The original preview data must never become real
account data. Structural and computed-style checks are not pixel equality:
authenticated screenshot review and native parity are mandatory before release.

## Acceptance scope
Home: hero, attention, summary, two record lists and invitation inbox.
Games: overview metrics, calendar, invitations, history, hosting tools and the reference five-tab game hub, including verified RSVP policy edits.
Players: Directory, Invitations, Approvals, player details.
Results: Overview, Standings, Game records; period selector, summary and chart.
Payments: personal/club scope, tabs, verified summaries, filters, reconciliation, authorised individual confirmations and host status corrections.
Account: seven reference areas, desktop settings index, responsive settings panel, saved host dashboard preference, alert categories and quiet hours.
Existing action handoffs, incomplete data and chart limitations are disclosed
in the application. This batch is not a complete functional migration.

Scheduling uses the reference .dialog, .dialog-head, .dialog-body, .form and .field structure. Real sessions require a Brisbane date/time and venue (the backend has no separate game title). Operational settings, explicit review and saved-record verification are required adaptations. Existing scoped template storage and revision-protected cloud sync use the shared parser. The approved stylesheet bytes remain unchanged.

Unified invitations, account/phone approval decisions and invitation register reuse reference panels, form controls and status rows without importing old UI. Invitation scope and host-only restrictions use the existing API. Account-bound attendance uses reference two-column choices, buttons and seat selection; no name-only identity assumptions. Legacy invitation recovery, QR, acceptance and guest-only entry remain explicit secure handoffs until migrated.

Private invitation entry and guest-only game views use the same reference panel/form classes in a standalone access layout; original HTML did not specify the public signed-out flow. Local SVG QR rendering uses the existing QR encoder, with a white quiet zone for scan contrast. Signed-in invitation acceptance and guest-specific attendance use existing authorised APIs. New device enrolment, Google sign-in, account switching and phone recovery explicitly remain on approved staging entry routes until auth/origin cutover. No token transfer between origins is added.

Results and player profiles now render the original reference metrics, chart, standings and record rows from reconciled saved game data, not illustrative values. Season is explicitly defined as the current Brisbane calendar month plus the five preceding months, consistent with the previous six-month reporting window (the HTML had no actual season definition). Exact server player references and integer cents are reconciled before showing totals. Missing recorded buy-ins are never inferred from current rates; ambiguous or incomplete identity evidence withholds performance/ranking. Individual financial details and payment records are restricted to the owner or authorised managers. Payment ownership never follows historical aliases.

Room profile controls use the existing Access tab, reference panel, avatar, field and button styles. A host-only historical administration panel is an operational extension of Players Directory rather than a new navigation section. Member profile changes use the server's expected_updated_at concurrency guard; phone privacy and host notes remain permission-bound. Link/undo and name-based archive/restore are deliberately distinct from membership removal. Links cannot use a current member as duplicate source in this UI; saved historical results, account IDs and transfers are never rewritten. Native photo resizing uses the existing allowed image formats and dimensions.

Hosting Tools now opens all six reference tiles inside the new workspace. Physical chip inventory uses reference fields/panels and a small responsive denomination grid; practice is an explicitly fictional, local-only walkthrough. Historical CSV review and official import use reference forms/rows, original validation, explicit member mapping and server preview hashes. Device storage is scoped and never silently overwritten; cloud chip writes use revision guards. These operational forms extend the preview where the original HTML only described the tools. The original CSS input remains unchanged.

Payments now adds advanced Brisbane date/exact-account filters, private CSV export, bulk corrections, private reminder previews, opt-in settlement notification controls and strict saved-amount/transfer reconciliation within the existing single-column ledger. Operations retain reference panels and form styles. Exports omit bearer links and phone numbers; WhatsApp drafts are single-recipient, rechecked and manually sent. Automated reminder preferences use the existing server endpoints and staging cron suppression. Cross-game bulk updates are not represented as an atomic transaction. No canonical CSS, backend or gameplay changes.

Account now embeds the verified club-specific profile editor, saved entitlement, current installation security, explicit transfer-code generation, account deletion request register and existing personal invitation inbox. Identity/email are read-only because the existing account API does not support changing canonical identity. The isolated /mobile-login route redeems only existing server-issued private codes, rechecks the account, never copies an existing token from another origin, and refuses to overwrite a saved session. Same-origin return paths are restricted to the dashboard or known private entry routes. Google and phone-device recovery, provider billing completion and native/PWA notification delivery retain existing authorised routes until cutover. Referrer policy is no-referrer. No canonical CSS changes.

Pre-game management adds schedule detail editing, physical seat assignment/removal, arrival and custom response choices and host waitlist review using reference panels, fields, metrics and rows. The pre-game seat view is not the gameplay table. Exact account selection, explicit review and fresh saved-data checks block occupied/reserved seats, duplicate names, financial-history removal and changes to already-used RSVP meanings. Start, game passwords, cancellation and guest identity linking deliberately retain the existing protected controls. Generic edit and RSVP APIs have no atomic expected-version precondition, so client rechecks cannot eliminate all races; these remain integration acceptance items. The original CSS and gameplay runtime are unchanged.

Notifications now opens a reference-style in-app modal from the header bell, with verified account-wide unread count, club filtering and saved read/archive actions. Destination mapping is deliberately limited to authorised in-workspace records; no raw target, token URL or automatic live-table entry. Device readiness is an explicit diagnostic and never installs or replaces a service worker. Push enrolment and delivery remain integration tasks.

Original personal phone links now open a clean /phone-invite/[token] entry route using the existing server preview, request-approval and complete-approval endpoints. The browser retains only the private claim or an uncertain-request marker; no automatic repeated submission or completion. Existing credentials block recovery from replacing an account. Successful completion rechecks the signed-in account and club membership. Google callback still requires same-origin staging cutover; no alternate OAuth endpoint or arbitrary redirect has been introduced.

The review PWA uses existing committed PNG icon assets, a distinct review manifest ID, root start URL, explicit installation screen and dedicated worker. No existing worker is replaced, no private records are cached, and no gameplay/API routes are intercepted. Offline root/install/login navigation shows a generic connection-required message. A push notification, if delivered to this worker, contains only generic text and opens a separate authorised inbox. Actual subscription enrolment and physical-device delivery remain acceptance gates; staging server test push is disabled.

Review push permission and connection controls extend the reference Account panels. They are separate from saved inbox preferences; enabling one account/club on the isolated review worker requires explicit consent and exact server readback. No automatic enrolment, original-worker replacement or private push payload storage.

Google sign-in uses the existing reference entry frame and original account verification before continuing to the dashboard or private invitation. Explicit return-origin configuration is required; direct OAuth is disabled by default outside the local verification fixture. No changes to approved styles or original authentication server.

Canonical standalone artwork extracted from the approved HTML (normalised generated SVG IDs/embedding attributes only): `public/brand.svg` SHA256 `6ea2a5fcfb8053da16da28c9f65b84008918f39c3a76b24c4c7dcdd6e0eccbe4`; `public/reference-table.svg` SHA256 `5f2cfa1e33db27dd94fbbaffd7d17b6ed39d50a480456800e3c8fa2317e8f393`. Native generates separate raster assets from these same files; platform rasterisation/font differences still require rendered acceptance. The supplied HTML and immutable stylesheet remain unchanged.

### First rendered acceptance review (28 December 2026)
Downloaded and verified the successful web screenshot artifact from run 52232678150 (artifact 18024362765, ZIP SHA-256 be5506779ca0d76663405558c63606edd8a292cda9e5192862b592613dc50914). Rendered the owner-supplied HTML locally with its preview toolbar/frame decoration removed, and generated 24 paired screen comparisons at 390, 768 and 1440 pixels. Initial visible differences: selected mobile nav had desktop background, payment/period segmented controls did not stretch, and table art was missing from some captured desktop pages because it was an asynchronously loaded image. Corrected the source: immutable hash-checked table SVG embedded synchronously, reference navigation/segment layout and compact Home button wrapping. Browser regression now explicitly checks those geometry/artwork contracts and collects dark/light primary screen evidence across 320, 360, 390, 768, 1024 and 1440px for host/member fixtures. Fixture record differences, deliberate additional safe controls and missing financial evidence are not design failures. Actual after-change visual acceptance and device acceptance remain open; no pixel-perfect claim.


Mobile dialog containment: the runtime adapter constrains native top-layer dialogs to the visible viewport and device safe areas, using the workspace visualViewport resize/scroll events at normal zoom. Dialog headers remain outside the independently scrollable body; the transfer details now use the same body structure. This applies to the clean workspace only; the legacy payment dialog uses its existing shared overlay with the card centred inside it. No approved stylesheet, table artwork, gameplay, settlement logic or financial data changes. Production fixture acceptance must exercise real dialog controls in both browser engines and both roles; physical device acceptance remains separate.

Safari orientation regression: mobile and scheduler dialogs use explicit start-edge positioning, fixed visible height bounds and a separately scrolling body. The browser test checks the original viewport again after landscape, short-height and tablet transitions, including header containment after scrolling. The credential-free production-workspace rehearsal now participates in the responsive-browser PR gate when clean workspace files change.
