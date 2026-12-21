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
    def test_registered_local_app_handler_requires_real_consent(self):
        self.assertNotEqual(os.geteuid(), 0)
        self.assertEqual(os.environ.get("CENTIPEDE_NATIVE_FIXTURE"), "1")
        wm=subprocess.Popen(["xfwm4","--compositor=off"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        requests=[]
        try:
            wait_for(lambda: "window id #" in command("xprop","-root","_NET_SUPPORTING_WM_CHECK"),"window manager")
            self.assertIn("centipede-app-launch.desktop",command("gio","mime","x-scheme-handler/centipede-app"))
            uri="centipede-app://open/files"
            def prompt():
                # Do not capture inherited stdout: the launcher waits for the real dialog.
                request=subprocess.Popen(["gio","open",uri],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                requests.append(request)
                return wait_for(lambda: window_for("zenity","Centipede local application"),"local consent dialog")
            def focus(window):
                command("wmctrl","-ia",window)
                wait_for(lambda:int(command("xdotool","getactivewindow"))==int(window,16),"consent focus")
            dialog=prompt()
            focus(dialog)
            command("xdotool","key","Escape")
            wait_for(lambda:not window_for("zenity","Centipede local application"),"dismissed consent")
            # Allow enough time for a denied request to reveal an unexpected launch.
            self.assertEqual(requests[-1].wait(timeout=8),0)
            time.sleep(.75)
            self.assertIsNone(window_for("thunar"))
            dialog=prompt()
            focus(dialog)
            # Resolve the actual named button, then send a mouse click in the
            # isolated X display. Do not guess GTK tab order or screen coordinates.
            import pyatspi
            def open_button():
                try:
                    desktop=pyatspi.Registry.getDesktop(0)
                    pending=[(desktop,False,0)]
                    visited=0
                    while pending and visited<512:
                        node,in_prompt,depth=pending.pop()
                        visited+=1
                        if node is None or depth>12:continue
                        in_prompt=in_prompt or node.name=="Centipede local application"
                        if in_prompt and node.getRole()==pyatspi.ROLE_PUSH_BUTTON and node.name=="Open":
                            state=node.getState()
                            if state.contains(pyatspi.STATE_SHOWING) and state.contains(pyatspi.STATE_ENABLED):
                                box=node.queryComponent().getExtents(pyatspi.DESKTOP_COORDS)
                                if box.width>0 and box.height>0:
                                    return (box.x+box.width//2,box.y+box.height//2)
                        pending.extend((child,in_prompt,depth+1) for child in node)
                except (RuntimeError,AttributeError,LookupError):
                    return None
                return None
            x,y=wait_for(open_button,"visible enabled Open button through AT-SPI")
            focus(dialog)
            command("xdotool","mousemove",str(x),str(y),"click","1")
            wait_for(lambda:not window_for("zenity","Centipede local application"),"accepted consent")
            files=wait_for(lambda:window_for("thunar"),"actual local file manager after consent")
            self.assertTrue(files)
            self.assertEqual(requests[-1].wait(timeout=8),0)
            command("wmctrl","-ic",files)
            wait_for(lambda:not window_for("thunar"),"closed local file manager")
            invalid=subprocess.run(["/usr/local/bin/centipede-app-launch","centipede-app://open/terminal?cmd=id"],timeout=5,check=False,capture_output=True)
            self.assertEqual(invalid.returncode,2)
            self.assertIsNone(window_for("xfce4-terminal"))
        finally:
            for request in requests:
                if request.poll() is None:
                    request.terminate()
                    try:request.wait(timeout=3)
                    except subprocess.TimeoutExpired:request.kill();request.wait(timeout=3)
            wm.terminate()
            try:wm.wait(timeout=3)
            except subprocess.TimeoutExpired:
                wm.kill();wm.wait(timeout=3)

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
