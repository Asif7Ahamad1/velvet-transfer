# Velvet Transfer v0.2.1 verification — 27 December 2026

## Result
- 31/31 Node unit tests passed. Production build succeeded (existing Three.js chunk-size advisory).
- Actual local Cloudflare Worker/SQLite Durable Object WebSocket relay: two separately approved batches (binary + UTF-8 text, then another binary), about 3 MiB total, same sender and receiver WebSocket, byte-for-byte match, ECDH/AES-GCM channel, first results retained, graceful end.
- Real restricted Chromium 158 browser test: two separate desktop/mobile-size contexts, WebRTC constructor intentionally blocked to reproduce a browser where direct mode cannot work. Automatic mode selected relay. Two separately approved batches completed; downloaded binary SHA-256 hashes matched both inputs and original text remained visible. No second pairing.
- Actual direct local WebRTC (werift SCTP/DTLS with explicit loopback ICE candidates), Worker signaling: two batches on the same negotiated peer connection, first 2 MiB + 33 bytes, second 256 KiB; matching original/received data. Not a test across physical devices.
- Neither actual Brave on Asif's physical phone/laptop nor arbitrary cross-network direct connectivity is certified. Brave's privacy settings and local network policies can block direct WebRTC. The encrypted compatibility mode works without WebRTC and preserves the existing 8 MiB payload/32 items per session, 10 MiB wire/1200 frames per room and 64 MiB wire/8192 frames per UTC day. No TURN billing or cloud file storage.
- Receiver memory retention is capped at 64 MiB across a session; previous verified results survive additional batches and clean disconnects. New offers require receiver consent before sending data.

## Reproduction
```sh
npm test
npm run build
node tests/emulator.mjs
# Separate terminal in environment where localhost is shared:
node tests/relay_e2e.mjs
VELVET_TEST_MODE=auto python tests/browser_e2e.py
# werift@0.29.4 installed in test-only directory:
VELVET_RTC_TEST_PACKAGE=/path/to/test/package.json node tests/direct_worker_e2e.mjs
```
The browser test uses a Chrome-compatible Playwright executable, with WebRTC disabled in the test context; it does not change real users' browser settings.
