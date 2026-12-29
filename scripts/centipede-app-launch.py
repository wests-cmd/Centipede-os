#!/usr/bin/python3
"""Local desktop-only, user-confirmed fixed application launcher. Never a remote API."""
import os
import subprocess
import sys

APPS={
    "browser":("Chromium",("/usr/bin/chromium",)),
    "writer":("LibreOffice Writer",("/usr/bin/libreoffice","--writer")),
    "calc":("LibreOffice Calc",("/usr/bin/libreoffice","--calc")),
    "mail":("Thunderbird",("/usr/bin/thunderbird",)),
    "media":("VLC",("/usr/bin/vlc",)),
    "files":("Thunar",("/usr/bin/thunar",)),
    "terminal":("XFCE Terminal",("/usr/bin/xfce4-terminal",)),
    "settings":("XFCE Settings",("/usr/bin/xfce4-settings-manager",)),
}

def resolve(uri):
    prefix="centipede-app://open/"
    if not isinstance(uri,str) or not uri.startswith(prefix) or uri[len(prefix):] not in APPS:
        raise ValueError("Unsupported application request")
    return APPS[uri[len(prefix):]]

def launch(uri):
    name,argv=resolve(uri)
    if os.getuid()==0 or os.geteuid()!=os.getuid() or not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        raise PermissionError("Requires an ordinary interactive desktop user")
    if not os.access(argv[0],os.X_OK):
        raise RuntimeError("Application is not installed")
    # Any webpage can request this URI. Independent local confirmation is mandatory.
    result=subprocess.run(["/usr/bin/zenity","--question","--title=Centipede local application","--text=Open "+name+" on this computer?","--ok-label=Open","--cancel-label=Cancel","--default-cancel","--timeout=30"],timeout=35,check=False)
    if result.returncode!=0:
        return False
    subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True,close_fds=True)
    return True

if __name__=="__main__":
    try:
        if len(sys.argv)!=2:raise ValueError("Expected one application URI")
        sys.exit(0 if launch(sys.argv[1]) else 1)
    except (ValueError,PermissionError,RuntimeError,OSError,subprocess.TimeoutExpired):
        print("Local launch rejected or unavailable.",file=sys.stderr)
        sys.exit(2)
