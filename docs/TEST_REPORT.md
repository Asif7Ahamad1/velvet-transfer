# Verification — 27 December 2026

## Passed
- npm ci/install with exact dependency lock; npm test: 16 passed, 0 failed.
- Protocol tests: safe filename, large safe-integer size, zero bytes, malformed metadata and frame limits, chunk integrity, final SHA-256, verification code, strong tokens, strict signal types and exact origins.
- Transfer session tests: production send/receive protocol on a bounded in-memory test transport; generated 3 MiB+7 byte file, empty file and UTF-8 text verified; blocked unaccepted data, out-of-order chunks and bad final digest; refused excessive receiver memory mode. This exercises real protocol code, not a real RTC connection.
- Cloudflare Wrangler production build dry run (no deployment), compiled Worker, SQLite DO and assets.
- Actual Miniflare SQLite DO and real WebSocket tests: cross-origin blocked, QR invitation checked, duplicate join rejected, role token isolation, offer/answer relayed, file payload rejected, operator access denied for wrong token.
- npm audit: zero known reported vulnerabilities in dependency tree at the time of check. Scans are not a guarantee.
- Chromium 158 with Playwright: displayed actual frontend in two contexts (desktop/mobile-sized), created direct pairing code, receiver joined, sender and receiver exchanged real SDP offers and answers to stable signaling state.

## Blocked / remaining
The cloud system denies network-interface discovery for Wrangler's normal local dev command. A real local Miniflare emulator was used for integration instead. Chromium gathered **zero usable ICE candidates on both contexts**, even after gathering completed; its ICE state stayed "new". As a result, the actual RTCDataChannel did not open in this environment. No claim that real file transfer was completed here. The protocol test uses a test transport and is not an E2E device test. The included browser E2E test attempts real RTC negotiated transfer, file write/download hash and text. Actual desktop/mobile browser and real network tests are required, including large files, iOS storage, local disk permission, disconnection, TURN and configured Turnstile. Screenshot capture in this restricted Chromium timed out; reduced-motion DOM/UI loaded, WebGL scene build compiled but visual rendering not verified here.

Do not publicly launch as production-ready before real-device checks and independent security review. The Cloudflare project does not use R2 payload storage.

## Hosted deployment
The Worker and managed Turnstile protection were deployed to the owner’s Cloudflare Free account. The Worker was renamed from the test name to velvet-transfer and its intended hostname updated, with TURN disabled and no R2 binding. Live test homepage was confirmed in a cloud browser. Actual full device transfer remains pending; do not advertise unconditional cross-network or large-file success.

## v0.2.0 compatibility update
After a real user report of zero usable direct ICE candidates, corrected handling of empty end-of-candidates events and media-ID/index options; stopped treating SDP snapshot omission as immediate failure. Added optional compatibility relay with encrypted ECDH/AES-GCM data plane, bounded quota and explicit mode selection. 26 automated tests passed. Actual local Miniflare Worker/SQLite DO WebSockets passed encrypted 1 MiB+17 byte file and UTF-8 text end-to-end, exact content verified, and direct signaling abuse tests still passed. Browser/device verification remains pending. No R2 or paid TURN.

## Expanded matrix
See docs/LARGE_FILE_TEST_REPORT.md. Actual local encrypted relay PNG/PDF/ZIP near 8 MiB passed. Actual direct WebRTC test peers passed 128 MiB ZIP and 64 MiB CSV streamed to disk; 256 MiB CSV timed out at 66% in controlled test and is not validated. Real Worker signaling + direct WebRTC also passed 2 MiB binary. All completed files independently SHA-256 matched; physical mobile/PC network validation still pending.
