// Call Calc's actual DataPilot refresh API. CLI XLSX conversion alone updates
// cache records while retaining stale displayed pivot results on native XLSX.
// The application macro belongs only to this command's private, fresh profile;
// document macros and external updates stay disabled. No listener/daemon or
// user's LibreOffice profile is involved.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const literal=s=>'"'+s.replaceAll('"','""')+'"';

export async function calcRefresh(executable,{input,output,attempt,env,run}){
 const profile=path.join(attempt,'calc-profile-'+randomUUID()),uri=pathToFileURL(profile).href;
 // A first start installs the stock Standard library and would overwrite a
 // macro supplied before initialization. Initialize before installing our code.
 await fs.mkdir(profile,{mode:0o700});
 await run(executable,['-env:UserInstallation='+uri,'--headless','--norestore','--terminate_after_init'],{env,phase:'calc-profile'});
 const lib=path.join(profile,'user/basic/Standard');await fs.mkdir(lib,{recursive:true});
 const errorPath=path.join(attempt,'calc-error-'+randomUUID()+'.txt');
 const basic=`Sub Main
On Error GoTo Failed
Dim props(3) As New com.sun.star.beans.PropertyValue
props(0).Name="Hidden":props(0).Value=True
props(1).Name="ReadOnly":props(1).Value=False
props(2).Name="MacroExecutionMode":props(2).Value=0
props(3).Name="UpdateDocMode":props(3).Value=0
doc=StarDesktop.loadComponentFromURL(${literal(pathToFileURL(input).href)},"_blank",0,props())
doc.calculateAll()
sheets=doc.getSheets()
For i=0 To sheets.getCount()-1
 tables=sheets.getByIndex(i).getDataPilotTables()
 names=tables.getElementNames()
 For Each n In names
  tables.getByName(n).refresh()
 Next
Next
doc.calculateAll()
Dim save(1) As New com.sun.star.beans.PropertyValue
save(0).Name="FilterName":save(0).Value="Calc MS Excel 2007 XML"
save(1).Name="Overwrite":save(1).Value=False
doc.storeAsURL(${literal(pathToFileURL(output).href)},save())
doc.close(True)
StarDesktop.terminate()
Exit Sub
Failed:
Open ${literal(errorPath)} For Output As #1
Print #1, CStr(Err) & ":" & Error$
Close #1
On Error Resume Next
doc.close(True)
StarDesktop.terminate()
End Sub`;
 await fs.writeFile(path.join(lib,'PCRecalculate.xba'),`<?xml version="1.0"?><script:module xmlns:script="http://openoffice.org/2000/script" script:name="PCRecalculate" script:language="StarBasic">${xml(basic)}</script:module>`);
 await fs.writeFile(path.join(lib,'script.xlb'),'<?xml version="1.0"?><library:library xmlns:library="http://openoffice.org/2000/library" library:name="Standard" library:readonly="false" library:passwordprotected="false"><library:element library:name="PCRecalculate"/></library:library>');
 await run(executable,['-env:UserInstallation='+uri,'--headless','--norestore','--nodefault','macro:///Standard.PCRecalculate.Main()'],{env,phase:'calc-refresh'});
 if(await fs.stat(errorPath).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;}))throw Error('OFFICE_CALC_REFRESH_FAILED:'+(await fs.readFile(errorPath,'utf8')).slice(0,500));
}
