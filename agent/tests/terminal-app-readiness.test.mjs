import test from 'node:test';
import assert from 'node:assert/strict';
import {createTerminalTools,terminalCommandCompletion} from '../src/tools/terminal.mjs';
import {AgentError} from '../src/errors.mjs';
import {tempConfig} from './helpers.mjs';

const marker='PC_TERMINAL_fixture123__';
const command="printf 'PC_TERMINAL_OUTPUT_TEST_OK\\n'";
function harness(config,{firstCount='1',afterLaunchCount='1',openFailure=false,submitFailure=false,
  readOutput=marker+':0\n',exitCode=0}={}){
 const calls=[],attempts={count:0,submit:0,read:0,open:0};
 const appRunner=async(executable,args,options)=>{
  const script=String(args.at(-1));
  calls.push({executable,args,timeoutMs:options.timeoutMs});
  if(executable==='/usr/bin/open'){
   attempts.open++;
   assert.deepEqual(args,['-n','-a','Terminal']);
   if(openFailure)throw new AgentError('new Terminal unavailable','MAC_COMMAND_TIMEOUT');
   return {stdout:'',stderr:'',code:0};
  }
  assert.equal(executable,'/usr/bin/osascript');
  if(script.includes('get count of windows')){
   attempts.count++;
   if(firstCount==='TIMEOUT'&&attempts.count===1)throw new AgentError('readiness timeout','MAC_COMMAND_TIMEOUT');
   return {stdout:(attempts.open>0?afterLaunchCount:firstCount)+'\n',stderr:'',code:0};
  }
  if(script.includes('to do script ')){
   attempts.submit++;
   if(submitFailure)throw new AgentError('submission timeout','MAC_COMMAND_TIMEOUT');
   assert.match(script,/printf/);
   assert.match(script,/PC_TERMINAL_fixture123__/);
   return {stdout:'tab 1 of window id 12345\n',stderr:'',code:0};
  }
  if(script.includes('get contents of tab')){
   attempts.read++;
   return {stdout:readOutput,stderr:'',code:0};
  }
  throw Error('Unexpected invocation '+script);
 };
 const tool=createTerminalTools(config,{}, {appRunner,createMarker:()=>marker,wait:async()=>{}});
 return {tool,calls,attempts};
}

test('completion marker is not confused with input echo containing %d',()=>{
 assert.equal(terminalCommandCompletion("printf '\\n"+marker+":%d\\n'\n",marker),null);
 assert.equal(terminalCommandCompletion("prompt\n"+marker+":0\nprompt\n",marker),0);
 assert.equal(terminalCommandCompletion("prompt\n"+marker+":7\nprompt\n",marker),7);
 assert.throws(()=>terminalCommandCompletion(marker+':0','unexpected'),e=>e.code==='TERMINAL_MARKER_INVALID');
});

test('healthy Terminal executes user command once and confirms actual shell exit code',{skip:process.platform!=='darwin'},async()=>{
 const c=await tempConfig();const h=harness(c);
 const result=await h.tool.appRun({cwd:c.__root,command});
 assert.equal(result.opened,true);
 assert.equal(result.commandSubmitted,true);
 assert.equal(result.executionVerified,true);
 assert.equal(result.completed,true);
 assert.equal(result.success,true);
 assert.equal(result.exitCode,0);
 assert.equal(h.attempts.open,0,'do not spawn a duplicate GUI when responsive');
 assert.equal(h.attempts.submit,1);
 assert.equal(h.attempts.read,1);
});

test('stale GUI triggers a new normal Terminal instance and executes the command after recovery',{skip:process.platform!=='darwin'},async()=>{
 const c=await tempConfig();const h=harness(c,{firstCount:'TIMEOUT'});
 const result=await h.tool.appRun({cwd:c.__root,command});
 assert.equal(result.launchedFresh,true);
 assert.equal(result.executionVerified,true);
 assert.equal(h.attempts.open,1);
 assert.equal(h.attempts.submit,1);
});

test('failure to create a new working Terminal window does not submit any command',{skip:process.platform!=='darwin'},async()=>{
 const c=await tempConfig();const h=harness(c,{firstCount:'TIMEOUT',openFailure:true});
 await assert.rejects(h.tool.appRun({cwd:c.__root,command}),e=>
   e.code==='TERMINAL_APP_UNRESPONSIVE'&&e.details.commandSubmitted===false);
 assert.equal(h.attempts.submit,0);
});

test('Terminal new instance launched but not ready is not falsely reported as operational',{skip:process.platform!=='darwin'},async()=>{
 const c=await tempConfig();const h=harness(c,{firstCount:'0',afterLaunchCount:'0'});
 await assert.rejects(h.tool.appRun({cwd:c.__root,command}),e=>
   e.code==='TERMINAL_APP_UNRESPONSIVE'&&e.details.commandSubmitted===false);
 assert.equal(h.attempts.open,1);
 assert.equal(h.attempts.submit,0);
});

test('submission-timeout uncertainty never causes blind duplicate command execution',{skip:process.platform!=='darwin'},async()=>{
 const c=await tempConfig();const h=harness(c,{submitFailure:true});
 await assert.rejects(h.tool.appRun({cwd:c.__root,command}),e=>
   e.code==='TERMINAL_APP_EXECUTION_UNCERTAIN'&&e.details.commandSubmitted==='uncertain');
 assert.equal(h.attempts.submit,1);
 assert.equal(h.attempts.read,0);
});

test('long-running commands report pending rather than falsely complete',{skip:process.platform!=='darwin'},async()=>{
 const c=await tempConfig();const h=harness(c,{readOutput:'shell still running'});
 const result=await h.tool.appRun({cwd:c.__root,command});
 assert.equal(result.executionVerified,false);
 assert.equal(result.completed,false);
 assert.equal(result.pending,true);
 assert.equal(h.attempts.submit,1);
 assert.equal(h.attempts.read,16);
});

test('nonzero shell exit is verified as an actual failure, not a successful app_run task',{skip:process.platform!=='darwin'},async()=>{
 const c=await tempConfig();const h=harness(c,{readOutput:marker+':7\n'});
 const result=await h.tool.appRun({cwd:c.__root,command:'false'});
 assert.equal(result.executionVerified,true);
 assert.equal(result.exitCode,7);
 assert.equal(result.success,false);
});

test('empty commands are rejected before opening a Terminal instance',{skip:process.platform!=='darwin'},async()=>{
 const c=await tempConfig();const h=harness(c);
 await assert.rejects(h.tool.appRun({cwd:c.__root,command:'   '}),e=>e.code==='INVALID_ARGUMENT');
 assert.equal(h.calls.length,0);
});
