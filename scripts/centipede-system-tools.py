#!/usr/bin/python3
"""Native, local-user recovery and diagnostics; independent of Kingdom/web UI."""
import base64
import binascii
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import secrets
import stat
import struct
import subprocess
import sys
import tkinter as tk
from tkinter import filedialog, messagebox, scrolledtext, simpledialog
import threading
import queue

APPS = {
    'Web browser': ('/usr/bin/chromium',),
    'Documents (Writer)': ('/usr/bin/libreoffice','--writer'),
    'Spreadsheets (Calc)': ('/usr/bin/libreoffice','--calc'),
    'Email & calendar': ('/usr/bin/thunderbird',),
    'Music & video': ('/usr/bin/vlc',),
    'Text editor': ('/usr/bin/mousepad',),
    'Calculator': ('/usr/bin/galculator',),
    'Archive manager': ('/usr/bin/xarchiver',),
    'PDF viewer': ('/usr/bin/evince',),
    'Image viewer': ('/usr/bin/ristretto',),
    'Screenshot': ('/usr/bin/xfce4-screenshooter',),
    'Real Linux terminal': ('/usr/bin/xfce4-terminal',),
    'Files (Thunar)': ('/usr/bin/thunar',),
    'On-screen keyboard': ('/usr/bin/onboard',),
    'Network settings': ('/usr/bin/nm-connection-editor',),
    'Display settings': ('/usr/bin/xfce4-display-settings',),
    'Sound settings': ('/usr/bin/pavucontrol',),
    'Bluetooth settings': ('/usr/bin/blueman-manager',),
    'Power settings': ('/usr/bin/xfce4-power-manager-settings',),
    'System settings': ('/usr/bin/xfce4-settings-manager',),
}
REPO = re.compile(r'[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}\Z')
NONCE = re.compile(r'[a-f0-9]{32}\Z')
MAX_KEYS = 256 * 1024


def local_identity():
    user = pwd.getpwuid(os.getuid())
    return {'username': user.pw_name, 'hostname': os.uname().nodename}


def command(argv, timeout=5):
    try:
        p = subprocess.run(argv, stdin=subprocess.DEVNULL, capture_output=True,
                           text=True, errors='replace', timeout=timeout, check=False)
        return {'exit': p.returncode, 'output': p.stdout[:12000].strip()}
    except (OSError, subprocess.TimeoutExpired):
        return {'exit': None, 'output': 'Unavailable or timed out'}


def inventory():
    return dict(schema=1, scope='local_native_diagnostics',
                observed_at=dt.datetime.now(dt.timezone.utc).isoformat(), **local_identity(),
                kernel=os.uname().release, architecture=os.uname().machine,
                cpu=command(['/usr/bin/lscpu']), memory=command(['/usr/bin/free','-h']),
                storage=command(['/usr/bin/df','-hT','-x','tmpfs','-x','devtmpfs']),
                uptime=command(['/usr/bin/uptime']),
                ssh_service=command(['/usr/bin/systemctl','is-active','ssh.service']),
                tailscale_service=command(['/usr/bin/systemctl','is-active','tailscaled.service']),
                tailscale_ip=command(['/usr/bin/tailscale','ip','-4']),
                gpu=command(['/usr/bin/lspci','-mm']),
                containers=command(['/usr/bin/docker','ps','--format','{{.Names}} {{.Image}} {{.Status}}']),
                applications={name: os.access(argv[0],os.X_OK) for name,argv in APPS.items()})


def parse_public_key(raw):
    # Accept only one OpenSSH Ed25519 public key; reject options, multiline input,
    # private material and malformed wire encoding. The comment is never stored.
    if len(raw)>4096:
        raise ValueError('Public key file is too large')
    lines=raw.decode('ascii').strip().splitlines()
    if len(lines)!=1:
        raise ValueError('Select a single OpenSSH .pub file')
    fields=lines[0].split(None,2)
    if len(fields)<2 or fields[0]!='ssh-ed25519':
        raise ValueError('Only an Ed25519 public key is supported')
    try:
        data=base64.b64decode(fields[1],validate=True)
    except binascii.Error as e:
        raise ValueError('Malformed public key encoding') from e
    if (len(data)!=51 or data[:4]!=struct.pack('>I',11) or data[4:15]!=b'ssh-ed25519'
            or data[15:19]!=struct.pack('>I',32)):
        raise ValueError('Malformed Ed25519 public key')
    encoded=base64.b64encode(data).decode('ascii')
    fingerprint='SHA256:'+base64.b64encode(hashlib.sha256(data).digest()).decode('ascii').rstrip('=')
    return encoded,fingerprint


