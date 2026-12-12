# Pending Floot implementation — Google sign-in
Floot refused the attempted batch at version 1797050675144 because the free daily action quota was exhausted. This manifest preserves the actual pending edits and synthetic tests outside Floot. It is NOT applied, tested in Floot, or published.

## Apply once quota is available
1. Read current project version and the four named files together (do not repeatedly list/read). Verify the project is the owner's PKR Mobile Pilot, and every replacement anchor matches exactly once; resolve any conflict rather than overwrite newer work.
2. Run prepare.mjs with a JSON map of current file contents and the manifest; it emits a single apply_patch request body. Submit via Floot's apply_patch with the actual current version. All addOrReplace files are intentional.
3. Typecheck and run the original three test suites plus pkrGoogleLiveBridge.spec.tsx together; inspect failures without weakening checks. Verify login UI and cookie handling on the actual published address. Direct Google remains disabled until Worker PR #169 is deployed and explicitly configured for that exact address, after isolated migration and acceptance.
4. First publish must use Floot's owner publish form; get the resulting actual URL. No native builds, purchases, authentication database duplication, live game writes or identity merges.
5. Remaining feature gates: real authorised host/member acceptance, live-write allowlist with reviewed revisions, game lifecycle and settlement finalisation, tournament/hand editing, invitation/share and notification parity, offline/device testing, native store requirements.

Keep all personal and access credentials out of source. The files are authored integration code and fictional tests only; no production data was copied.
