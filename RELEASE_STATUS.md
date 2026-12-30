# Release status

Last reconciled: 2026-12-30
Default branch: `main`
Source commit: `c0f937dabf5e38c2e70dd28ec29b6a016142c1ee`

## Release identity
- Latest documented published preview: **v1.0.1-rc.11**.
- RC11 release source commit documented in README: `63b4b63d7af104cb456a86530e43d16e8b5a699d`.
- RC11 assets are experimental live/VM media and Docker/web bundles, not permanent OS installers.
- Supported phone installers: blocked; do not advertise historical APKs as current.

## Verification
- README documents RC11 release-pipeline checks and SHA-256 manifest entries for the listed preview assets.
- Exact-main CI run `52386663987` and CodeQL run `52386663922` passed on `c0f937dabf5e38c2e70dd28ec29b6a016142c1ee`.
- No platform/QEMU workflow run was returned for that exact main SHA. The latest complete platform run remains `52183871156` on branch `fix/home-media-xss-workflow-permissions-20261227`, head `3d4057908b83c6b211b7668c93508a085c58bb52`; it is not current-main evidence.
- This status does not claim a fresh current-main release pipeline or real-hardware acceptance.

## Release blockers
- #150: real Kingdom owner-action/task flow, native host capabilities and daily-driver acceptance.
- #164: main branch protection/release rules and Android publisher identity.
- #177: real Chromium sandbox launch acceptance.
- #183: encrypted authenticated phone pairing, persistent trust and revocation.
- #205: hostile-client MCP/computer-control security gates.
- #158: bounded offline model service, RAM admission and Kingdom task routing.

## Release gate
Keep preview status until the native Files broker is constrained to approved roots, Segmentor completes a real governed Kingdom task end-to-end, security boundaries pass hostile-client tests, and boot/Wi-Fi/GPU/reboot/low-memory tests pass on physical supported hardware. Persistent installation and rollback are separate requirements for a daily-driver claim.

## Evidence discipline
Record exact source SHA, release tag/source SHA, asset hashes, workflow run IDs, platform matrix and physical-device test date. QEMU/CI evidence must not be labeled as real-hardware acceptance.
