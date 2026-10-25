import * as z from 'zod/v4';
const names=new Set(['process.exec','shell.exec','terminal.exec','terminal.app_run']);
const signals=new Set(['SIGTERM','SIGINT','SIGKILL','SIGABRT','SIGSEGV','SIGILL','SIGBUS','SIGHUP','SIGPIPE','SIGQUIT']);
export const isCommandTool=name=>names.has(name);
const schema=z.strictObject({version:z.literal(1),successful:z.boolean(),exitCode:z.number().int().nullable(),timedOut:z.boolean(),pending:z.boolean(),signal:z.string().max(16).nullable(),status:z.enum(['running','exited','unknown']),sessionId:z.uuid().optional()});
export const validCommandOutcome=value=>schema.safeParse(value).success&&(!value.successful||value.exitCode===0&&!value.timedOut&&!value.pending&&value.signal===null&&value.status!=='running');
export function commandOutcome(tool,result){
 if(!isCommandTool(tool))return undefined;
 const status=['running','exited'].includes(result?.status)?result.status:'unknown';
 const exitCode=Number.isSafeInteger(result?.exitCode)?result.exitCode:null;
 return {version:1,successful:exitCode===0&&!result?.timedOut&&!result?.signal&&!result?.pending&&status!=='running'&&result?.executionVerified!==false&&result?.success!==false,
  exitCode,timedOut:result?.timedOut===true,pending:result?.pending===true,signal:signals.has(result?.signal)?result.signal:result?.signal?'UNKNOWN_SIGNAL':null,status,
  ...(z.uuid().safeParse(result?.sessionId).success?{sessionId:result.sessionId}:{})};
}
export function replayCommandOutcome(outcome){
 if(!outcome)return {};
 return {exitCode:outcome.exitCode,timedOut:outcome.timedOut,signal:outcome.signal,pending:outcome.pending,status:outcome.status,executionOutcomeKnown:true,executionVerified:outcome.successful,
  ...(outcome.sessionId?{sessionId:outcome.sessionId}:{}),originalOutputIncluded:false,observationScope:'HISTORICAL_COMMAND_OUTCOME'};
}
