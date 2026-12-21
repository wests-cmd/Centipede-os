"""Exercise the real release packager with disposable archives and a local Git revision."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

SCRIPT=Path(__file__).resolve().parents[1]/"scripts/prepare-runtime-release.py"

class RuntimeReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        subprocess.run(["git","init","-q",str(self.root)],check=True)
        subprocess.run(["git","-C",str(self.root),"-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","--allow-empty","-qm","fixture"],check=True)
        self.rev=subprocess.check_output(["git","-C",str(self.root),"rev-parse","HEAD"],text=True).strip()
        (self.root/"package.json").write_text('{"version":"1.0.2"}')
        (self.root/"scripts").mkdir()
        (self.root/"scripts/runtime-update.py").write_text("# isolated fixture\n")
        self.artifact=self.root/"release/platforms/centipede-reviewed-runtime-candidate"
        self.artifact.mkdir(parents=True)
    def archive(self,**changes):
        manifest=dict(format=2,architecture="linux-x86_64",revision=self.rev,version="1.0.2")
        manifest.update(changes)
        archive=self.artifact/"centipede-runtime.tar.gz"
        with tarfile.open(archive,"w:gz") as t:
            for name,contents in [("manifest.json",json.dumps(manifest).encode()),("bin/server.mjs",b"fixture"),("bin/centipede-server",b"fixture"),("web/index.html",b"fixture")]:
                m=tarfile.TarInfo(name);m.size=len(contents);t.addfile(m,io.BytesIO(contents))
        digest=hashlib.sha256(archive.read_bytes()).hexdigest()
        (self.artifact/"centipede-runtime.sha256").write_text(digest+"  "+archive.name+"\n")
        return archive,digest
    def invoke(self):
        return subprocess.run([sys.executable,str(SCRIPT)],cwd=self.root,timeout=20,capture_output=True,text=True)
    def test_valid_package_has_exact_bytes_and_metadata(self):
        archive,digest=self.archive()
        result=self.invoke()
        self.assertEqual(result.returncode,0,result.stderr)
        out=self.root/"release/runtime"
        meta=json.loads((out/"runtime-release.json").read_text())
        self.assertEqual(meta["revision"],self.rev)
        self.assertEqual(meta["version"],"1.0.2")
        self.assertEqual(meta["sha256"],digest)
        self.assertEqual((out/meta["archive"]).read_bytes(),archive.read_bytes())
        self.assertIn(meta["updaterSha256"],(out/"runtime-SHA256SUMS").read_text())
        self.assertNotEqual(self.invoke().returncode,0)
    def test_bad_digest_never_creates_release_directory(self):
        archive,_=self.archive()
        archive.write_bytes(archive.read_bytes()+b"corrupt")
        self.assertNotEqual(self.invoke().returncode,0)
        self.assertFalse((self.root/"release/runtime").exists())
    def test_revision_version_architecture_mismatch_never_publishes(self):
        for change in ({"revision":"a"*40},{"version":"1.0.1"},{"architecture":"arm64"},{"format":1}):
            with self.subTest(change=change):
                self.archive(**change)
                self.assertNotEqual(self.invoke().returncode,0)
                self.assertFalse((self.root/"release/runtime").exists())

if __name__=="__main__":unittest.main()
