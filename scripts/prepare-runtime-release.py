#!/usr/bin/env python3
"""Publish supplemental installed-runtime assets only after exact-source verification."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tarfile

root=Path("release")
artifact=root/"platforms/centipede-reviewed-runtime-candidate"
source=artifact/"centipede-runtime.tar.gz"
declared=(artifact/"centipede-runtime.sha256").read_text().split()
with source.open("rb") as handle:
    digest=hashlib.file_digest(handle,"sha256").hexdigest()
if declared != [digest,"centipede-runtime.tar.gz"]:
    raise SystemExit("Runtime artifact checksum mismatch")
revision=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()
version=json.loads(Path("package.json").read_text())["version"]
with tarfile.open(source,"r:gz") as bundle:
    members=[m for m in bundle.getmembers() if m.name=="manifest.json"]
    if len(members)!=1 or not members[0].isfile() or members[0].size>4096:
        raise SystemExit("Invalid runtime manifest")
    with bundle.extractfile(members[0]) as handle:
        manifest=json.load(handle)
if manifest != dict(format=2,architecture="linux-x86_64",revision=revision,version=version):
    raise SystemExit("Runtime manifest identity mismatch")
target=root/"runtime"
target.mkdir(exist_ok=False)
archive=target/f"centipede-runtime-{version}-linux-x86_64.tar.gz"
shutil.copyfile(source,archive)
updater=target/"runtime-update.py"
shutil.copyfile("scripts/runtime-update.py",updater)
with archive.open("rb") as handle:
    if hashlib.file_digest(handle,"sha256").hexdigest()!=digest: raise SystemExit("Runtime copy mismatch")
updater_digest=hashlib.sha256(updater.read_bytes()).hexdigest()
(target/"runtime-SHA256SUMS").write_text(f"{digest}  {archive.name}\n{updater_digest}  {updater.name}\n")
(target/"runtime-release.json").write_text(json.dumps({
    **manifest,"channel":"installed-runtime","archive":archive.name,
    "sha256":digest,"sizeBytes":archive.stat().st_size,"updaterSha256":updater_digest,
    "limitations":"Runtime-only; independent publisher digest and owner review required. Not a signed automatic OS update."
},indent=2)+"\n")
