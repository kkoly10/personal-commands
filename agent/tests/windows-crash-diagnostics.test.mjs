import test from 'node:test';import assert from 'node:assert/strict';
import {supervisedCrashQueries,sanitizeCrashDiagnostics,windowsCrashDiagnostics} from '../src/devices/windows-crash-diagnostics.mjs';
const at='2026-10-23T00:51:06.830Z';
const diagnostics={supervisor:{events:[{event:'worker_exited',at,workerPid:16912,exitCode:-1073740791}]}};
const row={eventId:1000,provider:'Application Error',recordId:31,at,application:'node.exe',processId:16912,applicationVersion:'24.15.0.0',module:'node.exe',moduleVersion:'24.15.0.0',exceptionCode:'c0000409',faultOffset:'00000000001abcde'};
test('only bounded supervised abnormal exits can select native Application crash queries',()=>{
 const events=[...Array.from({length:8},(_,i)=>({...diagnostics.supervisor.events[0],workerPid:i+2})),...[0,1,77,78].map(exitCode=>({...diagnostics.supervisor.events[0],exitCode})),{event:'worker_exited',workerPid:2,at:'invalid',exitCode:4},{event:'worker_started',workerPid:2,at,exitCode:4}];
 const q=supervisedCrashQueries({supervisor:{events}});assert.equal(q.length,4);assert.deepEqual(q.map(x=>x.pid),[6,7,8,9]);assert(q.every(x=>Object.keys(x).length===3));
});
test('crash signatures require supervised PID/time, retain useful fields, and exclude private event content',()=>{
 const q=supervisedCrashQueries(diagnostics),r=sanitizeCrashDiagnostics({state:'observed',events:[{...row,message:'PRIVATE_SECRET',commandLine:'PRIVATE_SECRET',path:'PRIVATE_SECRET'}, {...row,processId:3},{...row,at:'2026-10-20T00:00:00Z'}, {...row,application:'other.exe'},{...row,provider:'Other'}]},q);
 assert.equal(r.events.length,1);assert.equal(r.events[0].exceptionCode,'c0000409');assert.equal(r.events[0].processId,16912);assert.equal(r.events[0].correlation,'application_pid_and_time');assert(!JSON.stringify(r).includes('PRIVATE_SECRET'));
});
test('WER time-only candidates are explicitly weaker, malformed or injected fields never escape',()=>{
 const r=sanitizeCrashDiagnostics({state:'observed',limited:true,events:[{...row,eventId:1001,provider:'Windows Error Reporting',processId:7,module:'C:\\PRIVATE_SECRET.dll',faultOffset:'PRIVATE_SECRET',exceptionCode:'PRIVATE_SECRET',applicationVersion:'PRIVATE_SECRET',reportId:'PRIVATE_SECRET'}]},supervisedCrashQueries(diagnostics));
 assert.equal(r.events.length,1);assert.equal(r.events[0].processId,undefined);assert.equal(r.events[0].correlation,'application_and_time_only_not_proven_same_process');assert.equal(r.limited,true);assert(!JSON.stringify(r).includes('PRIVATE_SECRET'));
});
test('absent history avoids native reads; OS denial and malformed output remain diagnostic states',async()=>{
 let reads=0;assert.equal((await windowsCrashDiagnostics({}, {read:async()=>{reads++;}})).state,'no_supervised_crash_in_retained_history');assert.equal(reads,0);
 const denial=await windowsCrashDiagnostics(diagnostics,{read:async q=>{assert.deepEqual(q,supervisedCrashQueries(diagnostics));return {state:'access_denied',message:'PRIVATE_SECRET'};}});assert.deepEqual(denial,{state:'access_denied',reason:'WINDOWS_EVENT_LOG_ACCESS_DENIED'});
 assert.equal((await windowsCrashDiagnostics(diagnostics,{read:async()=>{throw Error('PRIVATE_SECRET');}})).state,'unavailable');
 assert.equal(sanitizeCrashDiagnostics({state:'forged',events:[row]},[]).reason,'INVALID_NATIVE_RESULT');
});
test('overlapping crash windows cannot duplicate one event, and excessive native output stays bounded',()=>{
 const q=supervisedCrashQueries(diagnostics),r=sanitizeCrashDiagnostics({state:'observed',events:[row,row,...Array.from({length:100},(_,i)=>({...row,recordId:i+40}))]},q);
 assert.equal(r.events.filter(e=>e.recordId===31).length,1);assert(r.events.length<=64);assert.equal(r.limited,true);
});
test('concurrent health reads coalesce native work and briefly cache failures without hiding a clock reversal',async()=>{
 let reads=0;const read=async()=>{reads++;await new Promise(r=>setTimeout(r,10));throw Error('owned unavailable service');};
 const results=await Promise.all(Array.from({length:12},()=>windowsCrashDiagnostics(diagnostics,{read,now:100000})));assert.equal(reads,1);assert(results.every(r=>r.state==='unavailable'));
 await windowsCrashDiagnostics(diagnostics,{read,now:100100});assert.equal(reads,1);
 await windowsCrashDiagnostics(diagnostics,{read,now:160001});assert.equal(reads,2);
 await windowsCrashDiagnostics(diagnostics,{read,now:159000});assert.equal(reads,3);
});
test('native Windows crash reader can query Application without arbitrary query arguments or elevation',{skip:process.platform!=='win32',timeout:20000},async()=>{
 const {windowsHelper}=await import('../src/platform/windows.mjs');
 const r=JSON.parse(await windowsHelper('system',JSON.stringify({action:'connection_crashes',failures:[{pid:2147483647,at:new Date().toISOString(),exitCode:4}]})));
 assert.equal(r.state,'observed','actual Application log access must work for this qualification');assert(Array.isArray(r.events));assert(r.events.every(e=>e.application==='node.exe'&&[1000,1001].includes(e.eventId)));assert(r.events.every(e=>e.eventId!==1000||e.processId===2147483647));
});
