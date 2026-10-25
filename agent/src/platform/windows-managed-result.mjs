import {AgentError} from '../errors.mjs';

// These are observations of the owned native host's bounded stderr, not a
// permission grant, automatic retry instruction, or successful tool outcome.
export function assertWindowsNativeResult(result,component){
 if(result?.timedOut||result?.status==='running')throw new AgentError('Windows operation outcome is uncertain. Inspect the existing session before retrying.','WINDOWS_OPERATION_OUTCOME_UNCERTAIN');
 if(result?.exitCode===0)return result;
 const fixedComponent=['UtilityAgent','DesktopAgent','ProcessHost'].includes(component)?component+'.exe':'native-component';
 const lines=(result?.lines??[]).filter(line=>line&&line.kind==='stderr'&&typeof line.text==='string'&&line.text.length<160);
 const marker=result?.exitCode===125?lines.map(line=>/^Personal Commands process host: PROCESS_CREATE_FAILED_(\d{1,6})\s*$/.exec(line.text)).find(Boolean):null;
 if(marker){
  const osError=Number(marker[1]);
  const code=[4551,1260,577].includes(osError)?'WINDOWS_NATIVE_POLICY_BLOCK':osError===2||osError===3?'WINDOWS_NATIVE_COMPONENT_MISSING':'WINDOWS_NATIVE_LAUNCH_DENIED';
  throw new AgentError(code==='WINDOWS_NATIVE_POLICY_BLOCK'?'Windows Application Control or signature policy refused the native component. Use an authorized trusted build; no retry or policy change was performed.':'Windows refused to start the native component.',code,{component:fixedComponent,osError,sessionId:result.sessionId??null,retryPerformed:false});
 }
 throw new AgentError('Windows operation failed. Inspect the original process session for its bounded output.','WINDOWS_OPERATION_FAILED',{component:fixedComponent,exitCode:result?.exitCode??null,sessionId:result?.sessionId??null});
}
