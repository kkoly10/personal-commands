import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {windowsExtendedProviders} from '../src/platform/windows-extended.mjs';
import {windowsDesktop} from '../src/platform/windows.mjs';

test('Windows recovery accepts inventory executable identities without changing exact PID or requested action',async()=>{
 const seen=[],providers=windowsExtendedProviders({}, {desktop:async args=>{seen.push(args);return args;}}),recover=providers.find(x=>x.tool==='app.recover');
 for(const [app,expected]of [['WINWORD.exe','WINWORD'],['winword.EXE','winword'],['WINWORD','WINWORD'],['C:\\Program Files\\Office\\WINWORD.exe','WINWORD'],['café 🧪.exe','café 🧪'],['wrong.exe','wrong']]){
  const result=await recover.execute({app,expectedPid:1234,action:'force_quit',force:true});
  assert.equal(result.app,expected);assert.equal(result.expectedPid,1234);assert.equal(result.action,'recover');assert.equal(result.recoveryAction,'force_quit');assert.equal(result.force,true);
 }
 assert.equal(seen.length,6);
});

test('Windows native recovery terminates the exact owned executable-name target and spares another process',{skip:process.platform!=='win32',timeout:30000},async()=>{
 const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});
 const other=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});
 const exited=new Promise(resolve=>child.once('close',resolve));
 const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
 try{
  const recover=windowsExtendedProviders({}, {desktop:windowsDesktop}).find(x=>x.tool==='app.recover');
  await assert.rejects(recover.execute({app:'incorrect-owned-identity.exe',expectedPid:child.pid,action:'force_quit',force:true}),{code:'TARGET_REPLACED'});
  assert(alive(child.pid));assert(alive(other.pid));
  const result=await recover.execute({app:'node.exe',expectedPid:child.pid,action:'force_quit',force:true});
  assert.equal(result.pid,child.pid);assert.equal(result.confirmedExit,true);await exited;
  assert.equal(alive(child.pid),false);assert.equal(alive(other.pid),true);
 }finally{
  if(child.exitCode===null)child.kill();
  const otherExit=new Promise(resolve=>other.once('close',resolve));if(other.exitCode===null)other.kill();
  await Promise.race([otherExit,delay(2000)]);
 }
});
