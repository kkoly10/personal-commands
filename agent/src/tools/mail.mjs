import { spawn } from 'node:child_process';
import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';

async function runOsa(script, timeoutMs = 20000) {
  return await new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/osascript', ['-'], { shell: false, stdio: ['pipe','pipe','pipe'] });
    let out='', err=''; const timer=setTimeout(()=>child.kill('SIGTERM'), timeoutMs);
    child.stdout.on('data',d=>out+=d.toString()); child.stderr.on('data',d=>err+=d.toString()); child.on('error',reject);
    child.on('close',code=>{clearTimeout(timer); code===0?resolve(out.trim()):reject(new AgentError(err.trim()||`osascript exited ${code}`,'MAIL_AUTOMATION_FAILED'));});
    child.stdin.end(script);
  });
}
function as(v) { return String(v ?? '').replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\r?\n/g,'" & return & "'); }

export function createMailTools(config) {
  function requireMac(){ if(process.platform!=='darwin') throw new AgentError('Mail.app automation currently requires macOS.','MACOS_REQUIRED'); }

  async function compose(args, doSend=false){
    requireMac();
    const to = Array.isArray(args.to) ? args.to : [args.to].filter(Boolean);
    const cc = Array.isArray(args.cc) ? args.cc : [];
    const bcc = Array.isArray(args.bcc) ? args.bcc : [];
    if (!to.length) throw new AgentError('At least one To recipient is required.','INVALID_ARGUMENT');
    const attachments=[];
    for (const p of args.attachments ?? []) attachments.push(await assertAllowedPath(p,config,{mustExist:true}));
    const recips=(type, items)=>items.map(x=>`make new ${type} recipient at end of ${type} recipients with properties {address:"${as(x)}"}`).join('\n');
    const attach=attachments.map(p=>`make new attachment with properties {file name:POSIX file "${as(p)}"} at after the last paragraph`).join('\n');
    const script=`tell application "Mail"\nset m to make new outgoing message with properties {subject:"${as(args.subject??'')}", content:"${as(args.body??'')}" & return & return, visible:true}\ntell m\n${recips('to',to)}\n${recips('cc',cc)}\n${recips('bcc',bcc)}\n${attach}\n${doSend?'if not (send m) then error "Mail did not accept the send request."':''}\nend tell\nactivate\nend tell`;
    await runOsa(script);
    return { created:true, sent:doSend, deliveryVerified:false, toCount:to.length, ccCount:cc.length, bccCount:bcc.length, attachmentCount:attachments.length, subject:args.subject??'' };
  }

  async function open(){ requireMac(); await runOsa('tell application "Mail" to activate'); return {opened:true}; }
  return { open, composeDraft:(args)=>compose(args,false), send:(args)=>compose(args,true) };
}
