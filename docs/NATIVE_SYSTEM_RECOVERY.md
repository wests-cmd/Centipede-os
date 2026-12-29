# Native system controls, accessibility and connection recovery

**Status:** candidate source and local X11/unit tests; not yet a released OS image or physical DT1 install. The operating system must remain usable without the Centipede web app, Segmentor or Kingdom. The web command console is not a Linux shell.

## Mouse-only recovery

In the packaged Debian XFCE desktop, choose Applications → System → **Centipede System & Recovery**. The same native control center is offered by the existing graphical recovery menu if the web server fails. This program runs as the normal desktop account, never root. Its native buttons launch the installed XFCE terminal, Thunar files, Onboard on-screen keyboard, network editor, display, sound, Bluetooth, power and system settings. Missing executables are visibly disabled; successful process creation does not claim a verified application outcome.

The image now includes Onboard, Thunar, NetworkManager graphical editor, audio/Bluetooth management, pciutils and GitHub CLI packages. No new SSH server is automatically installed/enabled, no remote inbound HTTP port is opened, no default owner credential is created, and no service is granted sudo/Docker permissions. Native settings use existing Debian authorization and still need physical acceptance.

## Establish ordinary SSH safely

1. Open the native System & Recovery window on the target using the mouse. The header displays the real Linux username and hostname.
2. On an already authorized management computer, obtain the existing **public** Ed25519 key (.pub file only) and verify its fingerprint using ssh-keygen -lf PATH_TO_PUBLIC_KEY. Transfer the public key to the target using an authorized method such as removable media, existing authenticated file transfer or private download.
3. On the target, click Import SSH public key. Select the .pub file. Compare the displayed SHA-256 fingerprint and confirm the actual user/host. The helper validates a single Ed25519 wire key, writes only the current account's authorized_keys, refuses unsafe symlinks/ownership and root, locks and fsyncs the file, preserves previous entries and never duplicates or loosens an existing restriction. New entries disable agent/port/X11 forwarding and user rc, but allow a PTY and that account's normal shell. This grants remote login to the holder of the corresponding private key; never import an unknown key.
4. Test the actual username and Tailscale address from the management computer with its existing private key; compare the SSH host-key fingerprint through a trusted channel. No password fallback, host-key verification bypass, sshd policy change or unattended privilege elevation is performed. If SSH is disabled, a separately authorized local admin must enable it through the OS.

## Outbound report and shared worker route
This native utility intentionally does **not** publish diagnostics to GitHub or any remote endpoint. The previous direct issue-comment path accepted caller-supplied worker/repository/revision values without binding them to a trusted enrollment authority, and its nonce receipt was local to one user directory. That did not establish device identity or cross-device replay protection. The remote-send control and direct GitHub CLI API path have been removed. The utility now collects and saves a private mode-0600 report only; it makes no remote publication request.

The separate Kingdom shared private mailbox candidate is [wests-cmd/kingdom PR #203](https://github.com/wests-cmd/kingdom/pull/203). It uses a locally owned policy file, owner ID, private queue repository, worker alias, pinned project revision, fixed local recipes and a persistent SQLite journal. It remains a draft and its own documentation says it has not been commissioned on physical hardware; its receipt is not an independently signed device identity. Do not treat it as an available callback or connect it to DT1 until a trusted local operator completes enrollment on the actual host, verifies the device and project revision, performs a fresh live probe round-trip, and tests duplicate/uncertain recovery. Never put credentials in issues or chat.

## Update and physical release boundary

Merging source does not change an installed device. The existing web update banner refreshes a newer served app; it does not apply OS packages or install new services. RC11 remains an older preview. Build a new exact-commit preview including this native tool, validate package contents and actual native launch in the booted image, then verify the existing machine's installed/live-disk mode and supported non-destructive update path. A permanent signed installer and recovery/rollback remain separate GA gates. Do not wipe or reflash DT1 simply to obtain these tools.

## Local validation

The earlier 12-test native-tools suite included a mocked GitHub echo that did not test worker/repository/revision binding or cross-device replay. That result is not evidence of a safe remote callback and is superseded by this fail-closed change. The new exact-head CI must rerun the revised local-only test suite and X11 UI checks; no live callback is claimed.
Run `xvfb-run -a python3 scripts/test_native_system_tools.py -v` as a normal user. This suite covers Ed25519 public-key parsing, non-root and symlink denial, private report saving, and the Tk UI. It does not send network traffic or certify a remote mailbox.

Real physical gates: mouse-only access, Onboard typing, native file/app behavior, owner-approved SSH public-key import, actual SSH authentication with host-key verification, the separately enrolled Kingdom mailbox and live probe, persistent worker dispatch, no interference with other workloads, reboot and reconnect. No daily-driver certification until these and the existing physical checklist pass.
