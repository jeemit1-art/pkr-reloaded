# PKR Reloaded — isolated staging

> Commercial release control (25 December 2026): historical setup/deploy commands below are not current release authority. Direct npm deployment commands now stop; developer DB migration shortcuts are local-only. Use protected exact-source workflows and `docs/PKR_COMMERCIAL_RELEASE.md`. Do not reinitialise existing D1 or connect automatic unguarded Worker deployments.

## Dedicated resources

| Component | Stage | Status |
| --- | --- | --- |
| Cloudflare D1 | `pkr-reloaded-db-staging`, ID `03577857-fc94-49ed-bd1b-5cd658aa0978` | Initialized — 20 expected application tables confirmed 2026-10-24 |
| Cloudflare KV | `pkr-reloaded-kv-staging`, ID `9e86adbcfb5d4817a32dfd4482d3dbf9` | Owner supplied |
| Cloudflare Worker | `pkr-reloaded-worker-staging` | GitHub-connected staging-only deployments; GitHub Actions tests and HTTP smoke checks |
| Vercel frontend | `https://pkr-reloaded-git-codex-pkr-product-b49f4c-jeemit1-arts-projects.vercel.app` | Preview deployed; OAuth login and isolated synthetic game/settlement verified |

The existing frontend project is hosted on **Vercel**, confirmed via GitHub deployment status. Vercel automatically creates preview builds on this draft PR. The preview URL above is a branch alias, not a production domain.

## Required before testing the preview

1. The Vercel branch Preview has been configured and verified. Keep the following **Preview** variables scoped to branch `codex/pkr-production-protection-20261024`:
   - `NEXT_PUBLIC_PKR_ENV` = `staging`
   - `NEXT_PUBLIC_API_URL` = `https://pkr-reloaded-worker-staging.jeemit1.workers.dev`
2. Any change to Preview variables requires a new Preview build. The Vercel preview deliberately fails closed if its staging variables are missing or point at production. These variables must **not** replace the production values.
3. Confirm Cloudflare's D1 and KV resource IDs and names match the supplied values.
4. **Database ready:** The isolated staging D1 schema was initialized and its 20 expected application tables were confirmed on 2026-10-24. Automated tests statically compile 222 literal route SQL statements against the dedicated staging schema. The database now has synthetic test records; do **not** rerun initialization or copy production financial/player data.
5. Cloudflare Builds is connected to the staging Worker and tracks branch `codex/pkr-production-protection-20261024` as that Worker's deployment branch. Its build must run `npm ci && npm run check:staging && npm run typecheck && npm test` and its deploy command must be `npm run deploy:staging`. A commit to this branch may deploy **only** `pkr-reloaded-worker-staging`, not the production Worker; it does not run migrations. Do not run the default `npm run deploy`.
6. Staging Google OAuth login has been tested successfully. The public `GOOGLE_CLIENT_ID` is tracked in `wrangler.staging.toml`; keep `GOOGLE_CLIENT_SECRET` and `JWT_SECRET` as Cloudflare **runtime secrets for the staging Worker only**, never in source control. Its authorised redirect URI is `https://pkr-reloaded-worker-staging.jeemit1.workers.dev/auth/callback`. Do not reuse production secrets or paste secrets into GitHub/chat.
7. Verified: Worker `GET /health` reports `environment: "staging"`; user signed in, created a test table and game, seated three fictional players, entered $60 of buy-ins and $60 of cash-outs, settled Alex → Charlie $10, saved results, and confirmed persistence after browser refresh. Tournaments and hand-tracking still require targeted tests after code changes.
8. The staging Worker has no cron trigger, disables outbound push notifications, blocks Stripe checkout/portal/webhooks, and blocks paid AI calls. The production runtime is unchanged unless code is separately merged and deployed with approval.


## Staging D1 schema — initialization already completed

