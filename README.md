# Velvet Transfer

**Beautifully simple. Effortlessly shared.**

- **Live website:** https://velvet-transfer.hosted-api.workers.dev/
- **Download source:** https://github.com/Asif7Ahamad1/velvet-transfer/archive/refs/heads/main.zip
- First release candidate: physical-device WebRTC transfer validation is pending; see docs/TEST_REPORT.md.

Direct device-to-device file and text transfer. No files, images, messages or text are uploaded to a server or stored in R2. Cloudflare Workers and one SQLite Durable Object exchange short-lived pairing and WebRTC signaling metadata only. No Cloudflare R2 or D1 binding is required for this direct-only release.

## Quick start on Windows
1. Install the official Node.js 24 LTS (64-bit) from https://nodejs.org/ if needed.
2. Extract the project ZIP and open its VelvetTransfer folder.
3. Double-click `START_LOCAL.cmd`. Or run:
   ```powershell
   npm ci
   npm run build
   npm run preview
   ```
4. Open http://127.0.0.1:8787/ in Chrome or Edge. Open a second browser window. Select files or add text in the first, create a code, enter code in the second. Compare displayed verification code on both, sender clicks Codes match, receiver accepts and chooses save destination.
5. Localhost is for testing on one device. For phone-to-laptop use a trusted HTTPS deployment. The local server is not intended for exposure to the public internet.

## Main functions
- Files, multiple files, supported directory selection (folder contents are flattened with safe filenames), text, QR and six-character pairing.
- Explicit sender approval before file list, explicit receiver acceptance before data; compare the verification code out of band.
- Real progress by bytes written and acknowledged, average speed, elapsed, ETA; 32 KiB chunks, small bounded outstanding window, per-chunk and incremental final SHA-256.
- Direct-to-disk via File System Access picker where supported, local temporary OPFS saving otherwise, explicit 64 MiB memory fallback, text copy. The sender does not read the whole file into memory. File names are sanitized, never interpreted as HTML.
- Pause/resume while connected, cancellation, retry new room on disconnection. No refresh-resume. Never describes a disconnect as success.
- Responsive wine-red/gold interface, real procedural Three.js hero, adaptive pixel ratio and reduced-motion fallback.
- Private operator dashboard: aggregated session counts and client-reported transfer outcomes; reported numbers are not validated billing metrics. No cloud payload storage.
- STUN default; optional Cloudflare TURN configuration, disabled by default because relay traffic can cost money. Neither mode stores file contents in the app's cloud.

## Important limitations
No fixed file-size cap on the direct disk-streaming path, but available disk space, browser support/quota, transfer stability, battery and browser session duration limit practical sizes. Text input limited to 256 KiB; use a text file for larger text. Up to 256 items with a bounded metadata list. On iOS/Safari or other browsers without disk pickers, local OPFS may be available, subject to quota; browser-memory fallback has a 64 MiB aggregate file limit to protect devices. OPFS items must be explicitly saved and optionally deleted from browser-local storage. Large-file mobile tests require real hardware. Save only files you expect; transferred files are not antivirus-scanned and should not be run just because a hash matches.

If devices are on restrictive networks, STUN-only may not establish a direct connection. Try the same Wi-Fi or configure TURN after reviewing cost. Both devices need to stay awake and connected. Files are not available for later offline retrieval; there is no persistent cloud mode. Separate local temporary receiver copies may remain until deleted. Closing the tab during a transfer may create a partial local file or leave temporary storage; use browser storage settings to clear it.

## Source map
- `src/main.jsx`: UI, pairing, text, receiver, admin
- `src/transfer.mjs`: real WebRTC session, chunk pacing, save paths
- `src/protocol.mjs`: validation, framing, SHA-256, verification code
- `src/scene.jsx`: lazy Three.js device scene
- `worker/index.mjs`: Worker, SQLite DO, rate limits, role authentication, expiration and optional TURN credentials
- `worker/security.mjs`: token and signaling validation
- `wrangler.jsonc`: deployable Worker and static assets configuration
- `tests/`: unit and real local integration/browser tests
- `docs/DEPLOYMENT.md`, `docs/SECURITY.md`, `docs/TEST_REPORT.md`: configuration, safety and evidence

### Automated checks
Run `npm test` for the protocol and bounded test-transport tests. For integration, install Python packages playwright and websockets in a separate test environment, then install Playwright Chromium (`python -m playwright install chromium`). In one terminal run `npm run build && npm run preview` (or `npm run preview:emulator` if Wrangler cannot start locally), in another run `python tests/signaling_e2e.py` and `python tests/browser_e2e.py`. The browser test uses two real browser contexts, generated test data only, and compares the saved file hash. For the emulator's synthetic admin verification only, set VELVET_TEST_ADMIN_TOKEN to local-synthetic-test-token; never use a production secret in tests. Standard browser test does not disable the browser sandbox.
