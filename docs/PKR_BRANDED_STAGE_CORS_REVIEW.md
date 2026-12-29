# Branded staging CORS integration correction

Source review after Google branding approval identified a real integration mismatch: the branded wrapper selects the exact frontend for each API hostname, but the shared CORS middleware retained the legacy Cloudflare pilot, Vercel preview and localhost exceptions. The branded deployment's hosted checks reject the other pair. Synthetic hosted test fixtures did not exercise actual Worker middleware for that negative case.

The validated stage wrapper passes its explicit branded flag into the existing application, which applies exact paired CORS only in branded staging mode. Legacy staging mode and production behaviour are unchanged. Actual Worker tests verify both pairs' allowed origin, other pair, preview, localhost, production and untrusted origins on both preflight and anonymous route. The public hosted probe independently tests those cases. No secret, billing, production, domain or database change.

Do not approve the previous protected deployment run 51756363113. It is awaiting review for the earlier release. The correction needs successful regression CI, integration via PR, and fresh exact-head checks and request. Do not reuse the older package or bypass approval. Preserve the existing live staging baseline and verify provider state before a replacement request. 
