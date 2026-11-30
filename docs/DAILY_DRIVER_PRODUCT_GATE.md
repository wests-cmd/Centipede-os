# Daily-driver product acceptance — no bloat

Field report: Settings showed four identical decorative planet placeholders instead of real scene previews; Home listed desktop apps as inert articles. A remote browser client's hardware estimate was presented without clear host distinction. Fixes in this candidate reuse the actual scene renderer in still mode, display saved custom poster, improve card readability, and provide fixed local-user app launch requests requiring independent desktop confirmation. A remote browser does not launch DT1 apps. Native XFCE menus and System & Recovery remain the primary local entry points; the new URI handler is not an API and cannot execute arbitrary commands or elevate privilege.

## Required functions and actual proof
| Area | Essential behavior | Acceptance |
|---|---|---|
| Desktop | Native login, panel/menu, task switch, minimize/maximize, logout/lock, shortcuts, workspaces | Real XFCE boot, window actions, no AI dependency |
| Files | USB mount/eject, create/copy/move/rename/delete/trash/restore, search, archives, file associations | Real test files and removable media; no hidden deletion |
| Internet | Wi-Fi/Ethernet, browser, network reconnect, VPN optional | Physical network and offline recovery |
| Work | One browser, Writer/Calc, mail/calendar on demand, text editor, calculator | Actual launch and save/readback |
| Media | One player, PDF/image viewer, volume/mic, screenshots | Open local fixtures, audio hardware |
| Devices | Display/resolution, sound, Bluetooth, printer/scanner, keyboard/mouse, USB | Actual device acceptance; optional printing packages |
| Power | Suspend/resume, shutdown/restart, battery and power settings | Physical hardware and restart evidence |
| Accessibility | On-screen keyboard, zoom, contrast, reduced motion, keyboard navigation | Mouse-only and keyboard-only operation |
| Updates | Preview vs recommended, signed manifests, consent, independent rollback | Real installed update and recovery |
| Security | Screen lock, user separation, firewall, safe permission prompts, no remote admin default | Negative tests, isolation, revocation |
| Recovery | Boot repair, safe graphics, backup/restore, disk-space warnings | Disposable install and recovery drills |
| Convenience | Search/menu, recent files, pinned apps, clipboard via native desktop, notifications, clock, screenshot, archive, text editor, calculator | Real task outcomes, no duplicate background services |

## Lean baseline
Use existing XFCE and Debian packages rather than custom replicas. The new small utilities are Mousepad, Galculator, Xarchiver, Evince, Ristretto and XFCE Screenshooter (one per role). Verify dependency size and ISO under 5 GB; no extra browser, office suite, media player, mandatory cloud login, telemetry, AI model, always-on indexing, or background updater. Optional printing/scanning, drivers, password manager, backup GUI and VPN must be discoverable and installed only with consent; they are not implemented by this list. Evaluate lighter PDF viewer if dependency budget regresses. Existing Centipede, Kingdom and optional AI must not block normal desktop. Target roughly 4 GiB dual-core hardware; compare baseline and candidate RAM/CPU/boot/app latency on identical hardware. No invented metrics.

## Release gate
Every advertised action must execute, report a real outcome or clearly explain why unavailable; no placebo controls. Test local URI registration and real native launch, malicious URI/declined consent, remote browser distinction, scene still-frame correctness, saved media, live ISO boot, mouse-only controls, hardware and offline recovery. Source/fixture tests are not physical proof. Track remaining installation, host update, device, print/scan, backup/restore and daily-use hardware gates before calling this a daily driver.

Regression coverage: fixed 320×180 procedural thumbnails with distinct nonblank pixel hashes unchanged after scroll and mobile resize; actual installed URI handler registration in a network-isolated Debian/XFCE fixture, reject and accept a real Zenity prompt, observe Thunar window and reject malformed URI; real runtime packaging digest, source identity, architecture, version and duplicate-output tests. Physical DT1 remains a separate gate.
