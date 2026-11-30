#!/usr/bin/env python3
"""Explicit local admin runtime upgrade; never downloads or executes network input.
Only use a trusted, independently obtained digest of the reviewed CI artifact.
This is not an automatic update service or an OS/disk installer.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import tarfile
import tempfile
import time
import urllib.request

ROOT = Path('/opt/centipede')
SERVICE = 'centipede-web.service'
DROP = Path('/etc/systemd/system') / (SERVICE + '.d') / '90-runtime-update.conf'
STORE = ROOT / 'runtime-releases'
STATE = STORE / 'transaction.json'
LIMIT = 512 * 1024 * 1024
HEX = re.compile(r'[a-f0-9]{64}')
REV = re.compile(r'[a-f0-9]{40}')
VERSION = re.compile(r'[0-9]+\.[0-9]+\.[0-9]+')
 
def cmd(*args):
    return subprocess.check_output(args, text=True, timeout=60).strip()

def atomic(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        name = f.name
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.chmod(name, 0o644)
    os.replace(name, path)
    fd = os.open(path.parent, os.O_DIRECTORY)
    try: os.fsync(fd)
    finally: os.close(fd)

def private_root(path):
    path.mkdir(parents=True, exist_ok=True)
    st = path.lstat()
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != 0 or st.st_mode & 0o022 or path.resolve() != path:
        raise ValueError('Unsafe installation directory: ' + str(path))

def extract(archive, dest):
    seen = set()
    total = 0
    with tarfile.open(archive, 'r:gz') as t:
        for m in t:
            p = PurePosixPath(m.name)
            if (m.name != str(p) or p.is_absolute() or '..' in p.parts or not p.parts
                    or p.parts[0] not in {'web','bin','manifest.json'} or m.name in seen
                    or not (m.isfile() or m.isdir()) or len(seen) >= 20000
                    or (p.parts[0] == 'manifest.json' and (len(p.parts) != 1 or not m.isfile()))
                    or (p.parts[0] == 'bin' and m.name not in {'bin','bin/centipede-server'})):
                raise ValueError('Unsafe or unexpected archive member')
            seen.add(m.name)
            total += m.size
            if m.size < 0 or total > LIMIT: raise ValueError('Extracted size exceeds limit')
            target = dest.joinpath(*p.parts)
            if m.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with t.extractfile(m) as src, target.open('xb') as out:
                    shutil.copyfileobj(src,out)
                target.chmod(0o755 if m.name == 'bin/centipede-server' else 0o644)
    manifest = json.loads((dest/'manifest.json').read_text())
    if (set(manifest) != {'revision','version','architecture','format'}
            or manifest['format'] != 1 or manifest['architecture'] != 'linux-x86_64'
            or not REV.fullmatch(manifest['revision']) or not VERSION.fullmatch(manifest['version'])
            or not (dest/'web/index.html').is_file() or not (dest/'bin/centipede-server').is_file()):
        raise ValueError('Missing or invalid runtime manifest')
    return manifest

def service_health(binary, web, version=None):
    deadline = time.monotonic()+30
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    while time.monotonic()<deadline:
        try:
            pid = int(cmd('systemctl','show',SERVICE,'-p','MainPID','--value'))
            if pid<=0 or Path('/proc',str(pid),'exe').resolve(strict=True) != binary: raise ValueError('Wrong runtime')
            with opener.open('http://127.0.0.1:3000/api/v1/health', timeout=2) as r:
                health = json.loads(r.read(65536))
            with opener.open('http://127.0.0.1:3000/', timeout=2) as r:
                index = r.read(2*1024*1024)
            if health.get('status') not in {'HEALTHY','DEGRADED'} or (version and health.get('version')!=version) or index != (web/'index.html').read_bytes():
                raise ValueError('Health or web identity mismatch')
            return
        except (OSError, ValueError, subprocess.SubprocessError):
            time.sleep(1)
    raise RuntimeError('Runtime health not verified')

def restart():
    cmd('systemctl','daemon-reload')
    cmd('systemctl','restart',SERVICE)

def restore(state):
    old = state['previous']
    if old is None: DROP.unlink(missing_ok=True)
    else: atomic(DROP,old.encode())
    restart()
    service_health(Path(state['binary']),Path(state['web']))
    STATE.unlink()
    print('Previous runtime restored and verified')

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('archive',type=Path,nargs='?')
    p.add_argument('--sha256')
    p.add_argument('--revision')
    p.add_argument('--recover',action='store_true')
    a=p.parse_args()
    if os.geteuid()!=0 or os.uname().machine!='x86_64': raise SystemExit('HOLD: requires local x86_64 administrator')
    os.umask(0o022)
    private_root(ROOT);private_root(STORE);private_root(DROP.parent)
    with (STORE/'update.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if STATE.exists():
            if not a.recover: raise SystemExit('HOLD: interrupted update; run --recover')
            restore(json.loads(STATE.read_text()));return
        if a.recover: raise SystemExit('No interrupted update')
        if not a.archive or not HEX.fullmatch(a.sha256 or '') or not REV.fullmatch(a.revision or ''):
            raise SystemExit('Provide reviewed archive, independent --sha256 and --revision')
        if cmd('systemctl','show',SERVICE,'-p','User','--value') != 'centipede-web':
            raise SystemExit('HOLD: unsupported installed service; inspect deployment before updating')
        if cmd('systemctl','is-active',SERVICE) != 'active':
            raise SystemExit('HOLD: installed service is not active')
        previous = DROP.read_text() if DROP.exists() else None
        binary, web = ROOT/'bin/centipede-server', ROOT/'web'
        if previous is not None:
            match = re.fullmatch(r'\[Service\]\nExecStart=\nExecStart=(/opt/centipede/runtime-releases/[a-f0-9]{64}/bin/centipede-server)\nEnvironment=CENTIPEDE_WEB_ROOT=(/opt/centipede/runtime-releases/[a-f0-9]{64}/web)\n',previous)
            if not match: raise ValueError('Unknown existing update override')
            binary, web = map(Path,match.groups())
            if binary.parent.parent != web.parent: raise ValueError('Mismatched installed paths')
        service_health(binary,web)
        target=STORE/a.sha256
        if target.exists(): raise ValueError('Release already staged; no automatic replay')
        with tempfile.TemporaryDirectory(dir=STORE) as tmp:
            temp=Path(tmp);copy=temp/'bundle.tar.gz';stage=temp/'stage';stage.mkdir()
            with a.archive.open('rb') as source,copy.open('xb') as out:
                if not stat.S_ISREG(os.fstat(source.fileno()).st_mode): raise ValueError('Regular archive required')
                remaining=LIMIT
                while True:
                    chunk=source.read(1024*1024)
                    if not chunk: break
                    remaining-=len(chunk)
                    if remaining<0: raise ValueError('Archive exceeds size limit')
                    out.write(chunk)
            with copy.open('rb') as f:
                if hashlib.file_digest(f,'sha256').hexdigest()!=a.sha256: raise ValueError('Archive hash mismatch')
            manifest=extract(copy,stage)
            if manifest['revision']!=a.revision: raise ValueError('Source revision mismatch')
            os.rename(stage,target)
        # Persist previous runtime before activating. A process/power interruption is
        # explicitly recoverable; never automatically replay an unknown activation.
        atomic(STATE,json.dumps({'previous':previous,'binary':str(binary),'web':str(web)}).encode())
        try:
            atomic(DROP,('[Service]\nExecStart=\nExecStart='+str(target/'bin/centipede-server')+
                '\nEnvironment=CENTIPEDE_WEB_ROOT='+str(target/'web')+'\n').encode())
            restart()
            service_health(target/'bin/centipede-server',target/'web',manifest['version'])
        except BaseException:
            restore(json.loads(STATE.read_text()))
            raise
        STATE.unlink()
        print('Runtime upgrade verified:',manifest['revision'])
        print('Original OS, settings, user files and Kingdom services retained')

if __name__=='__main__': main()
