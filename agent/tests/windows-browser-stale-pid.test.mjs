import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {WindowsBrowser} from '../src/platform/windows-browser.mjs';

async function fixture(t,{identity,occupancy}={}){
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-stale-browser-'));
 t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));
 const directory=path.join(stateDir,'browsers','chrome');
 const profile=path.join(directory,'profile');
 await fs.mkdir(profile,{recursive:true});
 const record={pid:6920,endpoint:'ws://127.0.0.1:1234/devtools/browser/fixture'};
 const recordFile=path.join(directory,'connection.json');
 await fs.writeFile(recordFile,JSON.stringify(record));
 const portFile=path.join(profile,'DevToolsActivePort');
 await fs.writeFile(portFile,'1234\n/devtools/browser/fixture\n');
 const calls=[];
 const browser=new WindowsBrowser({stateDir},{processIdentity:async pid=>{calls.push(['identity',pid]);return identity??{pid,name:'cmd.exe',executable:'/unrelated/cmd.exe',commandLine:'cmd.exe'};},profileOccupants:async(name,observedProfile)=>{calls.push(['occupants',name,observedProfile]);return occupancy??{complete:true,pids:[]};}});
 browser.executable=async()=>'/installed/chrome.exe';
 return {browser,calls,record,recordFile,portFile,profile};
}

test('recycled browser PID is never attached and a verified idle profile is eligible for reopening',async t=>{
 const f=await fixture(t);
 assert.equal(await f.browser.existing('chrome'),null);
 await assert.rejects(f.browser.call('listTabs',{browser:'Google Chrome'}),{code:'BROWSER_NOT_OPEN'});
 assert.deepEqual(f.calls.map(call=>call[0]),['identity','occupants','identity','occupants']);
 assert.equal(await fs.readFile(f.recordFile,'utf8'),JSON.stringify(f.record));
 assert.equal(await fs.readFile(f.portFile,'utf8'),'1234\n/devtools/browser/fixture\n');
});

test('a live managed-profile owner or incomplete occupancy blocks stale-record recovery',async t=>{
 const occupied=await fixture(t,{occupancy:{complete:true,pids:[7100]}});
 await assert.rejects(occupied.browser.existing('chrome'),{code:'BROWSER_PROCESS_REPLACED'});
 assert.equal(await fs.readFile(occupied.recordFile,'utf8'),JSON.stringify(occupied.record));
 const unknown=await fixture(t,{occupancy:{complete:false,pids:[]}});
 await assert.rejects(unknown.browser.existing('chrome'),{code:'BROWSER_PROFILE_OCCUPANCY_UNKNOWN'});
 const unavailable=await fixture(t);
 unavailable.browser.profileOccupants=async()=>{throw Error('WMI unavailable');};
 await assert.rejects(unavailable.browser.existing('chrome'),{code:'BROWSER_PROFILE_OCCUPANCY_UNKNOWN'});
});

test('a matching live browser keeps its exact saved endpoint without occupancy fallback',async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-stale-browser-valid-'));
 t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));
 const directory=path.join(stateDir,'browsers','chrome'),profile=path.join(directory,'profile');
 await fs.mkdir(profile,{recursive:true});
 const record={pid:6920,endpoint:'ws://127.0.0.1:1234/devtools/browser/fixture'};
 await fs.writeFile(path.join(directory,'connection.json'),JSON.stringify(record));
 await fs.writeFile(path.join(profile,'DevToolsActivePort'),'1234\n/devtools/browser/fixture\n');
 const browser=new WindowsBrowser({stateDir},{processIdentity:async()=>({pid:6920,executable:'/installed/chrome.exe',commandLine:'chrome --user-data-dir='+profile}),profileOccupants:async()=>{throw Error('must not scan an already verified process');}});
 browser.executable=async()=>'/installed/chrome.exe';
 assert.deepEqual(await browser.existing('chrome'),record);
 browser.processIdentity=async()=>({pid:6920,executable:'/installed/chrome.exe',commandLine:'chrome "--user-data-dir='+profile+'"'});
 assert.deepEqual(await browser.existing('chrome'),record);
 browser.processIdentity=async()=>({pid:6920,executable:'/installed/chrome.exe',commandLine:'chrome --user-data-dir='+profile+'-foreign'});
 browser.profileOccupants=async()=>({complete:true,pids:[]});
 assert.equal(await browser.existing('chrome'),null,'a profile-path prefix is not ownership of the managed profile');
});
