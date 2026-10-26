"""Inspect the real OCR adapter's subprocess arguments without invoking OCR."""
import importlib.util,json,os,sys,tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('owned_ocr_adapter',sys.argv[1])
ocr=importlib.util.module_from_spec(spec)
spec.loader.exec_module(ocr)
with tempfile.TemporaryDirectory(prefix='pc-ocr-environment-owned-') as directory:
    root=Path(directory)
    with patch.dict(os.environ,{'PSModulePath':'foreign-core-modules','PC_OWNED_MODULE_ENV':'preserved'}):
        parent=dict(os.environ)
        with patch.object(ocr.sys,'platform','win32'),patch.object(ocr.subprocess,'run',return_value=SimpleNamespace(stdout=b'{"owned":true}',stderr=b'',returncode=0)) as run:
            assert ocr.native({'action':'status'},root)=={'owned':True}
            arguments,options=run.call_args
            assert arguments[0][0].lower().endswith('powershell.exe')
            assert not any(key.upper()=='PSMODULEPATH' for key in options['env'])
            assert options['env']['PC_OWNED_MODULE_ENV']=='preserved'
            assert dict(os.environ)==parent
        print(json.dumps({'windowsChildModulePathOmitted':True,'parentUnchanged':True,'otherVariablesPreserved':True,'actualNativeOCRInvoked':False}))
