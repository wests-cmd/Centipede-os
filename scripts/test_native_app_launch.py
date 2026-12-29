import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch
from subprocess import CompletedProcess
spec=importlib.util.spec_from_file_location("launcher",Path(__file__).with_name("centipede-app-launch.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class LauncherTests(unittest.TestCase):
    def test_exact_allowlist(self):
        self.assertEqual(m.resolve("centipede-app://open/writer")[1],("/usr/bin/libreoffice","--writer"))
        for uri in ("file:///etc/passwd","centipede-app://open/terminal?cmd=id","centipede-app://open/%74erminal","centipede-app://open/../terminal","centipede-app://open/browser#x","centipede-app://open/browser/","centipede-app://open/browser;id"):
            with self.assertRaises(ValueError):m.resolve(uri)
    @patch.object(m.os,"getuid",return_value=1000)
    @patch.object(m.os,"geteuid",return_value=1000)
    @patch.dict(m.os.environ,{"DISPLAY":":99"})
    @patch.object(m.os,"access",return_value=True)
    @patch.object(m.subprocess,"Popen")
    @patch.object(m.subprocess,"run")
    def test_local_consent_and_fixed_argv(self,run,popen,*_):
        run.return_value=CompletedProcess(args=['zenity'], returncode=1)
        self.assertFalse(m.launch("centipede-app://open/files"))
        popen.assert_not_called()
        run.return_value=CompletedProcess(args=['zenity'], returncode=0)
        self.assertTrue(m.launch("centipede-app://open/files"))
        self.assertEqual(popen.call_args.args[0],("/usr/bin/thunar",))
        self.assertIn("--default-cancel",run.call_args.args[0])
        self.assertIn("--ok-label=Open",run.call_args.args[0])
    @patch.object(m.os,"getuid",return_value=0)
    @patch.object(m.subprocess,"Popen")
    def test_no_root(self,popen,*_):
        with self.assertRaises(PermissionError):m.launch("centipede-app://open/terminal")
        popen.assert_not_called()

if __name__=="__main__":unittest.main()
