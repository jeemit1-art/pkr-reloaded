# Native picker integration candidate — not release-approved

This source overlay is deliberately outside the native app's active TypeScript
tree until its Expo dependency lock has been independently reviewed. It is
applied only inside the read-only candidate workflow. The existing lock,
review manifest, normal native build workflow and gameplay modules are
untouched.

- Single system-library photo selection; no camera, microphone or broad
  media access. Local square crop at 128/96 px, JPEG output under 48,000
  characters, private draft preview and existing verified profile save.
- Single local CSV file selection; 500 KB maximum, UTF-8 and original CSV
  validation, exact current manager access before and after selection.
  No upload, automatic import or automatic archive persistence.
- Cleanup of picker-generated private cache copies only. External/original
  files are never deleted. Cancellations leave existing drafts unchanged.
- Candidate workflow derives compatible versions from installed Expo SDK,
  generates an isolated lock, checks registry integrity and exact lock
  reconstruction, runs native tests, typecheck, audit, config and both
  unsigned platform exports. No signing, deployment, or repository write
  permission. Review the candidate lock artifact and complete new native
  binary/device permission acceptance before promoting.

Official Expo API references:
https://docs.expo.dev/versions/latest/sdk/imagepicker/
https://docs.expo.dev/versions/latest/sdk/imagemanipulator/
https://docs.expo.dev/versions/latest/sdk/document-picker/
https://docs.expo.dev/versions/latest/sdk/filesystem/
