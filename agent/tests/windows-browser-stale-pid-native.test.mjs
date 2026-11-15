// Windows acceptance: only a fresh temporary browser profile and loopback
// fixture page are used. The installed agent and personal Chrome are untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {WindowsBrowser} from '../src/platform/windows-browser.mjs';

const helper=fileURLToPath(new URL('../native/windows/system.ps1',import.meta.url));
function system(request){
 return new Promise((resolve,reject)=>{
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-File',helper],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  let output='',error='';
  child.stdout.on('data',chunk=>output+=chunk);
  child.stderr.on('data',chunk=>error+=chunk);
  child.on('error',reject);
  child.on('close',code=>{if(code!==0)return reject(Error('Windows helper failed: '+error.slice(0,200)));try{resolve(JSON.parse(output));}catch(cause){reject(cause);}});
  child.stdin.end(JSON.stringify(request));
 });
}

test('Windows relaunches only its own disposable Chrome profile after a saved PID is reused',{
 skip:process.platform!=='win32',timeout:120000
},async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-stale-native-'));
 const config={stateDir,humanVerificationGuardFile:path.join(stateDir,'guard.json')};
 const processIdentity=pid=>system({action:'process_identity',pid});
 const profileOccupants=(browser,profile)=>system({action:'browser_profile_occupants',browser,profile});
 const browser=new WindowsBrowser(config,{processIdentity,profileOccupants});
 let recovered,foreign;
 const server=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><title>Disposable browser fixture</title><h1>Disposable browser fixture</h1>');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{
  if(foreign?.exitCode===null)foreign.kill();
  for(const controller of [recovered,browser])if(controller){try{const {connection}=await controller.connect('chrome');try{await connection.send('Browser.close');}finally{connection.close();}}catch{}}
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  for(let i=0;i<20;i++){try{await fs.rm(stateDir,{recursive:true,force:true});break;}catch(error){if(i===19)throw error;await delay(200);}}
 });
 const first=await browser.call('openUrl',{browser:'Google Chrome',url:origin+'/one'});
 assert.equal(first.verified,true);
 assert((await browser.call('listTabs',{browser:'Google Chrome'})).tabs.some(tab=>tab.url===origin+'/one'));
 const directory=path.join(stateDir,'browsers','chrome');
 const prior=JSON.parse(await fs.readFile(path.join(directory,'connection.json'),'utf8'));
 const {connection}=await browser.connect('chrome');
 try{await connection.send('Browser.close');}finally{connection.close();}
 for(let i=0;i<60&&(await processIdentity(prior.pid)).pid;i++)await delay(100);
 assert.equal((await processIdentity(prior.pid)).pid,null,'the disposable old browser must exit first');
 const profile=path.join(directory,'profile');
 // An unrelated Chrome using a sibling profile must not be mistaken for the
 // managed profile just because its command line starts with the same path.
 foreign=spawn(await browser.executable('chrome'),['--user-data-dir='+profile+'-foreign','--headless=new','--no-first-run','--no-default-browser-check','about:blank'],{windowsHide:true,stdio:'ignore'});
 for(let i=0;i<60&&!(await processIdentity(foreign.pid)).pid;i++)await delay(100);
 assert.equal((await processIdentity(foreign.pid)).pid,foreign.pid,'the disposable sibling Chrome must be observable');
 // Process creation precedes readable CIM command lines for Chrome's children.
 // Retry observation only; an incomplete result never authorizes a relaunch.
 let occupants;
 for(let i=0;i<60;i++){occupants=await profileOccupants('chrome',profile);if(occupants.complete)break;await delay(100);}
 assert.equal((await processIdentity(foreign.pid)).pid,foreign.pid,'the sibling must remain live during the exact-profile observation');
 assert.deepEqual(occupants,{complete:true,pids:[]});
 foreign.kill();for(let i=0;i<60&&(await processIdentity(foreign.pid)).pid;i++)await delay(100);
 recovered=new WindowsBrowser(config,{
  processIdentity:pid=>pid===prior.pid?Promise.resolve({pid,executable:'C:\\Windows\\System32\\cmd.exe',commandLine:'cmd.exe'}):processIdentity(pid),
  profileOccupants
 });
 assert.equal(await recovered.existing('chrome'),null,'the recycled PID must never be attached');
 const second=await recovered.call('openUrl',{browser:'Google Chrome',url:origin+'/two'});
 assert.equal(second.verified,true);
 recovered.processIdentity=processIdentity;
 assert((await recovered.call('listTabs',{browser:'Google Chrome'})).tabs.some(tab=>tab.url===origin+'/two'));
 assert.equal(await fs.stat(path.join(directory,'profile')).then(stat=>stat.isDirectory()),true,'the managed profile was preserved');
});
