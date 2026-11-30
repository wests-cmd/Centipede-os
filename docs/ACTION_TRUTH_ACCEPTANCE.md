# Action truth and end-to-end acceptance

User requirement: every visible action must execute its advertised operation or explicitly disclose why it is unavailable. No sample, timer, default value, simulated task, local-only object or transport acknowledgement may be presented as authoritative success.

## Verified source findings (not installed-host acceptance)

| Surface | Existing action path | Required proof | Status |
|---|---|---|---|
| Security approvals | Previously read-only adapter mutation; candidate fixed local owner broker | pending request -> unlock -> review -> decision -> authoritative readback; reject locked, expired, different backend, stale, denied, unknown result | CI and DT1 live action pending |
| Diagnostic terminal | Read-only start/stop advertised as actions; now explicit owner-console direction | actual native shell available, no false command success | native shell integration pending |
| Skills | Kingdom list only, local sample proposal/promotion/rollback | actual approved import/install/activate/rollback and authoritative registry readback | HOLD |
| Memory | browser-local notes with silently ignored optional server write | separate persistent local and explicit Kingdom memory write, delete/readback and restart | HOLD |
| Tasks/Segmentor/Workspace | owner broker submit/cancel | real persisted task, approval, execution, independent receipt; cancellation and unknown outcome | HOLD on DT1 |
| Devices | parallel mobile trust PR #200 | real pairing, revocation, restart and cross-host identity proof | HOLD |
| Files | confined local owner broker | actual files, folders, copy and persistence; negative traversal | fixture only / hardware pending |
| System settings, maps, search, agent, background work, desktop navigation, native applications | inventory and trace each visible control | actual backend and observed state change, offline/error tests | HOLD |
| Updates | browser reload only; new paired runtime update candidate | verified install, actual build identity, preserved data, rollback, crash recovery | HOLD on installed machine |

Release must remain HOLD until each control has a traceable action contract, required authorization, actual positive effect/readback, failed/expired/offline path, and test linked to the exact candidate. Distinguish navigation/display from mutation. Any unsupported feature must be visibly unavailable, not presented as complete. Disabling a control is containment, not completion. UI screenshots and fixture-driven end-to-end tests do not establish live Kingdom behavior. No broad write proxy or unrestricted host shell is acceptable.

## Unified runtime management acceptance

Centipede and Kingdom must be separately identifiable and independently updatable. Read `/api/system/version` and `/api/system/compatibility` through a fixed local-only projection; distinguish API version, product version, contract and API-reported full revision. Never infer deployed image from those fields. Require a narrowly scoped host evidence provider to correlate configured endpoint to process/container, immutable image ID and source attestation, scoped resource measurement, and actual health. No Docker socket in browser-facing service. Independent signed update manifests, compatibility gates, owner authorization, staged activation, durable rollback, power-loss recovery, and explicit unavailable states are mandatory. Do not expose install controls before a real trusted executor is available. Keyboard-free local operation and authenticated remote operation are release criteria. DT1 current upgrade is an owner-confirmed runtime-only success, not an OS release.
