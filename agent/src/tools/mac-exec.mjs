import {spawn} from 'node:child_process';
import {AgentError} from '../errors.mjs';
import {StringDecoder} from 'node:string_decoder';

// All Apple Events and small native CLI operations must settle even if a
// paused macOS helper ignores SIGTERM. Never terminate unrelated PIDs.
export function macExecFile(executable,args,{input=null,timeoutMs=15000,
  graceMs=700,maxOutputBytes=1024*1024,allowFailure=false,env=process.env,spawnProcess=spawn}={}) {
  return new Promise((resolve,reject)=>{
    let child,timeout=null,escalation=null,settled=false,timedOut=false,overLimit=false;
    let stdout='',stderr='',total=0;
    function clear(){if(timeout)clearTimeout(timeout);if(escalation)clearTimeout(escalation);}
    function finish(error,result){
      if(settled)return;settled=true;clear();
      if(error)reject(error);else resolve(result);
    }
    function signal(sig){if(child?.pid){try{child.kill(sig);}catch{ /* process already exited */ }}}
    try {
      child=spawnProcess(executable,args,{shell:false,stdio:[input==null?'ignore':'pipe','pipe','pipe'],env});
    }catch(error){return finish(new AgentError('Native process could not launch.','MAC_COMMAND_LAUNCH_FAILED',{executable,cause:error.code??'UNKNOWN'}));}
    function cancel(reason){
      if(timedOut||overLimit||settled)return;
      if(reason==='timeout')timedOut=true;else overLimit=true;
      signal('SIGTERM');
      escalation=setTimeout(()=>{
        signal('SIGKILL');
        finish(new AgentError(
          timedOut?'Native command timed out and was stopped.':'Native command output exceeded its bounded limit.',
          timedOut?'MAC_COMMAND_TIMEOUT':'MAC_COMMAND_OUTPUT_LIMIT',{executable,timeoutMs}
        ));
      },Math.max(100,Math.min(graceMs,2000)));
      escalation.unref?.();
    }
    timeout=setTimeout(()=>cancel('timeout'),timeoutMs);
    function receive(key){
      const decoder=new StringDecoder('utf8');
      const stream=key==='stdout'?child.stdout:child.stderr;
      stream?.on('end',()=>{const tail=decoder.end();if(!settled&&!overLimit&&!timedOut){if(key==='stdout')stdout+=tail;else stderr+=tail;}});
      return chunk=>{
        const part=decoder.write(chunk),bytes=chunk.length;
        total+=bytes;
        if(total>maxOutputBytes) {
          if(!overLimit&&!timedOut)cancel('output');
          return;
        }
        if(key==='stdout')stdout+=part;else stderr+=part;
      };
    }
    child.stdout?.on('data',receive('stdout'));
    child.stderr?.on('data',receive('stderr'));
    child.on('error',error=>finish(new AgentError('Native command failed to launch or run.',
      'MAC_COMMAND_FAILED',{executable,cause:error.code??'UNKNOWN'})));
    child.on('close',(code,signal)=>{
      if(timedOut||overLimit)return finish(new AgentError(
        timedOut?'Native command exceeded the allowed execution time.':'Native command output exceeded the safe output limit.',
        timedOut?'MAC_COMMAND_TIMEOUT':'MAC_COMMAND_OUTPUT_LIMIT',{executable,timeoutMs}));
      if(code!==0&&!allowFailure)return finish(new AgentError(stderr.trim()||'Native command failed.',
        'MAC_COMMAND_FAILED',{executable,code,signal}));
      finish(null,{stdout,stderr,code,signal});
    });
    if(input!=null&&child.stdin){
      // A process that exits before consuming stdin must not crash the agent with EPIPE.
      child.stdin.on('error',()=>{});
      child.stdin.end(String(input));
    }
  });
}
