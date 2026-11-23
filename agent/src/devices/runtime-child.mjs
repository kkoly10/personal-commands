import {windowsCloudRuntime} from './windows-cloud-runtime.mjs';
import {windowsProviders} from '../platform/windows.mjs';
import {createHostedRuntime} from './hosted-runtime.mjs';
import extraCatalog from '../../protocol/device-extra-tools.json' with {type:'json'};
import {effectiveAuthorizationConfig} from '../authorization/effective-config.mjs';
import {readLocalControl} from '../authorization/local-consent.mjs';
import {assertWindowsRestartControlsClear} from '../companion/windows-restart-controls.mjs';

const protocol=1;
const safeCode=error=>/^[A-Z][A-Z0-9_]{1,95}$/.test(error?.code??'')?error.code:'RUNTIME_CHILD_FAILED';

// A candidate initially imports code only. In particular it does not construct
// an AgentRuntime, touch the profile, enroll clients or acquire authority.
export function serveRuntimeChild(channel=process){
  let binding=null,adapter=null,permit=null,lastSequence=0,activating=false,prepared=false;
  const activeJobs=new Set();
  const activeControllers=new Map();
  const metadata=async()=>({platform:adapter.agent.config.platform??process.platform,release:adapter.agent.config.release??null,tools:[...adapter.agent.listTools().filter(tool=>tool.availability.supported),...(adapter.browserOnly?[]:extraCatalog)],...(adapter.hostOperation?{nativeTools:adapter.agent.listTools(),registry:[...adapter.agent.registry.values()].map(({name,description,inputSchema,meta})=>({name,description,inputSchema,meta}))}:{}),readiness:await adapter.agent.updateReadinessSnapshot(),observedAt:new Date().toISOString()});
  const send=(request,type,body={})=>new Promise((resolve,reject)=>{
    if(!channel.connected)return reject(Error('IPC disconnected'));
    channel.send({protocol,...binding,sequence:request.sequence,type,...body},error=>error?reject(error):resolve());
  });
  channel.on('message',async(message,authorityHandle)=>{
    if(!message||message.protocol!==protocol||!Number.isSafeInteger(message.generation)||message.generation<1||!/^[a-f0-9]{64}$/.test(message.nonce??'')||!Number.isSafeInteger(message.sequence)||message.sequence<=lastSequence)return;
    if(!binding){if(message.type!=='preflight')return;binding={generation:message.generation,nonce:message.nonce};}
    if(message.generation!==binding.generation||message.nonce!==binding.nonce)return;
    lastSequence=message.sequence;
    try{
      if(message.type==='preflight'){await send(message,'result',{result:{state:'preflight',protocol}});return;}
      if(message.type==='activate'){
        if(adapter||activating)throw Object.assign(Error(),{code:'RUNTIME_ALREADY_ACTIVE'});
        activating=true;
        try{
          adapter=message.hosted?createHostedRuntime(message.config,{channel,deviceToken:message.deviceToken,...message.hosted,authorityHandle}):windowsCloudRuntime(message.config,{deviceToken:message.deviceToken,capabilityProviders:message.config.platform==='win32'?windowsProviders(message.config):[]});
          await adapter.agent.init({pauseRoutines:true});await adapter.prepare?.();activating=false;prepared=true;
          await send(message,'result',{result:{state:'prepared',pid:process.pid}});
        }catch(error){
          // No job or routine was admitted in this generation. Cleanup must
          // finish before exit can authorize the parent to restore old code.
          try{await adapter?.agent.close();await send(message,'error',{error:{code:safeCode(error)}});channel.disconnect();}
          catch{await send(message,'error',{error:{code:'RUNTIME_CANDIDATE_CLEANUP_UNCONFIRMED'}}).catch(()=>{});}
        }
        return;
      }
      if(!adapter||activating)throw Object.assign(Error(),{code:'RUNTIME_CHILD_INACTIVE'});
      if(message.type==='enable'){
        if(!prepared)throw Object.assign(Error(),{code:'RUNTIME_CHILD_NOT_PREPARED'});
        if(message.windowsIdleRestart===true){
          const config=adapter.agent.config;
          await assertWindowsRestartControlsClear(config,config.deviceConnectionStateDir);
          adapter.agent.authority.assertHeld();
        }
        adapter.agent.routines.resumeAdmission();prepared=false;
        await send(message,'result',{result:{state:'active',pid:process.pid,metadata:await metadata()}});return;
      }
      if(message.type==='stopPrepared'){
        if(!prepared||activeJobs.size)throw Object.assign(Error(),{code:'RUNTIME_CANDIDATE_CLEANUP_UNCONFIRMED'});
        if(adapter.authority)adapter.authority.cleanRetirement=true;
        await adapter.agent.close();await send(message,'result',{result:{state:'stopped'}});channel.disconnect();return;
      }
      if(prepared)throw Object.assign(Error(),{code:'RUNTIME_CHILD_NOT_ENABLED'});
      if(message.type==='controlStatus'){
        adapter.agent.authority.assertHeld();
        const effective=await effectiveAuthorizationConfig(adapter.agent.config,adapter.agent.ownerAuthority),selection=await readLocalControl(adapter.agent.config.stateDir);
        adapter.agent.authority.assertHeld();
        await send(message,'result',{result:{configuredMode:adapter.agent.config.mode,effectiveMode:effective.mode,selectionReason:selection.reasonCode,sourceCommit:adapter.agent.config.release?.sourceCommit??null}});return;
      }
      if(message.type==='cancelOperation'){activeControllers.get(message.requestId)?.abort();await send(message,'result',{result:{requested:true}});return;}
      if(message.type==='metadata'){await send(message,'result',{result:await metadata()});return;}
      if(message.type==='call'){
        const {requestId,deadline,principal}=message.invocation?.deviceJob??{};
        if(typeof requestId!=='string'||!requestId||requestId.length>256||!Number.isSafeInteger(deadline)||!/^[a-f0-9]{64}$/.test(principal??'')||message.invocation?.clientId!=='hub-'+principal)throw Object.assign(Error(),{code:'RUNTIME_JOB_METADATA_INVALID'});
        if(activeJobs.has(requestId))throw Object.assign(Error(),{code:'RUNTIME_DUPLICATE_JOB'});
        if(Date.now()>=deadline)throw Object.assign(Error(),{code:'DEVICE_COMMAND_EXPIRED'});
        activeJobs.add(requestId);
        const controller=new AbortController(),deadlineTimer=setTimeout(()=>controller.abort(),Math.max(1,deadline-Date.now()));
        activeControllers.set(requestId,controller);
        try{
          await send(message,'accepted');
          const result=await adapter.call(message.tool,message.args,{clientId:message.invocation.clientId,deviceJob:{requestId,deadline,principal},signal:controller.signal,...(message.invocation.adminJob?{adminJob:message.invocation.adminJob}:{})});
          await send(message,'result',{result});
        }finally{clearTimeout(deadlineTimer);activeJobs.delete(requestId);activeControllers.delete(requestId);}
        return;
      }
      if(message.type==='hostOperation'){
        if(!adapter.hostOperation)throw Object.assign(Error(),{code:'RUNTIME_HOST_OPERATION_UNAVAILABLE'});
        const {requestId,deadline,identity,operation}=message;
        if(typeof requestId!=='string'||!requestId||requestId.length>256||!Number.isSafeInteger(deadline)||Date.now()>=deadline)throw Object.assign(Error(),{code:'RUNTIME_HOST_OPERATION_INVALID'});
        if(activeJobs.has(requestId))throw Object.assign(Error(),{code:'RUNTIME_DUPLICATE_JOB'});
        activeJobs.add(requestId);const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),Math.max(1,deadline-Date.now()));
        activeControllers.set(requestId,controller);
        try{await send(message,'accepted');const result=await adapter.hostOperation(operation,identity,controller.signal);await send(message,'result',{result});}
        finally{clearTimeout(timer);activeJobs.delete(requestId);activeControllers.delete(requestId);}
        return;
      }
      if(message.type==='quiesce'||message.type==='quiesceForShutdown'){
        if(activeJobs.size){await send(message,'result',{result:{decision:'defer',reason:'RUNTIME_BUSY'}});return;}
        const result=await (message.type==='quiesceForShutdown'?adapter.agent.tryQuiesceForShutdown():adapter.agent.tryQuiesceForUpdate());permit=result.permit??null;
        await send(message,'result',{result:{decision:result.decision,...(result.reason?{reason:result.reason}:{}),...(result.readiness?{readiness:result.readiness}:{})}});return;
      }
      if(message.type==='resume'){adapter.agent.resumeAfterUpdateDeferral();permit=null;await send(message,'result',{result:{state:'active'}});return;}
      if(message.type==='retire'||message.type==='retireForShutdown'){
        const result=await (message.type==='retireForShutdown'?adapter.agent.retireForShutdown(permit):adapter.agent.retireForUpdate(permit));permit=null;
        await send(message,'result',{result});
        if(result.decision==='retired'){channel.disconnect();}
        return;
      }
      throw Object.assign(Error(),{code:'RUNTIME_IPC_OPERATION_INVALID'});
    }catch(error){await send(message,'error',{error:{code:safeCode(error)}}).catch(()=>{});}
  });
  // A disconnected parent is unknown outcome. Do not call close(), kill active
  // work, or create a new transport/session. Host recovery must reconcile it.
  channel.on('disconnect',()=>{
    if(!adapter?.authority||adapter.agent.closed)return;
    // Keep the inherited OS lease while existing work drains. New RPC is
    // impossible; routine admission stops. Never force-terminate uncertain work.
    adapter.agent.routines.pauseAdmission();
    let draining=false;
    const drain=async()=>{
      if(draining||activeJobs.size||activating)return;
      draining=true;
      adapter.authority.orphanRetirement=true;
      try{const q=await adapter.agent.tryQuiesceForUpdate();if(q.decision==='quiesced'){const result=await adapter.agent.retireForUpdate(q.permit);if(result.decision==='retired'){clearInterval(timer);process.exitCode=0;}}else await adapter.reportOrphanHold?.(q.reason??'ORPHAN_RUNTIME_BUSY',q.readiness);}
      catch(error){await adapter.reportOrphanHold?.(safeCode(error)).catch(()=>{});}finally{draining=false;adapter.authority.orphanRetirement=false;adapter.agent.routines.pauseAdmission();}
    };
    const timer=setInterval(()=>void drain(),1000);void drain();
  });
}

if(process.send)serveRuntimeChild();
