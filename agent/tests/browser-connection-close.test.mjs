import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {launchChromium,settleOwnedBrowserChild,assertMacProfileStopped,chromiumExecutable} from '../src/browser/chromium.mjs';
import {spawn} from 'node:child_process';

test('owned browser-child cleanup observes actual exit and escalates an ignored graceful stop',{skip:process.platform==='win32',timeout:10000},async t=>{
 const child=spawn(process.execPath,['-e',"process.on('SIGTERM',()=>{});process.stdout.write('ready');setInterval(()=>{},1000)"],{stdio:['ignore','pipe','ignore']});
 t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
 await new Promise((resolve,reject)=>{child.once('error',reject);child.stdout.once('data',resolve);});
 await settleOwnedBrowserChild(child,{graceMs:100,forceMs:2000});assert.equal(child.signalCode,'SIGKILL');assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});
});
test('Mac profile retirement refuses to certify a live or ambiguous Chrome profile',{skip:process.platform!=='darwin',timeout:20000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-chrome-occupancy-'));let browser;
 t.after(async()=>{await browser?.close();await fs.rm(dir,{recursive:true,force:true});});
 browser=await launchChromium({directory:dir,headless:true});
 const executable=await fs.realpath(await chromiumExecutable());
 await assert.rejects(assertMacProfileStopped(browser.profile,executable),error=>
  ['BROWSER_CLEANUP_UNCONFIRMED','BROWSER_PROFILE_OCCUPANCY_UNKNOWN'].includes(error?.code));
 await browser.close();
 assert.equal(await fs.stat(path.join(dir,'process.json')).then(()=>true,()=>false),false);
});
test('owned browser-child cleanup accepts graceful exit without unnecessary force',{timeout:10000},async t=>{
 const child=spawn(process.execPath,['-e',"process.on('SIGTERM',()=>process.exit(0));process.stdout.write('ready');setInterval(()=>{},1000)"],{stdio:['ignore','pipe','ignore']});
 t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
 await new Promise((resolve,reject)=>{child.once('error',reject);child.stdout.once('data',resolve);});const signals=[],kill=child.kill.bind(child);child.kill=signal=>{signals.push(signal);return kill(signal);};
 await settleOwnedBrowserChild(child);assert.equal(signals.length,1);assert.equal(signals[0],'SIGTERM');assert(child.exitCode!==null||child.signalCode!==null);
});
test('owned cleanup never claims exit when both signals lack an observed process outcome',async()=>{
 const signals=[];await assert.rejects(settleOwnedBrowserChild({exitCode:null,signalCode:null,kill:s=>{signals.push(s);return false;}},{graceMs:0,forceMs:0}),{code:'BROWSER_CLEANUP_UNCONFIRMED'});assert.deepEqual(signals,['SIGTERM','SIGKILL']);
});
test('owned cleanup never signals a child whose exit was already observed',async()=>{
 await settleOwnedBrowserChild({exitCode:0,signalCode:null,kill:()=>assert.fail('already exited child must not receive a signal')});
});

test('lost CDP connection still cleans up the exact browser child owned by this launcher',{timeout:20000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-close-transport-'));let browser;
 t.after(async()=>{
  if(browser){try{await browser.close();}catch{
   // Disposable fixture recovery only: this PID came from the child just
   // launched above, not a persisted/adopted record or the user's browser.
   try{process.kill(browser.pid,'SIGTERM');}catch(e){if(e.code!=='ESRCH')throw e;}
   await delay(100);await browser.close();
  }}await fs.rm(dir,{recursive:true,force:true});
 });
 browser=await launchChromium({directory:dir,headless:true});
 browser.connection.close();
 await assert.doesNotReject(browser.close());
 await assert.rejects(fs.stat(path.join(dir,'process.json')),{code:'ENOENT'});
 assert.throws(()=>process.kill(browser.pid,0),{code:'ESRCH'});
});
test('real CDP loss during close verification still settles only the original owned child',{timeout:20000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-close-mid-read-'));let browser;
 t.after(async()=>{await browser?.close();await fs.rm(dir,{recursive:true,force:true});});
 browser=await launchChromium({directory:dir,headless:true});const send=browser.connection.send.bind(browser.connection);
 browser.connection.send=async(method,...rest)=>{if(method==='Browser.getBrowserCommandLine')browser.connection.close();return send(method,...rest);};
 await browser.close();assert.throws(()=>process.kill(browser.pid,0),{code:'ESRCH'});await assert.rejects(fs.stat(path.join(dir,'process.json')),{code:'ENOENT'});
});
test('owned-child cleanup does not suppress a contradictory browser identity',{timeout:20000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-close-identity-'));let browser,send;
 t.after(async()=>{if(browser){browser.connection.send=send;await browser.close();}await fs.rm(dir,{recursive:true,force:true});});
 browser=await launchChromium({directory:dir,headless:true});send=browser.connection.send.bind(browser.connection);
 browser.connection.send=async(method,...rest)=>method==='Browser.getBrowserCommandLine'?{arguments:['--user-data-dir=unrelated']}:send(method,...rest);
 await assert.rejects(browser.close(),{code:'BROWSER_PROCESS_REPLACED'});assert.doesNotThrow(()=>process.kill(browser.pid,0));
});

test('an adopted browser with lost CDP is reverified and closed without signaling a persisted PID',{timeout:20000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-close-adopted-'));let original,adopted;
 t.after(async()=>{await adopted?.close();await original?.close();await fs.rm(dir,{recursive:true,force:true});});
 original=await launchChromium({directory:dir,headless:true});await original.detach();
 adopted=await launchChromium({directory:dir,headless:true,resume:true});assert.equal(adopted.reconnected,true);assert.equal(adopted.pid,original.pid);
 adopted.connection.close();await assert.doesNotReject(adopted.close());await assert.rejects(fs.stat(path.join(dir,'process.json')),{code:'ENOENT'});
});
