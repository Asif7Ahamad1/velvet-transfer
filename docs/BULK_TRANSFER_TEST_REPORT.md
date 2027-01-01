# v0.2.4 bulk direct transfer test report (January 1, 2027)

## Design and safeguards

The prior v0.2.3 direct pipeline sent 32 KiB frames with one Blob read and one acknowledgement for each frame, and a 512 KiB outstanding data window. With sizeable batches, the application was repeatedly waiting for reads and acknowledgements. Version 0.2.4 negotiates bulk pacing only if both direct peers support it: 512 KiB read-ahead, a 2 MiB outstanding-data limit and cumulative acknowledgements each 128 KiB or at end of file. The receiving message queue is limited to 3 MiB. Disk write buffering stays at 256 KiB. The wire frame size, per-chunk hash, final SHA-256, consent, encrypted WebRTC DTLS, and pairing verification are unchanged. A legacy peer or the encrypted relay retains conservative pacing. No Worker security configuration, billing, storage, TURN, or relay limits changed.

A large local file selection (maximum 4,096) is split into byte-bounded manifests containing at most 256 items, with explicit receiver approval per group and a maximum of 1,024 items per verified connection. The sender maintains the pending queue in the open tab. On interrupted groups, re-pair using **Prepare remaining files only**; a file acknowledged as saved is skipped, while unconfirmed and incomplete files are included. This is not byte-offset resume and does not survive reload. The optional screen wake lock is released when inactive/hidden and depends on browser and operating system support.

Standards references: [WebRTC data channels and transport](https://www.w3.org/TR/webrtc/), [RFC 8831](https://www.rfc-editor.org/rfc/rfc8831.html), [Screen Wake Lock](https://www.w3.org/TR/screen-wake-lock/).

## Verified tests

| Test | Outcome |
| --- | --- |
| Unit and protocol regression suite | **50/50 passed** |
| Production Vite build | Passed |
| 20 GiB logical selection, 4,096 synthetic 5 MiB entries, bounded manifests and frame offset near 20 GiB | Passed; metadata and offset regression, not 20 GiB of transferred bytes |
| Queue of 257 files, separate approvals, Unicode manifest limits, safe retry, legacy and relay fallback | Passed |
| Actual local direct WebRTC SCTP/DTLS + Worker signaling; 2 separately approved batches | Passed, byte equality |
| Actual local direct WebRTC SCTP/DTLS + Worker signaling with intentionally dropped first answer; 143 MiB generated disk-to-disk | **Passed in 38.09 s**, matching SHA-256. Prior v0.2.2 benchmark reported 88.2 s in a separate run; hardware/load may differ. Not a phone speed or a controlled cross-run comparison. |
| Real disk, simulated transport, 2 GiB in four 512 MiB files, synthetic 528 MiB browser quota | **Passed in 135.13 s**, independently verified SHA-256, peak staging 512 MiB, peak pending 2,100,250 bytes, 8,192 writes. |
| Actual encrypted relay Worker/DO; two separately approved binary/text batches, 3 MiB | Passed |
| Actual Chromium mobile viewport; 300 files selected, list pagination/removal, auto chooses Direct, wake-lock option visible, cancellation | Passed |
| Actual Chromium mobile viewport; two rolling downloads, 4 MiB encrypted relay, simulated 3 MiB quota | Passed, download SHA-256 and empty local temporary directory |
| Actual Chromium direct 72 MiB attempt, mobile viewport | **Not passed**: ICE reported no direct network path after two attempts, before data transfer. Real local Node WebRTC direct tests passed; the browser/phone direct network path is not certified. |

### Controlled simulated latency comparison

Same 24 MiB synthetic file, same local protocol test transport with 30 ms simulated one-way delay; independently verified output hash in both runs. No physical or production traffic.

| Metric | Legacy pacing | Bulk pacing |
| --- | ---: | ---: |
| File reads | 768 | 48 |
| ACK messages | 768 | 192 |
| Frames | 768 | 768 |
| Elapsed | 4.147 s | 1.907 s |
| Throughput | 5.79 MiB/s | 12.58 MiB/s |

This controlled test produced 93.75% fewer source reads, 75% fewer ACKs and about 2.17× throughput. Actual speed depends on Wi-Fi, router, storage, device performance, and browser throttling. It is not an estimate of a handset-to-handset 20 GiB transfer.

## Real device acceptance pending

A full 20 GiB transfer on the user's Samsung and Motorola is not verified. Test first with a few short videos on trusted Wi-Fi; verify sizes and playback; then try the entire selection. Keep both tabs visible, optionally enable screen wake lock, and use a native folder picker where supported. Mobile Downloads one-file-at-a-time still requires sufficient local staging space for the largest file and room for all final files. If using the browser's batch staging mode, the full current group must fit. If a direct route cannot be established, the app cannot transfer 20 GiB through the free compatibility relay. No cloud file storage or paid relay is used.
