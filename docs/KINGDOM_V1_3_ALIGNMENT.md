# Kingdom v1.3 integration alignment for Centipede OS v1.1

Status: active development baseline. This document describes the integration target, not a claim that the v1.3 preview is a stable Kingdom release or that Centipede is production-ready.

## Authority boundary

- Kingdom remains the sole authority for identity, owner policy, approvals, durable tasks, execution, scheduling, model routing, worker admission, cancellation, result verification and task history.
- Centipede is the operating-system experience and a client of Kingdom. It may keep local UI preferences, device presentation and explicitly local-only utilities, but it must not create a parallel task queue, executor, approval ledger, scheduler or worker authority.
- All Kingdom traffic continues through the existing `KingdomAdapter` and the local server-side owner action bridge. UI components must not issue direct requests to Kingdom or hold its bearer token.
- The read-only proxy remains read-only. Privileged work uses only narrowly defined owner actions with the existing loopback, owner-intent, expiring-session, TLS and fixed-endpoint controls.
- A task acceptance receipt is not completion. On disconnect or an unverified outcome, show unknown/stale state and reconcile against Kingdom after reconnect; never synthesize success.

## v1.3 native analysis integration

Kingdom's current v1.3 preview source includes the native `text.analyze@1.0.0` tool. It performs deterministic, model-free text analysis in the Kingdom runtime and is submitted as an ordinary durable task:

- `POST /tasks`
- `prompt`: the exact text supplied for analysis
- `metadata.type`: `user_task`
- `metadata.tool`: `text.analyze@1.0.0`
- Maximum prompt: 2,000,000 UTF-8 bytes, inclusive

Centipede's v1.1 owner bridge exposes a fixed `text-analysis` action. The client and server both enforce the UTF-8 byte limit; the server injects the exact tool metadata and ignores caller-supplied metadata, model profiles, capabilities, actor identity and execution hints. The response must contain a real Kingdom task ID and accepted status. The standard Kingdom task ledger remains the source of status and result.

This capability must remain unavailable when the live Kingdom connection is absent or the task is rejected. Do not fall back to a fake local task, a mock executor, a cloud model, or a separate Centipede queue.

## Capability negotiation

- Continue negotiating protocol major/minor and explicit runtime capabilities dynamically. Product version strings, contract documentation versions and preview branch names are not protocol guarantees.
- Do not hardcode a Kingdom release version ceiling or infer support from a locally declared contract.
- Unknown or absent capability metadata remains unknown; unavailable capabilities are disabled with an honest explanation.
- New v1.3 surfaces such as mission workflows, model profiles, distributed workers, resource admission, process cancellation, recovery and verified updates should be surfaced only through their actual negotiated API contract and tested behavior.
- Keep Centipede's native OS functions separate from Kingdom-controlled execution. Local CPU inference remains an explicitly unprivileged local feature, not a substitute for a Kingdom task or approval.

## v1.1 implementation order

1. Keep the existing single adapter and owner bridge; remove contract drift only against observed Kingdom responses and preview source.
2. Make the Segmentor and Tasks experiences share canonical task identity, status, reconnect and cancellation behavior.
3. Expose the model-free native text analyzer through the fixed owner action and real Kingdom task ledger.
4. Add further Kingdom v1.3 task, mission, model-profile and device/fleet surfaces only after endpoint/capability discovery, typed response validation and negative tests exist.
5. Replace remaining simulated Files, Apps, workflow and system actions with constrained host services or clearly label them unavailable/local templates. Do not claim they are Kingdom operations.
6. Preserve a lightweight native-first desktop. The dashboard is optional; the desktop must remain useful when Kingdom or the network is unavailable.
7. Reconcile the phone companion as a separately authenticated principal with scoped, revocable grants. A paired phone is not automatically a Kingdom worker or owner.
8. Complete install/update rollback, offline VM, 4 GB dual-core, multi-device and physical DT1/Laptop 2 acceptance before any stable daily-driver claim.

## Acceptance evidence

Every integration slice needs the source diff, protocol/request contract, automated positive and negative tests, exact-head CI, and real Kingdom evidence. For task work, capture task ID, authoritative state transitions, result/verification evidence and reconnect behavior. A mocked HTTP response or green frontend build is not live integration evidence.

The open Centipede release gates, especially issue #150, remain authoritative. This v1.1 branch is a development line and does not supersede the v1.0.1 release or certify a GA release.
