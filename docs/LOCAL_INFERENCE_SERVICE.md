# Supervised offline AI in Segmentor

Centipede now contains a **host-only, opt-in, CPU-only read-only inference broker** at `/api/v1/local-ai/status` (GET) and `/api/v1/local-ai/generate` (POST). It works independently of Kingdom credentials on the local desktop. It does **not** install `llama.cpp`, download GGUF models, run commands from model output, claim a stronger Kingdom model is connected, or start inference merely by opening the UI.

It is disabled until the device owner configures the **host process environment**. Its benchmark receipt is local metadata bound to the model digest, exact runtime binary digest/version and a hash of the Linux OS installation ID; it is not signed hardware attestation and does not prove a physical device identity. It is not reachable as a privileged service from a phone or LAN: HTTP adapter checks the actual loopback socket, Host and browser Origin, and generation requires `X-Centipede-Owner-Intent: 1` from an explicit user action. This is local desktop session authority, **not** a substitute for login isolation between untrusted local users. Treat the auto-login live-USB session as a single-user system.

## Bring your own installed llama.cpp and GGUF

Choose an existing **read-only compact GGUF smaller than 1 GiB**, install a compatible `llama-cli` binary, and obtain a completed safe receipt from `scripts/benchmark-local-profiles.py` using that same model and runtime. Follow [LOCAL_MODEL_PROFILE_VALIDATION.md](LOCAL_MODEL_PROFILE_VALIDATION.md) first.

For an installed Debian image, a system administrator should arrange root-owned paths readable by the unprivileged `centipede-web` service and ensure `/proc/meminfo` and `/proc/<pid>/status` are visible. The default live image only bundles a static Python server until the separate image/API packaging PR is merged and boot-tested, so configuring environment variables alone does **not** make the existing ISO support this feature.

Set the following **server-side environment variables** (not browser localStorage or JavaScript):

```ini
CENTIPEDE_LOCAL_AI_ENABLED=1
CENTIPEDE_LOCAL_AI_MODELS_DIR=/opt/centipede/models
CENTIPEDE_LOCAL_AI_MODEL=/opt/centipede/models/qwen-compact-q4.gguf
CENTIPEDE_LOCAL_AI_CLI=/usr/local/bin/llama-cli
CENTIPEDE_LOCAL_AI_RECEIPT=/var/lib/centipede/local-profile/receipt.json
CENTIPEDE_LOCAL_AI_PROFILE=low
```

The filenames above are examples, **not** bundled files or verified downloads. Use `low` for 512-token context and one CPU thread; `balanced` requests 1,024 tokens and two CPU threads. Both require the actual benchmark receipt for the exact model hash and runtime version. No automatic profile selection or privileged model installation occurs. Operators must account for the systemd service's `ProtectHome=yes` and `ReadWritePaths`; place models in an explicitly approved **readable** directory rather than assuming host home/SD paths are accessible.

The model file must be read-only (`chmod a-w`, ideally owned by root), the model directory must not be group/world-writable or a symlink, and the executable and receipt must not be group/world-writable or symlinked. Do not alter the trusted runtime executable in a writable directory. The process hashes the whole model and runtime binary on each admission, checks a schema-2 receipt with three safe samples of each of the four profiles, and compares model/runtime digests and versions, model bytes, selected profile, measured RSS and the OS installation ID hash. The receipt is unsigned local metadata: it prevents accidental cross-installation reuse but is not a cryptographic attestation, and a local administrator can forge it.

## Admission, isolation and failure behavior

- Linux-only `MemAvailable` gate requires at least 1.5 GiB available before inference **and** measured peak RSS plus a 512 MiB OS reserve. A missing measurement or changed model/runtime is `blocked`, not `ready`.
- One inference request per Centipede server process. The model is an on-demand child, not a persistent RAM-resident daemon. Max 128 generated tokens, 90 seconds, one/two CPU threads, and no GPU offload. Prompt text goes in a private temporary file, **not** process command-line arguments; the directory is removed afterwards.
- The helper samples system available RAM and child RSS immediately and throughout generation. Missing or malformed `/proc/<pid>/status`, or a child that exits before any valid RSS sample, fails closed and terminates the process group. Output is capped at 12 KiB. It never attempts to install packages, call tools, approve actions or send prompts to the internet.
- Answers are labeled **unverified model text** in Segmentor. Complex work is still explicitly submitted through the existing separately authorized Kingdom action route and obtains a canonical Kingdom task ID. No automatic complex-task re-routing or permissions can be inferred from model text.

## Segmentor desktop settings

The desktop Settings panel offers a manual **Check local model** action. It does not poll the local service or hash model files when the Settings view opens. Checking reads the host configuration, benchmark receipt, complete model digest, runtime binary digest and OS installation ID hash; it does not load the model or run inference. The panel shows the measured model identity, context/thread profile, observed peak RSS and available host RAM.

Only a `ready` result reveals the explicit **Ask local model** form. Each question is sent to the same-origin, host-only endpoint with the owner-intent header. The answer is labeled unverified and the client rejects any response that claims actions were executed or approval granted. The answer is not submitted to Kingdom and is not persisted by the panel.

The iOS/Android companion displays that local inference workers are not enabled and sends no request. This UI does not configure executable/model paths, download models, add remote workers, or grant access to Kingdom.

## Segmentor Settings behavior

- Desktop Settings exposes a manual **Check local model** action. Opening Settings does not poll, hash the model, load it, or start a child process.
- The informational prompt form is shown only after the server returns a `ready` receipt for the configured model/runtime. Asking is a separate explicit click.
- The answer is kept only in component memory and labeled **unverified model text**. The client rejects any response that claims action execution or approval; it does not submit a Kingdom task.
- Native iOS/Android show that local CPU inference is not enabled there and issue no local-inference request. No mobile worker is registered or admitted by this UI.
- A status or generation request requires the loopback/local-origin gate and explicit owner-intent header, in addition to the host environment opt-in. This is intentionally independent of Kingdom credentials so Centipede remains standalone; it is not isolation between untrusted processes sharing the same local OS account.

## What is and isn't verified

The source and CI tests can verify access controls, configured/disabled behavior, receipt checking, memory thresholds and an isolated fake executable lifecycle. They **cannot prove** actual `llama-cli` performance, thermal load, desktop responsiveness, Kingdom/DT1 worker failover or power-loss recovery on the target ~4 GiB machine. Those require a real machine and completed benchmark, as tracked in [issue #158](https://github.com/wests-cmd/Centipede-os/issues/158) and the GA gate [#150](https://github.com/wests-cmd/Centipede-os/issues/150).

The CPU service now resolves the process's visible cgroup v2 path from `/proc/self/cgroup` and `/proc/self/mountinfo`, caps available RAM by the minimum finite `memory.max - memory.current` headroom across the leaf and every visible ancestor, and fails closed for cgroup v1 memory controllers, malformed mappings, or unreadable finite usage. It resamples memory immediately before spawning the model. Output buffering is hard-bounded even while termination is in flight. The machine-id hash is an OS-installation binding, not a hardware fingerprint; cloning that ID can clone the binding. This does not attest limits outside the visible cgroup mount, real models, or physical-device performance.
