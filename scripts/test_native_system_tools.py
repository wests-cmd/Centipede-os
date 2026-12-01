import base64
import datetime as dt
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


def api_fixture(private=True,owner=123,expired=False,fail_post=False):
    calls=[]
    q=dict(v=1,worker='test-device',repo='example/project',revision='a'*40,op='probe',recipe=None,nonce='b'*32)
    def api(method,path,payload=None):
        calls.append((method,path,payload))
        if path=='user':return {'id':123}
        if path=='repos/example/queue':return dict(private=private,full_name='example/queue',owner={'id':owner})
        if method=='GET':return dict(state='open',title='[KINGDOM-JOB/v1] probe',user={'id':123},body=json.dumps(q),created_at=(dt.datetime.now(dt.timezone.utc)-dt.timedelta(days=2 if expired else 0)).isoformat())
        if fail_post: return {'id':1,'body':'mismatch'}
        return dict(id=42,body=payload['body'])
    return api,calls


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

    def test_private_echo_bound_to_nonce(self):
        api,calls=api_fixture()
        self.assertEqual(m.send_report('example/queue',37,{'scope':'test'},api,self.receipts),42)
        self.assertTrue(calls[-1][2]['body'].startswith('CENTIPEDE-DIAGNOSTIC/v1 '+'b'*32+'\n'))
        self.assertEqual(sum(c[0]=='POST' for c in calls),1)

    def test_public_wrong_owner_or_expired_never_posts(self):
        for kw in ({'private':False},{'owner':321},{'expired':True}):
            api,calls=api_fixture(**kw)
            with self.assertRaises((ValueError,PermissionError)):m.send_report('example/queue',37,{},api,self.receipts)
            self.assertFalse(any(c[0]=='POST' for c in calls))

    def test_uncertain_post_not_success(self):
        api,calls=api_fixture(fail_post=True)
        with self.assertRaises(RuntimeError):m.send_report('example/queue',37,{},api,self.receipts)
        self.assertEqual(sum(c[0]=='POST' for c in calls),1)

    def test_replay_after_new_sender_and_uncertain_response(self):
        api,calls=api_fixture(fail_post=True)
        with self.assertRaises(RuntimeError):
            m.send_report('example/queue',37,{},api,self.receipts)
        fresh_api,fresh_calls=api_fixture()
        with self.assertRaisesRegex(RuntimeError,'already attempted'):
            m.send_report('example/queue',37,{'changed':True},fresh_api,self.receipts)
        self.assertFalse(any(c[0]=='POST' for c in fresh_calls))
        self.assertEqual(sum(c[0]=='POST' for c in calls),1)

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
            self.assertEqual(str(ui.send['state']),'disabled')
            self.assertIsNone(ui.report)
        finally:root.destroy()

    def test_snapshot_consent_and_failed_refresh(self):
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
            with patch.object(m.threading,'Thread') as thread, \
                 patch.object(m.simpledialog,'askstring',return_value='example/queue'), \
                 patch.object(m.simpledialog,'askinteger',return_value=37), \
                 patch.object(m.messagebox,'askyesno',return_value=True), \
                 patch.object(m,'send_report',return_value=42) as send:
                ui.send_private()
                action=thread.call_args.kwargs['args'][1]
                action()
                send.assert_called_once_with('example/queue',37,snapshot)
            ui.results.put(('sent',42))
            ui.poll()
            with patch.object(m.threading,'Thread'):
                ui.collect()
            ui.results.put(('error','Refresh failed'))
            ui.poll()
            self.assertIsNone(ui.report)
            self.assertEqual(ui.output.get('1.0','end').strip(),'')
            self.assertEqual(str(ui.save['state']),'disabled')
            self.assertEqual(str(ui.send['state']),'disabled')
        finally:root.destroy()

if __name__=='__main__':unittest.main()
