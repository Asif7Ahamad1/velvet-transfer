# v0.2.3 mobile transfer/storage regression report

Tested January 1, 2027, on a local Linux test computer with Node 24 and Chromium. No user files, production payload transfers, paid relay or cloud storage were used.

## Root cause
The prior receiver checked *total* batch size against origin-private browser storage, then opened all file writers before transfer. A multi-video batch could fail despite adequate space for individual files. The send loop polled backpressure, and storage issued a write for each 32 KiB packet. These are confirmed code-level bottlenecks; the user's physical phones were not available for inspection.

## Verification
- `npm test`: 43 passed (including consent, integrity, relay quota, reusable sessions, per-file temporary quota, deliberate save confirmation, and folder selection with duplicate-safe filenames).
- `npm run build`: passed.
- `node tests/mobile_large_matrix.mjs`: **2 GiB / 2,147,483,648 bytes**, four synthetic 512 MiB files, real disk writes, simulated local peer transport and 528 MiB browser quota. All SHA-256 digests verified independently; peak temporary storage **512 MiB**, maximum pending receive buffer **525,082 bytes**, 8,192 coalesced disk writes (versus 65,536 writes of 32 KiB), elapsed 157.46 seconds. This is a local protocol and storage stress test, not measured phone or network speed. Test checks quota release after every explicit save confirmation.
- Actual local Worker + Node WebRTC SCTP/DTLS direct connection, two separately approved batches, byte equality: passed (`tests/direct_worker_e2e.mjs`).
- Actual Chromium, automatic encrypted relay binary/text + second separately approved batch, download SHA-256 equality: passed (`tests/browser_e2e.py`, automatic mode).
- Actual Chromium, mobile viewport, native pickers disabled, 4 MiB across two files through encrypted relay, estimated 3 MiB quota, download SHA-256 equality, explicit save confirmations and empty temporary directory: passed (`tests/browser_mobile_rolling.py`, relay mode, 9.36 s).
- Chromium direct 72 MiB mobile-viewport attempt: **blocked at ICE connection establishment**, before data transfer. The local machine did not provide a usable direct path; no physical Samsung/Motorola/Brave test is claimed.

## Acceptance on the actual phones
Keep both devices awake and connected to trusted Wi-Fi. Pair using Automatic, compare verification codes, choose the receiver's save destination. If the browser lacks a native file/folder picker, choose **Downloads — one file at a time**, then for every completed file click Save to device, confirm the download finished, and click Saved — continue. Check that each video and photo opens. Also test a single video, several mixed files, cancel, a full local disk, and sender/receiver reconnect. A single file must fit the browser's available staging quota when native disk access is unavailable; the final files require real device disk space. Existing direct-only/relay security controls and free-tier ceilings remain unchanged.
