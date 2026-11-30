#!/usr/bin/env python3
"""Disposable Debian GUI acceptance: actual native applications, not mocked launchers."""
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest

def command(*argv):
    return subprocess.check_output(argv, text=True, timeout=8)

def wait_for(probe, description, seconds=15):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        value = probe()
        if value:
            return value
        time.sleep(.15)
    raise AssertionError("Timed out: " + description)

def window_for(class_fragment, title_fragment=None):
    try:
        lines = command("wmctrl", "-lx").splitlines()
    except subprocess.CalledProcessError:
        return None  # Window-manager EWMH client list may not be published yet.
    for line in lines:
        columns = line.split(None, 4)
        if len(columns) == 5 and class_fragment.lower() in columns[2].lower():
            if title_fragment is None or title_fragment in columns[4]:
                return columns[0]
    return None

class DailyDriver(unittest.TestCase):
    def test_real_terminal_files_and_settings_without_assistant(self):
        self.assertNotEqual(os.geteuid(), 0)
        self.assertTrue(os.environ.get("DISPLAY"))
        self.assertEqual(os.environ.get("CENTIPEDE_NATIVE_FIXTURE"), "1")
        children = []
        def launch(*argv):
            p = subprocess.Popen(argv, stdin=subprocess.DEVNULL,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            children.append(p)
            return p
        with tempfile.TemporaryDirectory(prefix="centipede-gui-") as tmp:
            root = Path(tmp)
            folder = root / "CentipedeFixture"
            folder.mkdir()
            receipt = root / "terminal-receipt"
            try:
                launch("xfwm4", "--compositor=off")
                wait_for(lambda: "window id #" in command("xprop", "-root", "_NET_SUPPORTING_WM_CHECK"),
                         "real XFCE window manager")
                # This fixed test command runs ONLY in the disposable fixture.
                launch("xfce4-terminal", "--disable-server", "--execute", "/usr/bin/python3",
                       "-c", "from pathlib import Path; import sys,time; Path(sys.argv[1]).write_text('native terminal verified'); time.sleep(90)",
                       str(receipt))
                terminal = wait_for(lambda: window_for("xfce4-terminal"), "real XFCE Terminal")
                wait_for(receipt.is_file, "terminal command execution")
                self.assertEqual(receipt.read_text(), "native terminal verified")
                launch("thunar", str(folder))
                files = wait_for(lambda: window_for("thunar", "CentipedeFixture"), "real Thunar file manager")
                command("wmctrl", "-ia", files)
                wait_for(lambda: int(command("xdotool", "getactivewindow")) == int(files, 16), "file manager focus")
                command("xdotool", "key", "ctrl+shift+n")
                def folder_dialog():
                    active = int(command("xdotool", "getactivewindow"))
                    if active == int(files, 16):
                        return False
                    name = command("xdotool", "getwindowname", str(active)).strip()
                    return active if "Create" in name and "Folder" in name else False
                dialog = wait_for(folder_dialog, "Thunar create-folder dialog")
                command("xdotool", "type", "--clearmodifiers", "NativeVerified")
                command("xdotool", "key", "Return")
                wait_for((folder / "NativeVerified").is_dir, "GUI-created directory")
                self.assertEqual(sorted(p.name for p in folder.iterdir()), ["NativeVerified"])
                # Settings must be a real visible native program, not a web panel.
                launch("xfce4-settings-manager")
                wait_for(lambda: window_for("xfce4-settings-manager"), "XFCE settings manager")
                self.assertIsNone(window_for("chromium"))
                # A normal native window remains focusable after opening the other applications.
                command("wmctrl", "-ia", terminal)
                wait_for(lambda: int(command("xdotool", "getactivewindow")) == int(terminal, 16), "terminal refocus")
            finally:
                for proc in reversed(children):
                    if proc.poll() is None:
                        proc.terminate()
                    try:
                        proc.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait(timeout=3)

if __name__ == "__main__":
    unittest.main()
