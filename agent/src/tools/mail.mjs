import {macExecFile} from './mac-exec.mjs';
import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';
import { createMacTools } from './mac.mjs';
import { nativeUI } from '../native-ui.mjs';
import {assertSafeTransferFile} from '../sensitive-material.mjs';
import {createMailReadTools} from './mail-read.mjs';

export async function runOsa(script,timeoutMs=20000,{runner=macExecFile}={}){
  try{
    const result=await runner('/usr/bin/osascript',['-'],
      {input:String(script),timeoutMs,maxOutputBytes:256*1024});
    return result.stdout.trim();
  }catch(error){
    const code=error?.code==='MAC_COMMAND_TIMEOUT'?'MAIL_AUTOMATION_TIMEOUT':'MAIL_AUTOMATION_FAILED';
    // Never include the generated AppleScript: it may contain email recipients
    // and message contents.
    throw new AgentError(code==='MAIL_AUTOMATION_TIMEOUT'?
      'Apple Mail did not respond before the bounded timeout.':
      'Apple Mail automation failed.',code,{cause:error?.code??'UNKNOWN'});
  }
}

function as(v) { return String(v ?? '').replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\r?\n/g,'" & return & "'); }

export async function ensureMailWindow({activate,frontmost,snapshot,openViewer,
  wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  await activate();
  let viewerAttempted=false,viewerError=null;
  for(let attempt=0;attempt<18;attempt++){
    let front;
    try{front=await frontmost();}
    catch(error){
      if(!['WINDOW_MISSING','APP_NOT_RUNNING'].includes(error?.code))throw error;
      front=null;
    }
    if(front?.app==='Mail'){
      try{
        const view=await snapshot();
        // A crash dialog or empty toolbar also contains enabled buttons.
        // Require recognizable Mail viewer/composer controls, not generic AX.
        const actionable=(view?.elements??[]).some(e=>e.enabled!==false&&(
          e.identifier==='MailboxesOutlineView'||e.identifier==='Mail.messageList'||
          e.identifier==='Mail.subjectField'||
          (e.role==='AXButton'&&e.description==='New Message')||
          (e.role==='AXOutline'&&e.description==='mailboxes')||
          (e.role==='AXTable'&&e.description==='messages')));
        if(view?.window&&actionable)
          return {opened:true,app:'Mail',windowReady:true,verified:true,
            viewerCreated:viewerAttempted,recoveredAfterPoll:attempt>0};
      }catch(error){
        if(!['WINDOW_MISSING','APP_NOT_RUNNING'].includes(error?.code))throw error;
      }
      // A running Mail process is not evidence of a usable viewer. Open one
      // only once after a short startup grace period; never retry uncertain UI clicks.
      if(attempt>=4&&!viewerAttempted){
        viewerAttempted=true;
        try{await openViewer();}catch(error){viewerError=error?.code??'UNKNOWN';}
      }
    }
    if(attempt<17)await wait(180);
  }
  throw new AgentError('Apple Mail did not expose a usable viewer window.',
    'MAIL_WINDOW_UNAVAILABLE',{viewerAttempted,viewerError});
}

export function createMailTools(config,{
  mac=createMacTools(config),snapshotNative=nativeUI,
  wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),runScript=runOsa,readDraft=createMailReadTools(config).draftStatus
}={}) {
  function requireMac(){ if(process.platform!=='darwin') throw new AgentError('Mail.app automation currently requires macOS.','MACOS_REQUIRED'); }

  async function compose(args, doSend=false){
    requireMac();
    const to = Array.isArray(args.to) ? args.to : [args.to].filter(Boolean);
    const cc = Array.isArray(args.cc) ? args.cc : [];
    const bcc = Array.isArray(args.bcc) ? args.bcc : [];
    if (!to.length) throw new AgentError('At least one To recipient is required.','INVALID_ARGUMENT');
    const from=args.from;
    if(from!==undefined&&(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(from)||from.length>255))throw new AgentError('Sender must be a configured email address.','INVALID_ARGUMENT');
    const attachments=[];
    const budget={bytes:0};
    for (const p of args.attachments ?? []) {
      const file=await assertAllowedPath(p,config,{mustExist:true});
      await assertSafeTransferFile(file,{name:String(p).split(/[\\/]/).at(-1),budget});
      attachments.push(file);
    }
    const recips=(type, items)=>items.map(x=>`make new ${type} recipient at end of ${type} recipients with properties {address:"${as(x)}"}`).join('\n');
    const attach=attachments.map(p=>`make new attachment with properties {file name:POSIX file "${as(p)}"} at after the last paragraph`).join('\n');
    const senderCheck=from?`set senderFound to false\nrepeat with a in every account\nif enabled of a then\nset senderAddresses to get email addresses of a\nif senderAddresses contains "${as(from)}" then set senderFound to true\nend if\nend repeat\nif not senderFound then error "Configured sender account not found"\n`:'';
    const senderProperty=from?`, sender:"${as(from)}"`:'';
    const script=`tell application "Mail"\n${senderCheck}set m to make new outgoing message with properties {subject:"${as(args.subject??'')}", content:"${as(args.body??'')}" & return & return, visible:true${senderProperty}}\nset nativeDraftId to id of m\ntell m\n${recips('to',to)}\n${recips('cc',cc)}\n${recips('bcc',bcc)}\n${attachments.length?'tell content\n'+attach+'\nend tell':''}\n${doSend?'if not (send m) then error "Mail did not accept the send request."':''}\nend tell\nactivate\nreturn nativeDraftId as text\nend tell`;
    const raw=String(await runScript(script)??'').trim(),nativeDraftId=/^[1-9][0-9]*$/.test(raw)&&Number.isSafeInteger(Number(raw))?Number(raw):null;
    const result={created:true,sent:doSend,submissionAccepted:doSend,deliveryVerified:false,nativeDraftId,draftObserved:false,draftPayloadVerified:false,attachmentsVerified:attachments.length===0,toCount:to.length,ccCount:cc.length,bccCount:bcc.length,attachmentCount:attachments.length,selectedSender:from??null,subject:args.subject??''};
    if(!doSend&&nativeDraftId){try{const actual=await readDraft({messageId:nativeDraftId});const norm=s=>String(s).replace(/\r\n?/g,'\n'),addresses=xs=>JSON.stringify(xs.map(x=>x.trim().toLowerCase()).sort());const body=norm(args.body??''),observed=norm(actual.body);result.draftObserved=actual.messageId===nativeDraftId;result.draftPayloadVerified=result.draftObserved&&actual.subject===(args.subject??'')&&(observed===body||observed===body+'\n\n')&&addresses(actual.to)===addresses(to)&&addresses(actual.cc)===addresses(cc)&&addresses(actual.bcc)===addresses(bcc)&&(!from||String(actual.sender).toLowerCase().includes('<'+from.toLowerCase()+'>')||String(actual.sender).toLowerCase()===from.toLowerCase());result.draftSha256=actual.sourceSha256;result.verificationReason=result.draftPayloadVerified?'EXACT_DRAFT_PAYLOAD_OBSERVED':'DRAFT_PAYLOAD_MISMATCH';}catch(error){result.verificationReason=error.code??'MAIL_DRAFT_READBACK_FAILED';}}
    else if(!doSend)result.verificationReason='MAIL_DRAFT_HANDLE_UNAVAILABLE';
    return result;
  }

  async function open(){
    requireMac();
    return ensureMailWindow({
      activate:()=>runOsa('tell application "Mail" to activate'),
      frontmost:()=>mac.frontmost(),
      snapshot:()=>snapshotNative({action:'snapshot',app:'Mail',includeValues:false,maxElements:160}),
      openViewer:()=>mac.menuClick({expectedApp:'Mail',menu:'File',item:'New Viewer Window'}),
      wait
    });
  }
  return { open, composeDraft:(args)=>compose(args,false), send:(args)=>compose(args,true) };
}
