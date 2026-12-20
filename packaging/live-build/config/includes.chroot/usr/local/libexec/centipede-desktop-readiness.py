#!/usr/bin/python3
import os
import json
import pwd
import shutil
import subprocess
import sys
import time
import urllib.request

def desktop_browser_running(uid):
    for entry in os.scandir("/proc"):
        if not entry.name.isdigit():
            continue
        try:
            with open(f"/proc/{entry.name}/status", encoding="ascii") as status_file:
                status = status_file.read()
            process_uid = int(next(line.split()[1] for line in status.splitlines() if line.startswith("Uid:")))
            if process_uid != uid:
                continue
            with open(f"/proc/{entry.name}/cmdline", "rb") as cmd_file:
                command = cmd_file.read().replace(b"\0", b" ").decode("utf-8", "replace")
            if (
                "chromium" in command
                and "--start-maximized" in command
                and "--kiosk" not in command
                and "127.0.0.1:3000" in command
            ):
                return True
        except (FileNotFoundError, ProcessLookupError, PermissionError, StopIteration, ValueError):
            continue
    return False

NATIVE_COMPONENTS = frozenset(("xfce4-session", "xfwm4", "xfce4-panel", "xfdesktop"))


def native_desktop_components(uid):
    """Observe actual native desktop executables owned by the desktop account."""
    observed = set()
    for entry in os.scandir("/proc"):
        if not entry.name.isdigit():
            continue
        try:
            with open(f"/proc/{entry.name}/status", encoding="ascii") as status_file:
                status = status_file.read()
            uids = next(line.split()[1:] for line in status.splitlines() if line.startswith("Uid:"))
            if len(uids) < 2 or int(uids[0]) != uid or int(uids[1]) != uid:
                continue
            if any(line.startswith("State:") and line.split()[1] == "Z" for line in status.splitlines()):
                continue
            executable = os.readlink(f"/proc/{entry.name}/exe")
            name = os.path.basename(executable)
            if name in NATIVE_COMPONENTS and executable in (f"/usr/bin/{name}", f"/bin/{name}"):
                observed.add(name)
        except (OSError, StopIteration, ValueError, IndexError):
            continue
    return observed


def emit_marker(message):
    print(message, flush=True)
    try:
        with open("/dev/ttyS0", "w", encoding="ascii", buffering=1) as serial:
            serial.write(message + "\r\n")
    except OSError as error:
        print(f"Could not write serial readiness marker: {error}", file=sys.stderr, flush=True)


def daily_apps_installed():
    return all(shutil.which(app) for app in ("libreoffice", "thunderbird", "vlc", "xfce4-terminal", "thunar", "xfce4-settings-manager"))

def main():
    uid = pwd.getpwnam("centipede").pw_uid
    deadline = time.monotonic() + 120
    last_app_ready = False
    last_native_ready = False
    native_reported = False
    components = set()
    last_lightdm_ready = False
    last_apps_ready = False
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen("http://127.0.0.1:3000/", timeout=2) as response:
                last_app_ready = response.status == 200 and b'id="root"' in response.read()
            with urllib.request.urlopen("http://127.0.0.1:3000/api/v1/health", timeout=2) as response:
                health = json.load(response)
                last_app_ready = last_app_ready and response.status == 200 and health.get("status") in {"HEALTHY", "DEGRADED"}
        except Exception:
            last_app_ready = False
        components = native_desktop_components(uid)
        last_native_ready = components == NATIVE_COMPONENTS
        last_apps_ready = daily_apps_installed()
        last_lightdm_ready = subprocess.run(
            ["systemctl", "is-active", "--quiet", "lightdm"], check=False
        ).returncode == 0
        if last_native_ready and last_lightdm_ready and last_apps_ready:
            if not native_reported:
                command_line = open("/proc/cmdline", encoding="ascii").read().split()
                graphics_marker = (
                    "CENTIPEDE_SAFE_GRAPHICS_ENABLED: nomodeset is active"
                    if "nomodeset" in command_line
                    else "CENTIPEDE_STANDARD_GRAPHICS_BOOT: nomodeset is absent"
                )
                emit_marker(graphics_marker)
                emit_marker("CENTIPEDE_NATIVE_SESSION_READY: LightDM, XFCE session, window manager, panel, desktop and app binaries observed")
                native_reported = True
            # Keep the combined image gate strict. A broken dashboard must still
            # fail the image test, but cannot prevent ordinary XFCE use.
            if last_app_ready:
                emit_marker("CENTIPEDE_DESKTOP_READY: native session and optional local web service observed")
                return 0
        time.sleep(2)
    message = (
        "CENTIPEDE_DESKTOP_NOT_READY: "
        f"lightdm={last_lightdm_ready} web={last_app_ready} native={last_native_ready} apps={last_apps_ready} "
        f"missing_native={sorted(NATIVE_COMPONENTS - components)}"
    )
    print(message, file=sys.stderr, flush=True)
    # A QEMU boot test must report why the concrete service failed; status,
    # exit code and the absence of a binary are evidence, not a "ready" marker.
    # Do not print environment variables, owner credentials or arbitrary journals.
    probe = subprocess.run(
        ["systemctl", "show", "centipede-web.service",
         "--property=ActiveState,SubState,Result,ExecMainCode,ExecMainStatus,MainPID",
         "--no-pager"], capture_output=True, text=True, timeout=10, check=False)
    print("CENTIPEDE_WEB_UNIT_DIAGNOSTIC: " +
          probe.stdout.replace("\n", " ").strip()[:500], file=sys.stderr, flush=True)
    binary = "/opt/centipede/bin/centipede-server"
    print(f"CENTIPEDE_WEB_BINARY_DIAGNOSTIC: present={os.path.isfile(binary)} executable={os.access(binary, os.X_OK)}",
          file=sys.stderr, flush=True)
    try:
        with open("/dev/ttyS0", "w", encoding="ascii", buffering=1) as serial:
            serial.write(message + "\r\n")
            serial.write("CENTIPEDE_WEB_UNIT_DIAGNOSTIC: " + probe.stdout.replace("\n", " ").strip()[:500] + "\r\n")
    except OSError:
        pass
    return 1


if __name__ == '__main__':
    sys.exit(main())
