# Velvet Transfer v0.2.2 — direct connection update
27 December 2026

## Changes
- Ordered ICE signaling: queue local ICE candidates until the corresponding description has been sent; skip duplicate candidates already represented in the description.
- A single fresh peer attempt after an unsuccessful first connection, with bounded gathering of a full SDP before late candidates are trickled. Signaling generations are authenticated by the existing room roles and strictly limited to attempts 0 and 1. Stale messages cannot become part of the new connection.
- New local-only diagnostics report candidate categories, ICE states, retry count and STUN error count. No IP addresses, port numbers, local network names, file names or credentials are included. The app does not disable Brave Shields, change WebRTC privacy settings, add paid TURN, or route direct payloads through Cloudflare.
- Existing E2E-encrypted compatibility relay unchanged: 8 MiB payload/32 items per session; 64 MiB ciphertext per UTC day. All file offers still require receiver approval and comparison of the DTLS verification code.

## Verification
- 36/36 automated tests passed and production build succeeded.
- Real localhost Worker/SQLite DO authenticated signaling + actual WebRTC SCTP/DTLS: normal direct connection and deliberately dropped first answer, both recovered/verified as appropriate, each transferred two approved file batches on the same connection.
- **143 MiB (149,946,368 bytes) synthetic file, real direct peer connection on attempt 2, disk to disk**: passed in 88.2 seconds. SHA-256 on both source and received file:
  `927875bd49c848252e9ffa5be46230f446ee118a826a21d0e1115a830a594349`
  No payload went through the Worker. This is a loopback laboratory measurement, not a promised phone/laptop network throughput.
- Encrypted relay repeated-batch real integration passed unchanged.
- Official Brave Linux 1.101.68 bundle was fetched from Brave's GitHub release; SHA-256 matched published checksum; executable version confirmed. The full browser was unable to launch in the restricted test sandbox (OS socket creation denied). No successful Brave browser or physical mobile/laptop transfer is claimed. The user should retry in Brave on actual devices with Direct selected and the current version, using local disk or temporary device storage for files larger than 64 MiB.

## Reproduce
```sh
npm test
npm run build
node tests/emulator.mjs
# In another terminal with shared localhost:
node tests/direct_worker_e2e.mjs
VELVET_FORCE_RETRY=1 node tests/direct_worker_e2e.mjs
node tests/direct_retry_large_e2e.mjs
node tests/relay_e2e.mjs
# Browser test when official Brave executable is available:
VELVET_TEST_MODE=direct VELVET_BRAVE_TEST=1 CHROMIUM_PATH=/path/to/brave python tests/browser_e2e.py
```
The direct Node integration uses test-only werift@0.29.4 with explicit loopback ICE candidates. It does not override the real user's browser settings. The Brave test uses loopback only for local test traffic.
