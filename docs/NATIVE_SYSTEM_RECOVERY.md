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

Collect diagnostics displays actual local CPU, memory, filesystem, uptime, kernel, SSH/Tailscale state and address, PCI devices, running Docker containers if accessible, and executable availability. Errors are returned as unavailable rather than guessed. Save private report creates a unique mode-0600 JSON file under the user's private Centipede reports directory.

Reply to private probe requires existing authenticated GitHub CLI access. It asks for the owner's private repository and a fresh read-only issue number, then explicitly confirms the displayed data (including local username, address and container names). The helper verifies repository private visibility/owner ID, open owner-created probe, schema and freshness, then posts CENTIPEDE-DIAGNOSTIC/v1 with the issue's unique nonce and exact diagnostic JSON. It checks the returned comment body/id and does not automatically retry uncertain writes. This is a local diagnostic echo, not a signed worker receipt or proof of remote execution. No credentials are included; review all report fields before consenting.

For ongoing multi-project jobs, use the separately reviewed Kingdom shared worker enrollment and private mailbox protocol (Kingdom PR #203). This utility does not replace that persistent relay or its approvals. Once a normal SSH session is established, install the reviewed worker under a dedicated account, run a probe and governed harmless job, and verify restart/reconnect. Never introduce reverse shells or unreviewed remote command execution. No Codex dependency.

## Update and physical release boundary

Merging source does not change an installed device. The existing web update banner refreshes a newer served app; it does not apply OS packages or install new services. RC11 remains an older preview. Build a new exact-commit preview including this native tool, validate package contents and actual native launch in the booted image, then verify the existing machine's installed/live-disk mode and supported non-destructive update path. A permanent signed installer and recovery/rollback remain separate GA gates. Do not wipe or reflash DT1 simply to obtain these tools.

## Local validation

Ten unit/Xvfb tests passed as a nonroot user in a disposable Linux environment (key parsing, root denial, preserved key/duplicate, symlink denial, private report, nonce-bound mock echo, private/owner/expiry denial, uncertain response, diagnostic failure and real Tk window). The tested source blob is 7234f48c5c2059e4fc8aaa0cb6ccc7311bb28caf; test blob 89cf17a98d266e1b3fde342c8cbc99dd975779e9. These are local/mock/X11 results, not actual DT1 SSH or GitHub callback, installed XFCE app launches, Tailscale or package build evidence.

Run `xvfb-run -a python3 scripts/test_native_system_tools.py -v` as a normal user. Real physical gates: mouse-only access, Onboard typing, native file/app behavior, user key enrollment and remote authenticated command with challenge, outbound private callback, persistent worker dispatch, no interference with other workload, reboot and reconnect. No daily-driver certification until these and the existing physical checklist pass.
