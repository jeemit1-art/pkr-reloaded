# CL06 — commercial legal and privacy acceptance register
Candidate policy version: 2026-12-25-v1. Status: draft / NOT APPROVED. PR #166, tracker #170.
The candidate web terms and privacy pages are not legal advice or evidence of approval. Do not set the approval flags merely because builds pass.

## Mandatory approval records before new paid web subscriptions
- [ ] Identify the legal seller (entity name, ABN where relevant), verified support/privacy contacts and privacy complaint owner. Confirm GST status, taxable supply/customer scope, payment terms, cancellation, price disclosures, refund process and non-excludable ACL guarantees.
- [ ] Obtain Australian legal advice on the actual in-person private game record-keeping, invitation, hand tracking, buy-in, cash-out, settlement and tournament functions, including applicable Commonwealth and state/territory law; define permitted jurisdictions and operating restrictions. Do not assume record-only architecture establishes legal eligibility. No online wagers, custody or payment of player funds. Do not change or conceal features to mislead reviewers.
- [ ] Approve an adult-use policy, proportionate age/eligibility verification and enforcement, geography controls and responsible-use support. The current checkout declaration is self-attestation only, not verified age or physical location; it does not enforce an age gate for existing users or invited players. Resolve actual age and jurisdiction controls before launch.
- [ ] Confirm applicability of Privacy Act and APPs, complete privacy impact and provider/data-flow assessment (D1/KV, backups, local/offline/native storage, Google, Vercel, Cloudflare, Stripe, notification systems, manual WhatsApp sharing if used); confirm overseas locations, purposes, access/correction/complaints and actual retention periods. Confirm appropriate authority for host-entered player/contact information. No blanket claim of Australian-only storage.
- [ ] Prove complete deletion process on independently restored/staging records, including account access revocation, cancellation or provider review, lawful minimal retention, anonymisation where appropriate, backup handling and user notification. No automatic destructive cascade into shared settlement records. Request-only API is not store-compliant completed deletion by itself.
- [ ] Written Stripe approval for disclosed PKR activity, PKR-specific merchant/sandbox and genuine payment acceptance. Complete CL01–CL05 gates.
- [ ] Record reviewed policy content and exact source/version, qualified reviewer, evidence and approval date. Publish operator identity and verified contact details and remove or revise draft-specific language in the reviewed version before enabling. Update version if content changes. Frontend build uses NEXT_PUBLIC_PKR_LEGAL_APPROVED_VERSION, NEXT_PUBLIC_PKR_LEGAL_OPERATOR, NEXT_PUBLIC_PKR_PRIVACY_EMAIL and NEXT_PUBLIC_PKR_SUPPORT_EMAIL. Worker requires PKR_LEGAL_APPROVED_VERSION matching its compiled policy version, PKR_LEGAL_WEB_SCOPE_APPROVED=1 and PKR_PRIVACY_OPERATIONS_APPROVED=1, in addition to the prior merchant/financial/checkout gates. Frontend UI also rejects missing/mismatched public legal configuration and the server version. Verify frontend and Worker match; this is not proof of actual contact ownership or legal approval. Flags are operator attestations, not proof of legal compliance. Never enable them without approval.
- [ ] For a new checkout, require explicit current version, adult declaration, lawful-use declaration and recurring-payment acceptance. Store version and declaration markers in Stripe Checkout and subscription metadata; the provider creation record supplies session time, not an independently verified age or consent timestamp. No DOB or identity documents collected by this mechanism. Prior unreviewed open checkout links require reconciliation; never replace a session based on policy version alone. Existing subscription recovery/cancellation, player access and privacy routes remain available without new consent.

## Native store decision — blocking CL07/CL09
- Apple review guidelines 5.3 require vetting of gaming/gambling obligations and impose conditions for real-money gaming. Obtain a classification for the actual PKR app; do not claim approval. Account deletion guidance requires actual removal of account and associated data except necessary legal retention.
- Google Play generally disallows non-eligible apps enabling/facilitating real-money participation and examples include managing stakes/winnings/deposits or calls to participate in monetary-prize tournaments. Its gambling-ad section also restricts companion functionality. PKR's buy-in, settlement and tournament functions present a material review risk even without money movement. Obtain written classification/eligibility before deciding native payment architecture, signing or submission; no assumption that ordinary in-app billing is permitted. Google requires in-app and external deletion initiation and actual data deletion. No circumvention via inaccurate labels, webviews or hidden features.
- Decide web-first commercial release only if separately lawful, host/provider permitted and accepted; native release remains blocked pending actual Apple/Google determination. No paid developer membership or hosting/merchant changes in this batch.

## Operator deletion discovery (read-only)
On a private independently restored SQLite database, run:
    python3 worker/scripts/plan-account-deletion.py --restored-sqlite /path/to/restored.sqlite --request-id <verified-active-request-id>
This emits counts and schema names only, no account values; enforces SQLite read-only mode and query_only, refuses closed requests, and identifies declared user FKs plus conventional references. Counts overlap. Indirect references/embedded values, other stores and providers require manual review. No changes to account, sessions, subscription, records or deletion status. Use with the existing deletion release gate, not as an automated erasure tool. Complete actual operator workflow and retention decisions before launch.

## Official references reviewed 25 December 2026
- https://developer.apple.com/app-store/review/guidelines/ (5.3 and 5.1.1)
- https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/
- https://support.google.com/googleplay/android-developer/answer/9877032
- https://support.google.com/googleplay/android-developer/answer/13327111
- https://support.google.com/googleplay/android-developer/answer/10144311
- https://www.acma.gov.au/protect-yourself-illegal-gambling-operators
- https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/small-business
- https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information
- https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-11-app-11-security-of-personal-information
- https://www.gamblinghelponline.org.au/immediate-help
- https://www.accc.gov.au/business/pricing/price-displays
- https://stripe.com/au/legal/restricted-businesses
