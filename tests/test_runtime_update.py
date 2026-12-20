import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
spec=importlib.util.spec_from_file_location('update',Path(__file__).resolve().parents[1]/'scripts/runtime-update.py')
update=importlib.util.module_from_spec(spec);spec.loader.exec_module(update)
class RuntimeArchiveTests(unittest.TestCase):
    def fixture(self, root, extra=()):
        archive=root/'bundle.tar.gz'
        with tarfile.open(archive,'w:gz') as t:
            for name,data in [('manifest.json',json.dumps(dict(format=1,architecture='linux-x86_64',revision='a'*40,version='1.0.1')).encode()),('bin/centipede-server',b'binary'),('web/index.html',b'index'),*extra]:
                m=tarfile.TarInfo(name);m.size=len(data);t.addfile(m,io.BytesIO(data))
        return archive
    def test_exact_layout(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);dest=root/'dest';dest.mkdir()
            self.assertEqual(update.extract(self.fixture(root),dest)['revision'],'a'*40)
            self.assertEqual((dest/'web/index.html').read_bytes(),b'index')
    def test_reject_path_escape_duplicate_and_unexpected(self):
        for path in ('../escape','/etc/escape','web/../escape','bin/other','web/index.html','etc/config'):
            with self.subTest(path=path),tempfile.TemporaryDirectory() as d:
                root=Path(d);dest=root/'dest';dest.mkdir()
                with self.assertRaises(ValueError): update.extract(self.fixture(root,[(path,b'x')]),dest)
    def test_reject_links(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);dest=root/'dest';dest.mkdir();archive=root/'link.tar.gz'
            with tarfile.open(archive,'w:gz') as t:
                m=tarfile.TarInfo('web/link');m.type=tarfile.SYMTYPE;m.linkname='/etc';t.addfile(m)
            with self.assertRaises(ValueError): update.extract(archive,dest)

    def test_node_bundle_requires_node_entry(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);dest=root/'dest';dest.mkdir();archive=root/'bundle.tar.gz'
            with tarfile.open(archive,'w:gz') as tar:
                for name,data in [('manifest.json',json.dumps(dict(format=2,architecture='linux-x86_64',revision='a'*40,version='1.0.1')).encode()),('bin/centipede-server',b'binary'),('web/index.html',b'index')]:
                    m=tarfile.TarInfo(name);m.size=len(data);tar.addfile(m,io.BytesIO(data))
            with self.assertRaises(ValueError): update.extract(archive,dest)

    def test_bundled_node_layout(self):
        from unittest.mock import patch
        exe=update.ROOT/'releases/1.0.1-node-eaa3754/bin/node'
        entry=update.ROOT/'releases/1.0.1-node-eaa3754/bin/server.mjs'
        with patch.object(Path,'resolve',lambda self,**kw:self), patch.object(update,'trusted_release_file',side_effect=lambda p:p) as trust:
            self.assertEqual(update.node_entry([str(exe),str(entry)],exe),entry)
            self.assertEqual([c.args[0] for c in trust.call_args_list],[exe,entry])
            with self.assertRaises(ValueError):
                update.node_entry([str(exe),str(entry),'--extra'],exe)
            with self.assertRaises(ValueError):
                update.node_entry(['/tmp/node',str(entry)],Path('/tmp/node'))
