// Output is evidence of a prompt, not proof of the kernel's current wait state.
// Never infer "waiting for input" merely from silence, or auto-answer a prompt.
import {truncateUtf8} from './utils.mjs';
export function terminalActivity(session,now=Date.now(),maximumPartialBytes=4096){
 const lastOutputAt=session.lastOutputAt??null,lastInputAt=session.lastInputAt??null;
 const partialOutput=Object.entries(session.partialOutput??{}).filter(([,r])=>r.text).map(([stream,r])=>{const clipped=truncateUtf8(r.text,maximumPartialBytes);return {stream,...r,text:clipped.text,previewTruncated:clipped.truncated};});
 if(session.status!=='running')return {state:'finished',waitingForInput:'not_observed',confidence:'observed_exit',lastOutputAt,lastInputAt,partialOutput};
 const tail=[...(session.lines??[]).slice(-2).map(l=>l.text),...partialOutput.map(r=>r.text)].join('\n').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').slice(-4096).trimEnd();
 const laterOutput=session.outputSequence!==undefined?session.outputSequence>(session.inputSequence??-1):(lastInputAt===null||lastOutputAt>lastInputAt);
 const fresh=lastOutputAt!==null&&laterOutput&&!partialOutput.some(r=>r.lineTruncated||r.previewTruncated);
 let promptKind=null;
 if(fresh&&session.interactive){
  if(/(?:password|passphrase|verification code|one.time code|pin)\s*:?$/i.test(tail))promptKind='sensitive';
  else if(/(?:\[[yYnN](?:\/[yYnN])?\]|\([yYnN]\/[yYnN]\)|press (?:enter|return)|continue\?)\s*[:?]?$/i.test(tail))promptKind='confirmation';
  else if(/(?:^|\n)[^\n]{0,160}[#$%>]\s*$/.test(tail))promptKind='shell';
  else if(/(?:^|\n)[^\n]{1,160}[:?]\s*$/.test(tail))promptKind='question';
 }
 return {state:promptKind?'prompt_observed':lastInputAt!==null&&!fresh?'input_submitted':'running',waitingForInput:promptKind?'possible':'not_observed',confidence:promptKind?'output_heuristic_not_os_wait_proof':'unknown',promptKind,lastOutputAt,lastInputAt,quietForMs:lastOutputAt===null?null:Math.max(0,now-lastOutputAt),partialOutput,transport:session.inputTransport==='pty'?'pty':'pipes_not_a_pty',automaticInput:false};
}
