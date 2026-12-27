# Deploy on your own Cloudflare account

The project uses direct WebRTC by default and a bounded encrypted WebSocket Compatibility fallback. It has no R2 bucket, no D1 file table, and no persistent file upload or cloud download endpoint. Your existing 5 GB of storage is not consumed by user payloads. A small amount of separate Durable Object storage is used for room authentication, rate limits and aggregate counts. Use a new Worker, not an existing MediNest or ShopLedger deployment.

## Before publishing
1. In Cloudflare dashboard, confirm Workers Free is active and that SQLite Durable Objects are included. Use the existing account only with permission. Keep optional TURN off unless you accept relay traffic costs.
2. Choose your Worker name and the exact intended HTTPS hostname, for example `velvet-transfer.<your-subdomain>.workers.dev`. Change name in wrangler.jsonc if needed.
3. Create a **Turnstile Free** widget for that exact hostname in Cloudflare Turnstile. Save its site key (public) and secret key (private).
4. Add these public values to `vars` in wrangler.jsonc: `APP_HOST` (hostname only, no scheme), `TURNSTILE_SITE_KEY`, `REQUIRE_CAPTCHA: "true"`, and keep `ENABLE_TURN: "false"`.
5. Generate two independent 32-byte random secrets locally:
   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
   One is RATE_SALT; one is ADMIN_TOKEN. Store them in a password manager, not source code or GitHub.
6. Run `npx wrangler login` and sign in yourself. Run `npx wrangler secret put RATE_SALT`, `npx wrangler secret put TURNSTILE_SECRET`, and `npx wrangler secret put ADMIN_TOKEN`. Paste each corresponding secret when prompted. Do not commit .dev.vars/.env.
7. `npm ci`, `npm test`, `npm run build`, `npx wrangler deploy --dry-run`, then `npm run deploy`. The deploy step creates/updates this Worker and its SQLite DO migration. Check printed URL and configured host match.
8. Visit HTTPS hostname, test CAPTCHA and direct transfer using two physical devices. Production pairing endpoints fail closed if intended host, >=32-character rate salt, site key and secret are not configured. Localhost is allowed without CAPTCHA.
9. In Cloudflare set account alerts/limits; monitor Workers/DO request counts and rate limits. Optional free-zone edge rate rules provide another layer. For operator metrics open Operator dashboard and provide ADMIN_TOKEN. Use HTTPS, never share token. Rotate secrets as needed.

## Costs (checked 27 Dec 2026)
- Workers Free provides 100,000 requests per day, with additional CPU/request limits; DO Free has separate request/storage limits. Source: https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/durable-objects/platform/pricing/
- Direct payload bytes do not pass through Worker. Compatibility mode forwards encrypted frames in memory and is strictly limited per room (8 MiB payload, 10 MiB wire, 1,200 messages) and per UTC day (64 MiB wire and 8,192 messages), then stops. Neither mode stores files in R2. Request limits still apply to pairing, signaling, admin and cleanup.
- STUN at stun.cloudflare.com is free. Cloudflare Realtime TURN relays DTLS-encrypted payloads for restrictive networks: published pricing $0.05/GB of relay outbound after shared 1,000 GB free allowance, subject to plan and future changes. Never enable it without monitoring. See https://developers.cloudflare.com/realtime/turn/faq/
- Configure optional TURN using `ENABLE_TURN: "true"`, public/server var TURN_KEY_ID and secret TURN_KEY_TOKEN (TURN key secret, not account master credential); backend generates expiring credentials only for authenticated room members. Limit retries and monitor TURN spend. If no TURN, users may need same Wi-Fi; no guaranteed cross-network connectivity. A user who has obtained temporary relay credentials can use bandwidth during TTL; app limits issuance, not total relay usage. To guarantee no relay charges, leave TURN off.
- Turnstile Free: https://developers.cloudflare.com/turnstile/plans/
- No subscription to ChatGPT is needed to run your own deployed source. Cloudflare usage is separate; do not promise perpetual free hosting.

## Browser test matrix (manual)
Try Chrome/Edge on Windows↔Android on same hotspot, Android↔iPhone Safari, macOS↔Windows, separate Wi-Fi/mobile data, large (>1 GB) file and multi-file save, receiver disk full/decline, pause/cancel, network interruption, QR from mobile, CAPTCHA failure/replay, wrong/expired codes. Record both file SHA-256s. Before public production, independently review security and real-device compatibility.
