import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {launchChromium} from '../src/browser/chromium.mjs';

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

test('an adopted browser with lost CDP is reverified and closed without signaling a persisted PID',{timeout:20000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-close-adopted-'));let original,adopted;
 t.after(async()=>{await adopted?.close();await original?.close();await fs.rm(dir,{recursive:true,force:true});});
 original=await launchChromium({directory:dir,headless:true});await original.detach();
 adopted=await launchChromium({directory:dir,headless:true,resume:true});assert.equal(adopted.reconnected,true);assert.equal(adopted.pid,original.pid);
 adopted.connection.close();await assert.doesNotReject(adopted.close());await assert.rejects(fs.stat(path.join(dir,'process.json')),{code:'ENOENT'});
});