**STOP: Staging D1 was initialized and now contains synthetic test data. Do not run the initialization commands below again.** These instructions are retained as historic setup/recovery reference. Never use `worker/schema.sql`, `npm run db:migrate`, or the production database name.

The isolated staging Worker is healthy and GitHub Actions now compile 222 literal route SQL statements against `worker/staging.schema.sql`. This is an in-memory static compatibility test, **not** a completed D1 remote initialization.

1. In **Cloudflare Dashboard → D1 SQL Database**, select exactly **`pkr-reloaded-db-staging`** (ID `03577857-fc94-49ed-bd1b-5cd658aa0978`). In the SQL console run:

   ```sql
   SELECT name FROM sqlite_master
    WHERE type = 'table'
      AND name NOT LIKE 'sqlite_%'
      AND name NOT LIKE '_cf_%'
    ORDER BY name;
   ```

   **Stop if there are already application tables.** This import is only for an empty staging D1; no destructive reset is allowed.

2. From a local checkout of this **staging branch**, inside the `worker` directory, authenticate to Cloudflare with `npx wrangler login` if needed and run:

   ```sh
   npm ci
   npm run check:staging
   npx wrangler d1 execute pkr-reloaded-db-staging --config wrangler.staging.toml --remote --file ./staging.schema.sql
   ```

   Verify the Wrangler prompt identifies database `pkr-reloaded-db-staging` and ID `03577857-fc94-49ed-bd1b-5cd658aa0978` before accepting. **Cancel** if it displays any other name or ID. This is a remote operation that writes only staging schema; no production data is copied.

3. Use that staging D1 SQL console again to confirm the expected tables:

   ```sql
   SELECT COUNT(*) AS app_tables FROM sqlite_master
    WHERE type = 'table'
      AND name IN ('users','events','event_members','event_players','games',
        'game_rsvps','game_players','push_subscriptions','settlements',
        'settlement_transfers','paid_carryover','leaderboard',
        'hands','hand_actions','hand_results','hand_analyses',
        'tournament_state','tournament_levels','tournament_rebuys',
        'tournament_eliminations');
   ```

   Expected `app_tables = 20`. Never import real player or financial data into staging.

Cloudflare D1 automatically enforces foreign keys, so the staging schema intentionally omits the `PRAGMA foreign_keys` statement (which cannot be changed inside a D1 transaction).

## Cloudflare Git deployment safeguards

- The **staging Worker** uses the draft Git branch as its own Cloudflare production branch. This does **not** mean the PKR production Worker or the GitHub `main` branch is being deployed.
- The Cloudflare dashboard Worker must be named `pkr-reloaded-worker-staging`. The alternate `wrangler.staging.toml` config explicitly names the staging Worker and binds separate D1/KV IDs.
- **Do not accept or merge a Cloudflare auto-generated name-change PR that rewrites `worker/wrangler.toml`**. That default file belongs to the original production Worker; only `wrangler.staging.toml` should be used to deploy staging.
- The first build can be triggered with a documentation-only commit on the staging branch. Inspect **Deployments → Build History** for the result and check `GET /health` returns `environment: "staging"`.
- Staging D1 and staging-only OAuth/JWT are configured, with a successful synthetic-game smoke test. Keep all additional testing synthetic: no real money, real player contacts, production data imports, or live billing.

## Production protection

- This PR only updates source code on a development branch; it does not perform Cloudflare migrations, database exports, backend deployments or changes to `mypkr.app`.
- Vercel independently builds branch previews; they do **not** automatically become production releases. Do not use or share preview URLs until they are correctly pointed at staging.
- For a future production release, first independently back up D1, test an isolated deployment, verify financial reconciliations, and explicitly approve promotion.
- Cloudflare account IDs and D1/KV resource IDs are identifiers, not authentication secrets; real API keys, JWT keys and OAuth secrets must remain private.

References:
https://developers.cloudflare.com/workers/wrangler/configuration/
https://developers.cloudflare.com/d1/reference/migrations/
https://vercel.com/docs/environment-variables
