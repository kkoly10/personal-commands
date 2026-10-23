import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {calcRefresh} from '../src/documents/codecs/calc-refresh.mjs';
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-calc-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return {attempt:root,input:path.join(root,'input Québec " &.xlsx'),output:path.join(root,'out.xlsx')};}
test('Calc refresh initializes a fresh owned profile then refreshes actual pivots with document macros/updates disabled',async t=>{
 const f=await fixture(t),calls=[];let macro;
 const run=async(exe,args,meta)=>{calls.push({exe,args,meta});if(meta.phase==='calc-refresh'){const profile=fileURLToPath(args[0].slice('-env:UserInstallation='.length));macro=await fs.readFile(path.join(profile,'user/basic/Standard/PCRecalculate.xba'),'utf8');}};
 await calcRefresh('/owned/soffice',{...f,env:{OWNED:'1'},run});
 assert.equal(calls.length,2);assert.equal(calls[0].meta.phase,'calc-profile');assert.ok(calls[0].args.includes('--terminate_after_init'));assert.equal(calls[1].meta.phase,'calc-refresh');assert.equal(calls[0].args[0],calls[1].args[0]);assert.ok(calls[1].args.includes('macro:///Standard.PCRecalculate.Main()'));
 assert.ok(macro.includes('getDataPilotTables()'));assert.ok(macro.includes('.refresh()'));assert.ok(macro.includes('Name=&quot;MacroExecutionMode&quot;:props(2).Value=0'));assert.ok(macro.includes('Name=&quot;UpdateDocMode&quot;:props(3).Value=0'));assert.ok(macro.includes('Value=False'));assert.ok(macro.includes('%22%20&amp;.xlsx'));assert.ok(!macro.includes('--accept'));assert.equal(calls[1].meta.env.OWNED,'1');
 const first=calls[0].args[0];await calcRefresh('/owned/soffice',{...f,run});assert.notEqual(calls[2].args[0],first);
});
test('Calc macro failure cannot be accepted because the process returned exit zero',async t=>{
 const f=await fixture(t);await assert.rejects(calcRefresh('/owned/soffice',{...f,run:async(_exe,_args,meta)=>{if(meta.phase==='calc-refresh'){const macro=await fs.readFile(path.join(f.attempt,(await fs.readdir(f.attempt)).find(n=>n.startsWith('calc-profile-')),'user/basic/Standard/PCRecalculate.xba'),'utf8');const escaped=macro.match(/Open &quot;([^<]+)&quot; For Output/)[1];await fs.writeFile(escaped.replaceAll('&amp;','&'),'1004: owned test failure');}}}),/OFFICE_CALC_REFRESH_FAILED:1004/);
});
test('Calc initialization failure never proceeds to application effects',async t=>{
 const f=await fixture(t);let n=0;await assert.rejects(calcRefresh('/owned/soffice',{...f,run:async()=>{n++;throw Error('OFFICE_RENDER_OUTCOME_UNCERTAIN');}}),/OUTCOME_UNCERTAIN/);assert.equal(n,1);
});
