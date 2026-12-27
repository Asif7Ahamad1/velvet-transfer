# Reusable transfer implementation plan

Goal: reduce browser incompatibility and allow repeated sender offers over the same approved authenticated peer connection.

Architecture: automatic mode resolves to encrypted relay for eligible small batches, direct for larger batches; explicit choices remain. A verified channel remains open after a completed batch. Each subsequent manifest requires independent receiver acceptance. Reset per-batch state only; preserve previous verified results. Enforce cumulative relay payload/item limits, server's existing wire/day limits, and a bound on memory retention. No paid TURN, storage, new dependencies or security bypass.

- Test automatic route selection at 8 MiB / 32 items, explicit direct, explicit relay over limits.
- Test two sequential batches on one session, separate approval, byte equality and retained results; test cumulative relay limit and disconnected session behavior.
- Implement client routing and session state, keep server statistics once per session. Update UI with Send more files and End connection; clearly display chosen route and quota.
- Verify unit tests, build, real local Worker encrypted relay across successive batches, direct transport where available, and browser test with WebRTC unavailable. Report real Brave validation separately.
