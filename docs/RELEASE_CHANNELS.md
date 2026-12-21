# Centipede version and channel policy

## One product, one coherent candidate

Core version 1.0.2; proposed preview tag v1.0.2-rc.1. This is source and candidate CI only until the exact assets are published. The previous published preview remains v1.0.1-rc.11; v1.0.0 is a historical stable label, not evidence of current daily-driver readiness.

Integrated sources: #203 owner actions/runtime upgrade and truthful runtime identity; #204 read-only scoped MCP status with hostile-client security gate; #199 native recovery; #200 mobile trust; #201 native-first desktop; #202 real application test (previous failure in wmctrl client-list availability addressed; must rerun). Legacy #188 and #182 diverged from current main, so do not overwrite modern files from them: #201 checks live /proc safely for native components; #200 reconciles mobile trust. #143 is not admitted wholesale; review unique requirements individually. No branch deletion. Kingdom remains a separately released service.

## Release train

1. Development changes stay on topic branches; reconcile into one release candidate branch. Run all tests on the exact integrated source, including CI, CodeQL, native desktop, real GUI actions, platform boot, owner actions, mobile trust, benchmarks and connector negative tests. Any failing or absent required evidence is HOLD.
2. Number candidate tags vX.Y.Z-rc.N; publish as GitHub prereleases, never Latest. Pin source, per-target checksums, provenance and sizes. A newer candidate must not overwrite previous tagged assets. Current download catalog must reflect real published assets, not branch promises.
3. Compare candidate to prior installed version using equivalent hardware and workload: boot time, idle/peak memory, real action success, offline behavior, approval and revocation, update/rollback, security abuse cases. Require all safety gates and no material regression; record measurements, not guesses. Prove a real improvement. DT1 is opt-in pilot; keep old runtime/OS intact.
4. Promote only the exact verified commit after hardware/Kingdom/security/update recovery and owner approval under existing GA gate. Stable tag and release remain immutable; update the README/download catalog after publication. Preserve previous release for rollback and historical provenance; it stops being the recommended version, not deleted. New work begins a fresh candidate.
5. A signed graphical updater must verify publisher identity, exact build and channel, compatibility, monotonic sequence, resource headroom, backup/rollback, owner consent and actual post-install health. Do not advertise it as working until tested. Existing local runtime archive updater is not a signed OS updater.

## Evidence and blocked features

No broad remote MCP action or browser control until both projects pass hostile-client gates (#205). No claims of native signed Android/iOS or permanent installer until real hardware/distribution acceptance. No fake actions, status, test evidence or version labels. The candidate must not replace DT1's working installation or current public download before gates pass.

Release blockers: https://github.com/wests-cmd/Centipede-os/issues/150 . Action acceptance: [ACTION_TRUTH_ACCEPTANCE.md](ACTION_TRUTH_ACCEPTANCE.md). Connector: [KINGDOM_MCP_CONNECTOR.md](KINGDOM_MCP_CONNECTOR.md). Runtime upgrade: [INSTALLED_RUNTIME_UPDATE.md](INSTALLED_RUNTIME_UPDATE.md).

The exact-source preview coordinator is pinned to v1.0.2-rc.1. It requires successful main-push CI, CodeQL, docs, native desktop, real native applications, runtime candidate and measured-usage workflows, then dispatches the existing full platform release gate. Release publication includes separately checksummed runtime archive and updater with exact revision provenance. Old RC11 assets remain immutable. A newer numbered preview requires a reviewed plan/tag change; no auto-promotion to stable.

Daily-driver acceptance additionally requires truthful scene previews, working native application launch and essential offline utilities. See [DAILY_DRIVER_PRODUCT_GATE.md](DAILY_DRIVER_PRODUCT_GATE.md).
