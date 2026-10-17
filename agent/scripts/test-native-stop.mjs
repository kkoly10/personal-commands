// Exercise the exact native file transactions with disposable state. This is
// not a Control-app CLI or a way to change the installed owner's preference.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
if(process.platform!=='darwin'){console.log('Native stop fixture requires macOS');process.exit(1);}
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=await fs.readFile(path.join(root,'native/PersonalControlPanel.swift'),'utf8');
const between=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b));
const methods=[
 between('    private func checkedMarkerData()', '    private func updateEmergencyUI()'),
 between('    private func verifyPrivateStateDir()', '    @objc private func stopToolsClicked()'),
 between('    private func clearObservedStop(', '    @objc private func resumeToolsClicked()')
].join('\n').replaceAll('private func ','func ');
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'pc-native-stop-'));
try {
 const swift=`import Foundation\nimport Darwin\nfinal class Fixture {
 enum EmergencyState: Equatable {case normal,stoppedByLocalUI,orphanedValidation,unrecognized,unavailable}
 let stateDir:URL
 var emergencyMarker:URL {stateDir.appendingPathComponent("KILL_SWITCH")}
 init(_ url:URL){stateDir=url}
 ${methods}
 }
 let state=URL(fileURLWithPath:CommandLine.arguments[1]);let fm=FileManager.default
 try fm.createDirectory(at:state,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
 let f=Fixture(state)
 func check(_ ok:Bool,_ label:String){if !ok {fatalError(label)};print("PASS "+label)}
 check(f.localEmergencyState() == .normal,"startup running")
 let full=state.appendingPathComponent("full-control.json");try Data("full-consent-sentinel".utf8).write(to:full)
 try f.writeLocalStopRecord()
 check(f.localEmergencyState() == .stoppedByLocalUI,"explicit native stop")
 check(Fixture(state).localEmergencyState() == .stoppedByLocalUI,"stop survives restart")
 do {try f.writeLocalStopRecord();fatalError("overwrite accepted")}catch{print("PASS existing stop preserved")}
 var observed=stat();check(lstat(f.emergencyMarker.path,&observed)==0,"observed identity")
 let recorded=f.checkedMarkerData()!
 try f.clearObservedStop(current:.stoppedByLocalUI,original:observed,recordedBytes:recorded)
 check(f.localEmergencyState() == .normal,"native resume transaction")
 check(try Data(contentsOf:full)==Data("full-consent-sentinel".utf8),"Full independent of stop resume")
 try Data("live-validation".utf8).write(to:f.emergencyMarker);try fm.setAttributes([.posixPermissions:0o600],ofItemAtPath:f.emergencyMarker.path)
 check(f.localEmergencyState() == .orphanedValidation,"legacy QA classified abnormal")
 check(lstat(f.emergencyMarker.path,&observed)==0,"legacy identity")
 let legacy=f.checkedMarkerData()!
 try f.clearObservedStop(current:.orphanedValidation,original:observed,recordedBytes:legacy)
 check(f.localEmergencyState() == .normal,"deliberate legacy recovery transaction")
 try Data("STOP".utf8).write(to:f.emergencyMarker);try fm.setAttributes([.posixPermissions:0o600],ofItemAtPath:f.emergencyMarker.path)
 check(f.localEmergencyState() == .unrecognized,"unknown STOP never human attributed")
 check(lstat(f.emergencyMarker.path,&observed)==0,"unknown identity")
 let unknown=f.checkedMarkerData()!
 try fm.removeItem(at:f.emergencyMarker);try f.writeLocalStopRecord()
 do {try f.clearObservedStop(current:.unrecognized,original:observed,recordedBytes:unknown);fatalError("new stop cleared")}catch{print("PASS replacement human stop not cleared")}
 try fm.removeItem(at:f.emergencyMarker)
 try fm.createSymbolicLink(atPath:f.emergencyMarker.path,withDestinationPath:"missing")
 check(f.localEmergencyState() == .unavailable,"symlink safe hold")
 try fm.removeItem(at:f.emergencyMarker)
 try Data(repeating:1,count:2049).write(to:f.emergencyMarker)
 check(f.localEmergencyState() == .unavailable,"oversized safe hold")
 try fm.removeItem(at:f.emergencyMarker)
 let audit=state.appendingPathComponent("emergency-stop-events.jsonl");try fm.removeItem(at:audit)
 check(mkfifo(audit.path,0o600)==0,"disposable audit FIFO")
 f.recordStopEvent("fixture")
 check(f.localEmergencyState() == .normal,"audit FIFO cannot hang or activate stop")
 print("NATIVE_STOP_FIXTURE_PASS")\n`;
 // Swift check uses nonthrowing autoclosure equivalent; evaluate throwing read first.
 const fixed=swift.replace('check(try Data(contentsOf:full)==Data("full-consent-sentinel".utf8),','let fullAfter=try Data(contentsOf:full);check(fullAfter==Data("full-consent-sentinel".utf8),');
 await fs.writeFile(path.join(temp,'Fixture.swift'),fixed);
 execFileSync('/usr/bin/xcrun',['swiftc',path.join(temp,'Fixture.swift'),'-o',path.join(temp,'fixture')],{stdio:'inherit',timeout:60000});
 execFileSync(path.join(temp,'fixture'),[path.join(temp,'state')],{stdio:'inherit',timeout:5000});
} finally {await fs.rm(temp,{recursive:true,force:true});}