def read_public_key(path):
    with open(path,'rb') as f:
        return parse_public_key(f.read(4097))


def add_public_key(home, encoded):
    # Only the current local user's account, no root or system SSH changes.
    # Directory-relative file access rejects symlink substitution.
    if os.getuid()==0:
        raise PermissionError('Root enrollment is not supported')
    encoded,_=parse_public_key(('ssh-ed25519 '+encoded).encode('ascii'))
    home=Path(home)
    if home.resolve()!=home or not home.is_dir() or home.stat().st_uid!=os.getuid():
        raise PermissionError('Unsafe home directory')
    directory=home/'.ssh'
    directory.mkdir(mode=0o700,exist_ok=True)
    fd=os.open(directory,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        info=os.fstat(fd)
        if info.st_uid!=os.getuid() or info.st_mode&0o022:
            raise PermissionError('Unsafe .ssh directory permissions')
        flags=os.O_RDWR|os.O_CREAT|os.O_NOFOLLOW|os.O_NONBLOCK
        keyfd=os.open('authorized_keys',flags,0o600,dir_fd=fd)
        with os.fdopen(keyfd,'r+b') as f:
            info=os.fstat(f.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.getuid() or info.st_nlink!=1 or info.st_mode&0o022:
                raise PermissionError('Unsafe authorized_keys file')
            fcntl.flock(f.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
            original=f.read(MAX_KEYS+1)
            if len(original)>MAX_KEYS:
                raise ValueError('Existing authorized_keys is too large to safely inspect')
            token=encoded.encode('ascii')
            if any(token in line.split() for line in original.splitlines() if not line.lstrip().startswith(b'#')):
                return 'ALREADY_PRESENT — existing restrictions preserved'
            # No SSH agent, port, X11 forwarding or user rc; allow normal PTY/shell.
            line=b'restrict,pty ssh-ed25519 '+token+b' centipede-owner-import\n'
            f.seek(0,os.SEEK_END)
            if original and not original.endswith(b'\n'):
                f.write(b'\n')
            f.write(line)
            f.flush()
            os.fsync(f.fileno())
            f.seek(0)
            if line.rstrip(b'\n') not in f.read(MAX_KEYS+8192).splitlines():
                raise RuntimeError('Key readback failed; inspect existing file before retry')
            return 'KEY_SAVED — remote login must still be tested'
    finally:
        os.close(fd)


def save_report(report, directory):
    directory=Path(directory)
    directory.mkdir(mode=0o700,parents=True,exist_ok=True)
    info=directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid!=os.getuid() or info.st_mode&0o077:
        raise PermissionError('Report directory must be private')
    target=directory/('diagnostic-'+secrets.token_hex(8)+'.json')
    fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w') as f:
        json.dump(report,f,indent=2,sort_keys=True)
        f.write('\n')
    return target


def gh_api(method,path,payload=None):
    argv=['/usr/bin/gh','api','--hostname','github.com','--method',method,path]
    if payload is not None:
        argv+=['--input','-']
    # Only gh consumes the existing local credential. Never print stderr or env.
    env={**os.environ,'GH_PROMPT_DISABLED':'1','GH_NO_UPDATE_NOTIFIER':'1'}
    p=subprocess.run(argv,input=None if payload is None else json.dumps(payload),
                     capture_output=True,text=True,timeout=25,env=env)
    if p.returncode or len(p.stdout)>1024*1024:
        raise RuntimeError('GitHub request failed; check existing CLI authorization')
    return json.loads(p.stdout)


def verify_probe(repo,number,api=gh_api):
    if not isinstance(repo,str) or not REPO.fullmatch(repo) or repo.split('/')[1] in ('.','..') or type(number) is not int or not 1<=number<=10**9:
        raise ValueError('Enter repository owner/name and positive issue number')
    user=api('GET','user')
    meta=api('GET','repos/'+repo)
    if meta.get('private') is not True or meta.get('full_name','').lower()!=repo.lower() or meta.get('owner',{}).get('id')!=user.get('id') or type(user.get('id')) is not int:
        raise PermissionError('Destination must be your own private GitHub repository')
    path='repos/'+repo+'/issues/'+str(number)
    issue=api('GET',path)
    if (issue.get('state')!='open' or 'pull_request' in issue or issue.get('user',{}).get('id')!=user['id']
            or not issue.get('title','').startswith('[KINGDOM-JOB/v1]') or not isinstance(issue.get('body'),str)
            or len(issue['body'])>8192):
        raise ValueError('Expected an open owner-created connection probe')
    created=dt.datetime.fromisoformat(issue['created_at'].replace('Z','+00:00'))
    age=(dt.datetime.now(dt.timezone.utc)-created).total_seconds()
    if not 0<=age<=86400:
        raise ValueError('Probe expired; request a fresh issue')
    q=json.loads(issue['body'])
    if (not isinstance(q,dict) or set(q)!={'v','worker','repo','revision','op','recipe','nonce'}
            or type(q.get('v')) is not int or q['v']!=1 or q.get('op')!='probe' or q.get('recipe') is not None
            or not isinstance(q.get('worker'),str) or not isinstance(q.get('repo'),str) or not REPO.fullmatch(q['repo'])
            or not isinstance(q.get('revision'),str) or not re.fullmatch(r'[0-9a-f]{40}',q['revision'])
            or not isinstance(q.get('nonce'),str) or not NONCE.fullmatch(q['nonce'])):
        raise ValueError('Issue is not a read-only probe')
    return path,q['nonce']


def reserve_probe(nonce, directory):
    # Durable, per-user, fail-closed reservation BEFORE any POST. A crash or
    # uncertain response requires manual reconciliation and a fresh probe.
    directory=Path(directory)
    directory.mkdir(mode=0o700,parents=True,exist_ok=True)
    fd=os.open(directory,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        info=os.fstat(fd)
        if info.st_uid!=os.getuid() or info.st_mode&0o077:
            raise PermissionError('Probe receipt directory must be private')
        try:
            marker=os.open(nonce,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=fd)
        except FileExistsError as e:
            raise RuntimeError('Probe already attempted; inspect the private issue and request a fresh probe') from e
        try:
            os.fsync(marker)
        finally:
            os.close(marker)
        os.fsync(fd)
    finally:
        os.close(fd)


def send_report(repo,number,report,api=gh_api,receipt_directory=None):
    path,nonce=verify_probe(repo,number,api)
    body='CENTIPEDE-DIAGNOSTIC/v1 '+nonce+'\n'+json.dumps(report,sort_keys=True)
    if len(body.encode())>60000:
        raise ValueError('Report exceeds size limit; save it locally instead')
    if receipt_directory is None:
        receipt_directory=Path.home()/'.local/share/centipede/probe-receipts'
    reserve_probe(nonce,receipt_directory)
    try:
        reply=api('POST',path+'/comments',{'body':body})
    except Exception as error:
        raise RuntimeError('Publication outcome uncertain; inspect the private issue and request a fresh probe') from error
    if type(reply.get('id')) is not int or reply.get('body')!=body:
        raise RuntimeError('Publication outcome uncertain; inspect the issue before retrying')
    # This is a diagnostic echo, not a commissioned worker execution receipt.
    return reply['id']


class SystemCenter:
    def __init__(self,root):
        self.root=root
        self.report=None
        self.results=queue.Queue()
        self.busy=False
        self.published=False
        root.title('Centipede Native System & Recovery')
        root.geometry('780x610')
        identity=local_identity()
        tk.Label(root,text='Real Debian controls — '+identity['username']+'@'+identity['hostname'],font=('TkDefaultFont',14,'bold')).pack(pady=8)
        tk.Label(root,text='Works without the Centipede web app or Kingdom. Missing apps are disabled.').pack()
        frame=tk.Frame(root);frame.pack(fill='x',padx=12,pady=8)
        for i,(name,argv) in enumerate(APPS.items()):
            button=tk.Button(frame,text=name,command=lambda a=argv:self.launch(a),width=24,
                             state='normal' if os.access(argv[0],os.X_OK) else 'disabled')
            button.grid(row=i//3,column=i%3,padx=3,pady=3,sticky='ew')
        controls=tk.Frame(root);controls.pack(fill='x',padx=12)
        tk.Button(controls,text='Collect diagnostics',command=self.collect).pack(side='left')
        self.save=tk.Button(controls,text='Save private report',command=self.save_local,state='disabled');self.save.pack(side='left')
        self.send=tk.Button(controls,text='Reply to private probe',command=self.send_private,state='disabled');self.send.pack(side='left')
        tk.Button(controls,text='Import SSH public key',command=self.enroll).pack(side='left')
        self.output=scrolledtext.ScrolledText(root,wrap='word',height=18,state='disabled');self.output.pack(fill='both',expand=True,padx=12,pady=8)
        self.status=tk.StringVar(value='No live check yet. No settings changed.')
        tk.Label(root,textvariable=self.status,wraplength=740).pack(pady=4)
        root.after(150,self.poll)

    def launch(self,argv):
        try:
            subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
            self.status.set('Launch requested — inspect the actual application window.')
        except OSError:
            self.status.set('Launch failed — application is unavailable.')

    def show_snapshot(self, text):
        self.output.config(state='normal')
        try:
            self.output.delete('1.0','end')
            self.output.insert('end',text)
        finally:
            self.output.config(state='disabled')

    def collect(self):
        if self.busy: return
        self.busy=True
        self.report=None
        self.show_snapshot('')
        self.save.config(state='disabled');self.send.config(state='disabled')
        self.status.set('Collecting read-only system information…')
        threading.Thread(target=self.background,args=('report',inventory),daemon=True).start()

    def background(self,kind,action):
        try: self.results.put((kind,action()))
        except Exception:
            message = ('Diagnostic not confirmed. Inspect the destination issue before requesting a fresh probe; do not retry blindly.'
                       if kind=='sent' else 'Operation failed or timed out; no success assumed.')
            self.results.put(('error',message))

    def poll(self):
        while not self.results.empty():
            kind,value=self.results.get_nowait()
            self.busy=False
            if self.report is not None: self.save.config(state='normal')
            if kind=='report':
                self.report=value
                self.published=False
                self.show_snapshot(json.dumps(value,indent=2,sort_keys=True))
                self.save.config(state='normal');self.send.config(state='normal' if os.access('/usr/bin/gh',os.X_OK) else 'disabled')
                self.status.set('Snapshot collected. Inspect failed/unavailable fields before sending.')
            elif kind=='sent':
                self.status.set('GitHub acknowledged diagnostic comment '+str(value)+'. Not a worker commissioning receipt.')
            else: self.status.set(value)
        self.root.after(150,self.poll)

    def save_local(self):
        if self.busy or self.report is None: return
        try:
            path=save_report(self.report,Path.home()/'.local/share/centipede/system-reports')
            self.status.set('Private report saved: '+str(path))
        except Exception: self.status.set('Could not save private report.')

    def send_private(self):
        if self.busy or self.published or self.report is None: return
        repo=simpledialog.askstring('Private GitHub queue','Your private repository (owner/name):',parent=self.root)
        if not repo: return
        number=simpledialog.askinteger('Probe issue','Read-only connection probe issue number:',minvalue=1,parent=self.root)
        if not number: return
        if not REPO.fullmatch(repo) or repo.split('/')[1] in ('.','..') or not 1<=number<=10**9:
            self.status.set('Invalid repository or issue number. Nothing sent.')
            return
        if not messagebox.askyesno('Send diagnostic snapshot',f'Send the displayed snapshot, including device username, network address and container names, to {repo} issue #{number}? The destination will be checked for private owner access before sending. Inspect the snapshot for sensitive information.',parent=self.root): return
        report=self.report
        self.busy=True
        self.published=True
        self.send.config(state='disabled')
        self.save.config(state='disabled')
        self.status.set('Checking destination and sending once…')
        threading.Thread(target=self.background,args=('sent',lambda:send_report(repo,number,report)),daemon=True).start()

    def enroll(self):
        path=filedialog.askopenfilename(title='Select your existing SSH PUBLIC key (.pub)',filetypes=[('Public keys','*.pub')],parent=self.root)
        if not path: return
        try:
            encoded,fingerprint=read_public_key(path)
            identity=local_identity()
            if not messagebox.askyesno('Authorize remote login','Allow the holder of this public key to sign in as '+identity['username']+' on '+identity['hostname']+'?\n\n'+fingerprint+'\n\nCompare this fingerprint with your trusted source. Existing keys and SSH server settings remain unchanged.',parent=self.root): return
            self.status.set(add_public_key(Path(pwd.getpwuid(os.getuid()).pw_dir),encoded))
        except Exception as error: self.status.set('Key not enrolled: '+str(error))


def main():
    if os.getuid()==0:
        raise SystemExit('Run as your normal desktop user, not root.')
    if sys.argv[1:]==['--inventory']:
        print(json.dumps(inventory(),indent=2));return
    if sys.argv[1:]: raise SystemExit('Usage: centipede-system-tools [--inventory]')
    root=tk.Tk();SystemCenter(root);root.mainloop()

if __name__=='__main__': main()
