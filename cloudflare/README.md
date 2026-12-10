# Cloudflare Free migration

This deployment serves the existing storefront and admin assets through a Worker,
and keeps products, photos, orders, sessions, and rate limits in one SQLite-backed
Durable Object. R2, D1, paid Workers, and a custom domain are not required.
Keep the account on Workers Free. Free quotas are shared with other applications
on the account; exceeding them interrupts service rather than purchasing capacity.
See https://developers.cloudflare.com/durable-objects/platform/pricing/.

## Deploy

1. Install Node 24+ and run `npm install`.
2. Run `npm test` and `npm run build:cloudflare`.
3. Sign in with `npx wrangler login`. Confirm the intended account and verify
   Workers Free in the Cloudflare dashboard before deploying.
4. Set `ADMIN_PASSWORD` with `npx wrangler secret put ADMIN_PASSWORD` (at least
   16 characters, preferably a password-manager-generated password). Never put
   it in wrangler.jsonc or Git. Default username: `admin`.
5. Run `npm run deploy:cloudflare`. Check the returned workers.dev URL, `/health`,
   `/api/store`, `/admin`, login, and a real photo upload before announcing launch.
6. Free storage remains persistent across Worker deployments. Keep the Durable
   Object name `chloe-store-v1`, class, and migration intact to retain its data.

The build adapts the original server routes to Fetch and SQLite. It fails if
expected route structure changes; review the adapter when changing server.mjs.
Order mutations and stock restoration run in synchronous SQLite transactions.
Uploaded photos stay private to the object and are served through /uploads paths.

## Local verification

Run `npx wrangler dev --port 8787 --var ADMIN_PASSWORD:test-password-only-24-characters`
in one terminal, then `npm run test:cloudflare` in another. The test refuses remote
hosts and creates disposable local products and orders. Never use its password
in a deployed service. Run against a fresh `--persist-to` directory for isolated tests.

## Existing Render data

Deploying this Worker does **not** copy the Render disk. Preserve that service
and disk until its store.db and uploads can be backed up and transferred.
Billing suspension prevents access through the normal live application.
Do not announce that old products/orders were migrated without checking a backup.
No public import endpoint is provided. A transfer must validate and import the
backup privately, retaining product IDs, photo paths and order request keys.

Do not delete the Render service or disk to stop charges until the owner has
reviewed backup status and explicitly approved deletion. A suspended service or
disk may still have billing obligations; check Render billing separately.
