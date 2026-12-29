# Native security remediation candidate — 29 December 2026

The protected staging release stopped at its required native audit. A newly
reported high-severity node-forge finding affects the committed 1.4.5 lock.
The upstream advisory identifies 1.5.0 as the patched version:
https://github.com/digitalbazaar/forge/releases/tag/v1.5.0

This isolated candidate resolves official registry metadata for exactly 1.5.0,
checks that all existing dependency ranges allow the same-major upgrade,
rejects new transitive dependencies, and changes just one lock record. Direct
dependencies and Expo version remain unchanged. The original reviewed lock
and native tests must pass first. The candidate must pass a clean install,
SDK/type checks, the unchanged audit threshold and both unsigned bundles
before any lock promotion. Preserve the exact artifact and independent
review/signing hold. No deployment, real account, credentials or runtime
gameplay changes. Existing moderate minimatch findings remain a separate
review item; do not downgrade Expo or use audit fix --force.
