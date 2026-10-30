// Disposable IPC fixture. It imports the production handler and handoff
// implementation; only the host cleanup result/release verifier are gated.
import fs from 'node:fs/promises';
import path from 'node:path';
import {installBrowserServiceSignalHandlers} from '../../src/companion/browser-installed-entry.mjs';
import {initializeSupervisorChild,watchSupervisorParent,attachSupervisorHost,requestSupervisorHandoff,supervisorHandoffFile} from '../../src/companion/supervisor-handoff.mjs';
const [mode,root]=process.argv.slice(2),deviceId='89102347-6961-4ced-9b3f-d0bda69f46f6';
const send=value=>new Promise((resolve,reject)=>process.send(value,error=>error?reject(error):resolve()));
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
const retirement=deferred(),handoff=deferred(),serviceClose=deferred();let calls=0;
initializeSupervisorChild({kind:'browser',nonce:'a'.repeat(64),sourceCommit:'b'.repeat(40),digest:'c'.repeat(64),deviceId,treeDigest:'d'.repeat(64)});watchSupervisorParent();
const bootstrap={stateDir:root,connection:{deviceId},releaseTrust:{accountId:'a'.repeat(64),channel:'owner-development'}};
const host={config:{},retireOrphanedSupervisor:async()=>{calls++;await send({event:'retirement-entered',calls});if(mode==='reject')throw Object.assign(Error(),{code:'FIXTURE_RETIREMENT_UNKNOWN'});if(mode==='defer')return {closed:false};if(mode==='unknown')return {};const result=await retirement.promise;await send({event:'retirement-result',closed:result.closed,calls});return result;},closeForHandoff:async()=>{await send({event:'handoff-close-entered'});const result=await handoff.promise;host.closed=result.closed;return result;},close:async()=>{await send({event:'service-close-entered'});if(mode==='close-reject')throw Object.assign(Error(),{code:'FIXTURE_CLOSE_UNKNOWN'});if(mode==='close-defer')return {closed:false};if(mode==='close-unknown')return {};return serviceClose.promise;}};
attachSupervisorHost(host,{bootstrap});const closeService=installBrowserServiceSignalHandlers(host);
process.on('message',async message=>{
 if(message.action==='signal'){process.emit(message.signal??'SIGTERM');return;}
 if(message.action==='release'){retirement.resolve({closed:true});return;}
 if(message.action==='finish-service'){void closeService().then(result=>send({event:'finish-service-result',closed:result?.closed??null}));return;}
 if(message.action==='release-service-close'){serviceClose.resolve({closed:true});return;}
 if(message.action==='status'){await send({event:'status',calls,connected:process.connected});return;}
 if(message.action==='handoff'){
  void requestSupervisorHandoff(host,{select:async()=>({root:path.join(root,'target'),sourceCommit:'e'.repeat(40),digest:'f'.repeat(64),treeDigest:'0'.repeat(64)}),sendMessage:async()=>{const r=JSON.parse(await fs.readFile(supervisorHandoffFile(bootstrap),'utf8'));await send({event:'handoff-sent',phase:r.phase});}}).catch(async()=>{await send({event:'handoff-rejected'});});return;
 }
 if(message.action==='release-handoff'){handoff.resolve(message.closed===false?{closed:false,reason:'FIXTURE_BUSY'}:{closed:true});return;}
 if(message.action==='reject-handoff'){handoff.reject(Object.assign(Error(),{code:'FIXTURE_HANDOFF_UNKNOWN'}));return;}
 // Only the disposable test fixture uses this explicit cleanup command.
 if(message.action==='fixture-cleanup')process.exit(0);
});
await send({event:'ready',pid:process.pid,mode});
