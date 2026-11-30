import base64
import importlib.util
import json
import os
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

HERE=Path(__file__).resolve().parent
SCRIPT=HERE/'centipede-system-tools.py'
if not SCRIPT.exists():
    SCRIPT=HERE.parent/'scripts/centipede-system-tools.py'
spec=importlib.util.spec_from_file_location('system_tools',SCRIPT)
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
KEY=base64.b64encode(struct.pack('>I',11)+b'ssh-ed25519'+struct.pack('>I',32)+bytes(range(32))).decode()


class SystemToolsTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.receipts=Path(temp.name)/'receipts'

    def test_parse_key(self):
        k,fp=m.parse_public_key(('ssh-ed25519 '+KEY+' comment\n').encode())
        self.assertEqual(k,KEY)
        self.assertTrue(fp.startswith('SHA256:'))
        for bad in [b'PRIVATE KEY',b'ssh-ed25519 AAAA',('command="oops" ssh-ed25519 '+KEY).encode(),('ssh-ed25519 '+KEY+'\nssh-ed25519 '+KEY).encode()]:
            with self.assertRaises(ValueError):m.parse_public_key(bad)

    def test_root_refused(self):
        with patch.object(m.os,'getuid',return_value=0):
            with self.assertRaises(PermissionError):m.add_public_key(Path('/tmp'),KEY)

    @unittest.skipIf(os.getuid()==0,'requires normal user')
    def test_add_preserves_existing_restrictions_and_duplicate(self):
        with tempfile.TemporaryDirectory() as d:
            home=Path(d);(home/'.ssh').mkdir(mode=0o700)
            path=home/'.ssh/authorized_keys';path.write_bytes(b'# keep this comment\n');path.chmod(0o600)
            self.assertTrue(m.add_public_key(home,KEY).startswith('KEY_SAVED'))
            first=path.read_bytes();self.assertTrue(first.startswith(b'# keep this comment\nrestrict,pty ssh-ed25519 '))
            self.assertTrue(m.add_public_key(home,KEY).startswith('ALREADY_PRESENT'))
            self.assertEqual(path.read_bytes(),first)

    @unittest.skipIf(os.getuid()==0,'requires normal user')
    def test_deny_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            home=Path(d);(home/'.ssh').mkdir(mode=0o700)
            target=home/'untouched';target.write_bytes(b'keep');(home/'.ssh/authorized_keys').symlink_to(target)
            with self.assertRaises(OSError):m.add_public_key(home,KEY)
            self.assertEqual(target.read_bytes(),b'keep')

    def test_save_private_report(self):
        with tempfile.TemporaryDirectory() as d:
            out=m.save_report({'scope':'test'},Path(d)/'reports')
            self.assertEqual(json.loads(out.read_text()),{'scope':'test'})
            self.assertEqual(out.stat().st_mode&0o777,0o600)

    def test_remote_callback_is_absent_until_trusted_enrollment_exists(self):
        for name in ('gh_api','verify_probe','reserve_probe','send_report'):
            self.assertFalse(hasattr(m,name),name)
        self.assertFalse(hasattr(m.SystemCenter,'send_private'))

    def test_inventory_reports_unavailable_commands(self):
        with patch.object(m,'command',return_value={'exit':None,'output':'Unavailable or timed out'}):
            result=m.inventory()
            self.assertEqual(result['scope'],'local_native_diagnostics')
            self.assertIsNone(result['ssh_service']['exit'])
            self.assertIn('Real Linux terminal',result['applications'])

    def test_gui_can_open_without_kingdom(self):
        if not os.environ.get('DISPLAY'):self.skipTest('needs X display')
        root=m.tk.Tk()
        try:
            ui=m.SystemCenter(root);root.update()
            self.assertFalse(ui.busy)
            self.assertFalse(hasattr(ui,'send'))
            self.assertTrue(callable(ui.enroll))
            self.assertIsNone(ui.report)
            self.assertIn('Remote diagnostic delivery is disabled',ui.status.get())
        finally:root.destroy()

    def test_snapshot_and_failed_refresh(self):
        if not os.environ.get('DISPLAY'):self.skipTest('needs X display')
        root=m.tk.Tk()
        try:
            ui=m.SystemCenter(root)
            snapshot={'username':'test-user','scope':'test'}
            ui.results.put(('report',snapshot))
            ui.poll()
            self.assertEqual(str(ui.output['state']),'disabled')
            ui.output.delete('1.0','end')
            ui.output.insert('end','edited')
            self.assertEqual(json.loads(ui.output.get('1.0','end')),snapshot)
            self.assertFalse(hasattr(ui,'send'))
            with patch.object(m.threading,'Thread'):
                ui.collect()
            ui.results.put(('error','Refresh failed'))
            ui.poll()
            self.assertIsNone(ui.report)
            self.assertEqual(ui.output.get('1.0','end').strip(),'')
            self.assertEqual(str(ui.save['state']),'disabled')
        finally:root.destroy()


if __name__=='__main__':unittest.main()
