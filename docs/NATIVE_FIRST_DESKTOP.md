# Native-first Centipede desktop

The prior autostart maximized the browser dashboard and the boot gate treated its process as proof of desktop readiness. This is the wrong dependency direction. The Debian XFCE session is primary. Keep the existing Centipede wallpaper, LightDM, native window manager, desktop panel and native application menus. The dashboard is an optional application, launched from Applications > Accessories (menu category Utility), not an automatically covering window. Native terminal, Thunar and system settings remain available without Kingdom, the browser or the web service.

The existing web launcher and recovery menu remain available on explicit launch. No new shell bridge or agent permissions are introduced. This change is complementary to the native system/recovery controls PR #199, not a replacement for them.

The boot probe now separately observes desktop-user executable paths for XFCE session, window manager, panel and desktop, LightDM status and installed everyday app binaries. It emits CENTIPEDE_NATIVE_SESSION_READY even if the local web service is unhealthy. The combined CENTIPEDE_DESKTOP_READY image gate still requires the native marker and local HTTP health; QEMU continues to require normal/safe graphics evidence and screenshot. Process and binary presence are not proof that menus are responsive or applications function. The legacy browser scan is retained for existing regression checks, not used to gate boot.

## Daily-driver release acceptance (not yet certified)

- Boot native desktop with networking and Kingdom absent and web service stopped; use mouse only to open real terminal, Thunar and recovery.
- Verify actual native terminal command and output, file create/edit/copy/rename/trash, normal window focus/move/resize, network settings and on-screen keyboard.
- Test hardware network/Wi-Fi/Bluetooth/audio/display/printers, resource pressure, external disks, and authenticated SSH with host-key verification, revocation and reconnect.
- Verify package management through Debian authorization, signed permanent installer and data-preserving update/rollback, separate live USB/VM/Docker targets, physical secure boot and mobile signing.
- Never count screenshots, an installed binary or an API response as proof of an end-to-end operation. Preserve the existing physical installation until its supported update path and backups are confirmed.

No changes are made to an already installed DT1 by committing this branch. Full ISO/QEMU and physical acceptance are required.

The physical snapshot checks the current X11 window manager's EWMH self-reference and name plus native executable presence. An optional dashboard process observation is non-gating; the combined snapshot still tests the local service separately. Mouse-only operations, dashboard launch, and web-service-outage usability remain explicit unverified human acceptance items.
