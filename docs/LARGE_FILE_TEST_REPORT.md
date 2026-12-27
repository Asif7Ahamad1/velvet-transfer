# Velvet Transfer — file-size verification (2026-12-27)
Version 0.2.0. Generated test files only. No live Cloudflare quota or cloud file storage was used in these tests.

## Results
| Path | File type | Actual size | Result | Local elapsed |
|---|---|---:|---|---:|
| Real local encrypted Worker/DO WebSocket relay | PNG | 7,081,758 bytes (6.754 MiB) | PASS, SHA-256 identical | 6.45 s |
| Real local encrypted Worker/DO WebSocket relay | PDF | 4,540,626 bytes (4.330 MiB) | PASS, SHA-256 identical | 2.22 s |
| Real local encrypted Worker/DO WebSocket relay | ZIP | 8,387,718 bytes (7.999 MiB) | PASS, SHA-256 identical | 7.21 s |
| Real local Worker/DO signaling + direct WebRTC (Node test peers) | Binary | 2,097,185 bytes (2.000 MiB) | PASS, SHA-256 identical | Not recorded |
| Real local direct WebRTC DataChannel, streamed to actual disk | ZIP | 134,217,888 bytes (128.000 MiB) | PASS, SHA-256 identical | 82.87 s |
| Real local direct WebRTC DataChannel, streamed to actual disk | CSV | 67,105,856 bytes (63.997 MiB) | PASS, SHA-256 identical | 42.71 s |
| Real local direct WebRTC DataChannel, streamed to actual disk | CSV | 268,423,424 bytes (255.989 MiB) | NOT VERIFIED; test deadline reached at approximately 66% | 240 s |

All successful file comparisons use independent SHA-256 of original and received bytes. These results are **controlled local network tests**, not promised phone/laptop throughput or proof that mobile networks always establish a direct path. The direct test uses real encrypted SCTP/DTLS on loopback with the werift Node WebRTC test implementation; browser WebRTC behavior, Wi-Fi isolation, carrier NAT and browser policies may differ. Test fixture generation uses random synthetic image/archive content and synthetic tabular records only. Direct test harness stopped the large CSV at four minutes rather than falsely mark completion. The app has no fixed direct file-size limit, but the test evidence does not establish unlimited reliability. The relay is capped at 8 MiB per transfer and 64 MiB encrypted traffic shared per UTC day.

### Verified digests
- PNG: d8e28a3a78e63aa96d09941cbb2f7e5f32128bf1e0265885f9589e45d1f5058d
- PDF: 960634edb3a570f4bf464cd674af6af7e00108cd7165e39a7b6b43edea25cae7
- Relay ZIP: aae583adf6a3b5f97202fe0a6580a1509c289fefd850d4793a6e324ce0147a9d
- Direct 64 MiB CSV: 6e5841c018988eceeb11a60902b5a47592b02b850f9fa74f4dddd66468c950b8
- Direct ZIP: 25457ae85c740640ffe6f9975e9d687c4b725e7302e65f39bec60f1fa7d2d269

## Reproduce locally
Generate fixtures with Python Pillow and ReportLab installed using tests/generate_fixtures.py. The fixture directory defaults to a temporary velvet-qa directory; VELVET_FIXTURE_DIR can override it.
1. Run npm ci and npm run build; start npm run preview:emulator in a separate terminal.
2. Run node tests/file_matrix.mjs for three Compatibility relay formats.
3. Install werift@0.29.4 in a **separate test-only folder**, not the app's dependencies. Set VELVET_RTC_TEST_PACKAGE to that folder's package.json absolute path (defaults to velvet-rtc-test/package.json under the system temp directory). Run node tests/direct_worker_e2e.mjs for actual local Worker + RTC signaling.
4. Run node tests/direct_large_matrix.mjs large-archive.zip medium-table.csv large-table.csv to repeat direct-to-disk tests. Keep it local; no external TURN is enabled.
5. Actual mobile/desktop testing must use the hosted site, compare device verification codes, and test Direct and Compatibility separately.

No fake progress, file substitution, or whole-file buffering on the direct sender. Only temporary generated outputs on the test computer were used.
