import {createHash} from 'node:crypto';
import * as z from 'zod/v4';

export const STEP_KEY_STRATEGY='explicit-or-derived-v1';
export function taskStepOperationId(record,clientId,operationId,index,explicit){
 // Older journals did not record a strategy and always generated their keys.
 // Keep that exact mapping on resume so an update cannot repeat an old effect.
 if(record.stepKeyStrategy===STEP_KEY_STRATEGY&&explicit!==undefined)return explicit;
 return createHash('sha256').update(clientId+'\0'+operationId+'\0'+index).digest('hex');
}
const processTools=new Set(['process.exec','shell.exec','terminal.exec','terminal.app_run']);
const signals=new Set(['SIGTERM','SIGINT','SIGKILL','SIGABRT','SIGSEGV','SIGILL','SIGBUS','SIGHUP','SIGPIPE','SIGQUIT']);
const processSchema=z.strictObject({sessionId:z.uuid(),status:z.enum(['running','exited']),exitCode:z.number().int().nullable(),timedOut:z.boolean(),outputComplete:z.boolean(),signal:z.string().max(16).nullable()});
const evidenceSchema=z.strictObject({version:z.literal(1),stepIndex:z.number().int().min(0).max(99),tool:z.string().min(1).max(120),reasonCode:z.enum(['TIMED_OUT','PROCESS_SIGNAL','PENDING_RESULT','NONZERO_EXIT','POSTCONDITION_UNVERIFIED','PRIOR_RESULT_UNAVAILABLE']),observedAt:z.string().max(40),process:processSchema.optional(),recovery:z.strictObject({tool:z.literal('process.read'),args:z.strictObject({sessionId:z.uuid()}),retention:z.literal('BOUNDED_CURRENT_RUNTIME_ONLY'),instruction:z.literal('Read the existing session; do not rerun the failed command to recover output. A missing session does not authorize replay.')}).optional()});
export const validTaskFailure=value=>evidenceSchema.safeParse(value).success;
export function taskFailureEvidence(tool,index,result){
 const reasonCode=result?.priorResultUnavailable===true&&result.executionOutcomeKnown!==true?'PRIOR_RESULT_UNAVAILABLE':result?.timedOut===true?'TIMED_OUT':result?.signal?'PROCESS_SIGNAL':result?.pending===true?'PENDING_RESULT':typeof result?.exitCode==='number'&&result.exitCode!==0?'NONZERO_EXIT':'POSTCONDITION_UNVERIFIED';
 const evidence={version:1,stepIndex:index,tool,reasonCode,observedAt:new Date().toISOString()};
 // Keep no stdout, stderr, command arguments, paths or user-entered values in
 // the durable task journal. The normal owner-checked process reader supplies
 // bounded output only while its original process capture still exists.
 if(processTools.has(tool)&&typeof result?.sessionId==='string'&&z.uuid().safeParse(result.sessionId).success&&['running','exited'].includes(result.status)){
  evidence.process={sessionId:result.sessionId,status:result.status,exitCode:Number.isSafeInteger(result.exitCode)?result.exitCode:null,timedOut:result.timedOut===true,outputComplete:result.outputComplete===true,signal:signals.has(result.signal)?result.signal:null};
  evidence.recovery={tool:'process.read',args:{sessionId:result.sessionId},retention:'BOUNDED_CURRENT_RUNTIME_ONLY',instruction:'Read the existing session; do not rerun the failed command to recover output. A missing session does not authorize replay.'};
 }
 return evidence;
}

export function taskStepFailed(tool,result){
 // Reading a previous command's exit code is a successful observation, not
 // another execution. A caller can require exitCode===0 in completionChecks.
 const observation=tool==='process.read'||tool==='terminal.read';
 return Boolean(processTools.has(tool)&&result?.priorResultUnavailable===true&&result.executionOutcomeKnown!==true||
  !observation&&(result?.timedOut===true||result?.signal||typeof result?.exitCode==='number'&&result.exitCode!==0)||
  result?.pending===true||result?.success===false||result?.executionVerified===false||
  result?.verified===false&&['ui.set_text','filesystem.move','browser.navigate','browser.switch_tab','git.push'].includes(tool));
}
