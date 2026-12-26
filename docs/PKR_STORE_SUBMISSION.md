# CL09 — PKR store submission preparation
Status: draft source package, NOT approved or submitted. PR #166 / tracker #170. Native purchasing and store transaction restoration are not implemented. Do not select a store billing model until actual platform classification and legal review have established that it is eligible.

## Prepared package
- native/store/listing.en-AU.json: draft Apple and Play metadata, Australian English, provisional app identity and support/privacy/deletion URLs. Full functionality is disclosed, including cash-game and settlement records and existing browser navigation. Pricing and app category/age rating are not asserted. Manual publication is required, not automatic release.
- native/store/privacy-inventory.json: nine source-derived data groups and relevant processing/retention review prompts. This is NOT the completed privacy or data safety form. Review actual SDKs, service providers, authentication, optional notifications, local network/device storage, security and retention per released platform. Do not answer no tracking/no collection/no sharing without evidence. Confirm encryption/export requirements and applicable iOS privacy manifests/required-reason APIs against the signed release and dependencies.
- native/store/reviewer-notes.md: candid feature/business model disclosure and reviewer access instructions. Provision real working fictional review accounts separately, with no production records. Short-lived transfer codes alone cannot provide persistent reviewer access. No credentials in Git.
- native/store/review-evidence.template.json: copy to a private evidence directory outside Git. Do not fill with fabricated approvals. Link actual platform determination, signed build, approved territories, reviewer access, device results, content rating, privacy/deletion, legal and publication decision.

## Validate before submitting
From native/:
    node scripts/check-store-submission.mjs --draft
    node scripts/check-store-submission.mjs --evidence /private/location/review.json
First command validates field lengths, app IDs, disclosures, public URL strings, privacy inventory and outputs SHA-256s. No live URL or provider verification. Second command also checks exact clean tracked source, platform/channel/app ID, build hash/reference, metadata hashes, separate evidence references, owner approval and actual PNG file hashes/dimensions inside the private evidence directory. This is a local operator check; EAS/console uploads are not invoked or technically blocked by it. It does not verify authenticity of approvals or binary signatures or recognise visual content. Review final console rules and signed build separately.

Capture genuine native screens from the exact reviewed build (not existing web demo artwork or fabricated renders). Use fictional accounts and records only. Capture group, schedule, cash records, tournament, player view, membership and privacy. Include phone and tablet coverage for the supported device classes. Record sourceSha, applicationId, buildSha256, platform, fictionalData=true, captureType=native_runtime, captureRef, deviceClass=phone/tablet, screen, relative PNG path, SHA-256, width and height. Do not alter captures to conceal monetary or browser features. Operator confirms current store-required sizes/counts and actual content before upload.

## External gates still required
- Platform-specific real-money functionality classification, approved legal scope, permitted payment model and verified age/geography controls. Google Play restrictions may apply to facilitation even without fund transfers. Apple 5.3 and 3.1 must be assessed on actual functionality. No hidden functionality, webview or alternate category to evade review. If required native billing is permitted, implement and accept before submission; if product is ineligible, do not submit.
- Owner's verified developer accounts, separate staging/production app identifiers, store signing and EAS project. No fees or uploads authorised by this batch.
- Confirm operator identity, monitored support/privacy contacts, actual published terms and legal links. Verify public deletion link and the operational erasure/retention process; request-only endpoint is insufficient. Review account sign-in requirements including any required equivalent login option on iOS. Resolve current SDK/build/target OS requirements when real store builds are available.
- Complete store app information, content/age rating, privacy/data safety, encryption/export, distribution territory decisions and actual reviewer access. Record signed build, physical-device results, screenshots and platform approval for each store independently. No real customer information in the reviewer environment.
- Review listing and actual build before submission; after store approval release manually only following explicit owner approval and prior commercial gates. Apple/Google can require further review or reject the app. Web-first remains independently conditional.

Official references reviewed 25 December 2026:
https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/
https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information
https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review/
https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/
https://developer.apple.com/app-store/review/guidelines/
https://support.google.com/googleplay/android-developer/answer/9859152
https://support.google.com/googleplay/android-developer/answer/9866151
https://support.google.com/googleplay/android-developer/answer/10787469
https://support.google.com/googleplay/android-developer/answer/13327111
https://support.google.com/googleplay/android-developer/answer/9877032
