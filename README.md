# Velvet Transfer

**Beautifully simple. Effortlessly shared.**

- **Live website:** https://velvet-transfer.hosted-api.workers.dev/
- **Download source:** https://github.com/Asif7Ahamad1/velvet-transfer/archive/refs/heads/main.zip
- v0.2.4: negotiated bulk direct streaming, large selection queue and file-level retry.
- v0.2.3: mobile large-batch saving and faster bounded transfer pipeline.
- v0.2.2: bounded direct ICE retry and privacy-preserving connection diagnostics. See [direct test report](docs/DIRECT_CONNECTION_TEST_REPORT.md).

Direct device-to-device file and text transfer, plus an optional encrypted Compatibility relay for restricted networks. Direct mode sends no file payload through Cloudflare; relay mode forwards ciphertext in memory only and never stores files or text. Neither mode requires R2 or D1.

## v0.2.4 — optimized large peer-to-peer transfers

- Automatic still selects Direct for large selections rather than sending file payloads through the cloud. Keep both devices on a reliable trusted network.
- Select up to 4,096 files; large selections are divided into up to 256 files per bounded manifest (fewer for long names). The sender can send the next group on the same verified connection; the receiver explicitly accepts each group. After 1,024 items, pair again for the remaining queue.
- Updated direct peers negotiate bounded 512 KiB source reads, a 2 MiB outstanding data window, 128 KiB cumulative acknowledgements, and a 3 MiB receive queue limit. Wire frame size remains 32 KiB plus the existing integrity header. Older clients and encrypted relay keep their existing window and acknowledgement behavior. Every frame and every final SHA-256 is checked.
- If the connection is interrupted, **Prepare remaining files only** uses the original current group and queued items in the still-open sender tab, skipping only files that the receiver explicitly confirmed saved. Create a new code and accept again. The partial file restarts; this is file-level retry, not byte-level or refresh resume. Save earlier verified receiver results before reconnecting.
- Optional **Keep screen awake during transfer** uses the browser's supported wake-lock API while the transfer tab is visible. Turn it off to conserve battery; keep tabs visible and devices powered during long transfers. A wake lock cannot guarantee background execution or network connectivity.
- The 20 GiB selection/offset regression, 2 GiB real-disk simulation, local SCTP/DTLS direct tests, and controlled pacing benchmark are documented in [bulk transfer test report](docs/BULK_TRANSFER_TEST_REPORT.md). Physical phone speed, browser quota and a full 20 GiB physical transfer remain unverified.

## v0.2.3 — large mobile transfers and save location

Automatic still chooses Direct for a large batch. On the receiving device:

1. Choose **Where should your files be saved?**
2. On browsers with native file/folder pickers, select a folder or file; verified files are finalized directly there.
3. On mobile browsers without a picker, **Downloads — one file at a time** stages only the current file in the browser's local storage. After each file is verified, tap **Save to device**, wait for the browser download to finish, then tap **Saved — continue** and confirm. The temporary copy is removed before the sender advances. The browser controls the actual download folder; enable its download-location prompt if available.
4. If enough temporary storage is available, **Downloads — receive all files first** avoids pausing between files.

The rolling path needs storage for the largest individual file (plus room for final downloaded files), not a second temporary copy of the whole batch. The site's estimated storage is not guaranteed free disk space. An individual file larger than available browser quota still needs a supported native disk picker or more space. No cloud storage, TURN, or relay quotas were changed.

The direct send window is bounded at 512 KiB, waits are woken by acknowledgements/low-buffer events, disk writes are coalesced into up to 256 KiB, file writers are opened lazily, and the 3D scene stops rendering while files are transferring. Per-chunk and final SHA-256 verification and explicit approval remain. See [mobile transfer test report](docs/MOBILE_TRANSFER_TEST_REPORT.md).

## v0.2.2 — direct connection improvements

Direct sends descriptions before queued ICE candidates. If the first peer path fails, the sender tries a single fresh WebRTC peer connection using a bounded gathering interval before sending the new SDP. Both devices compare a fresh DTLS verification code before any file data. No TURN or relay quota increase. Diagnostic details contain candidate categories, ICE states and error counts only, never network addresses or credentials. A direct path still cannot be guaranteed on a network or browser that blocks peer connections; the site does not override Brave privacy settings.

## v0.2.1 — automatic compatibility and reusable connections

Automatic mode selects encrypted compatibility relay for eligible small batches (8 MiB / 32 items across a connection), otherwise Direct. Explicit Direct and Compatibility choices remain. The sender can choose **Send more files** after verification; every subsequent batch requires receiver approval and retains previous verified results. **End connection** closes the existing session. Direct mode cannot guarantee browser/network reachability; compatibility does not need WebRTC. The existing shared 64 MiB daily wire cap is unchanged, no paid TURN and no cloud file storage. The receiver memory allowance is cumulative for a connection; choose local disk for larger transfers. Operator completion statistics count sessions' first reported outcome, not every batch.

## Quick start on Windows
1. Install the official Node.js 24 LTS (64-bit) from https://nodejs.org/ if needed.
2. Extract the project ZIP and open its VelvetTransfer folder.
3. Double-click `START_LOCAL.cmd`. Or run:
   ```powershell
   npm ci
   npm run build
   npm run preview
   ```
4. Open http://127.0.0.1:8787/ in Chrome or Edge. Open a second browser window. Select files or add text in the first, choose Automatic, Direct or Compatibility relay, create a code, enter code in the second. Compare displayed verification code on both, sender clicks Codes match, receiver accepts and chooses save destination.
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
No fixed file-size cap on the direct disk-streaming path, but available disk space, browser support/quota, transfer stability, battery and browser session duration limit practical sizes. Text input limited to 256 KiB; use a text file for larger text. Up to 4,096 items in a local selection, 256 per bounded manifest and 1,024 per verified connection before pairing again. On iOS/Safari or other browsers without disk pickers, local OPFS may be available, subject to quota; browser-memory fallback has a 64 MiB aggregate file limit to protect devices. OPFS items must be explicitly saved; rolling mode releases each verified temporary copy only after the user confirms its download finished. Large-file mobile tests require real hardware. Save only files you expect; transferred files are not antivirus-scanned and should not be run just because a hash matches.

If devices are on restrictive networks, STUN-only may not establish a direct connection. Try the same Wi-Fi or choose Compatibility relay for small transfers. TURN is disabled to avoid paid bandwidth. Both devices need to stay awake and connected. Files are not available for later offline retrieval; there is no persistent cloud mode. Separate local temporary receiver copies may remain until deleted. Closing the tab during a transfer may create a partial local file or leave temporary storage; use browser storage settings to clear it.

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

## Compatibility relay (v0.2.0)
Choose on sender when direct fails. Encrypted ECDH P-256 and AES-GCM, both peers compare verification codes. Up to 8 MiB and 32 items per transfer, 10 MiB wire / 1,200 binary messages per room, 64 MiB daily shared ciphertext budget and 8,192 daily binary messages. No stored files. Paid TURN remains off. Tests: node tests/relay_e2e.mjs against the local emulator; set VELVET_TEST_MODE=relay for the included browser E2E.

## Large-file verification
See [the measured file-size test report](docs/LARGE_FILE_TEST_REPORT.md) for 3 actual encrypted relay tests, 2 large direct RTC-to-disk success cases and the 256 MiB test timeout.
