import {validationExitCode} from './validation-result.mjs';
import {validationKeychainItem} from './validation-keychain.mjs';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import crypto from 'node:crypto';import {execFileSync} from 'node:child_process';import {call} from './mcp-client.mjs';
const envPath=process.env.KOMLAN_AGENT_ENV_PATH??'.env';const original=await fs.readFile(envPath,'utf8');const rows=[];const root=path.join(os.homedir(),'Documents','KomlanAgentValidation','privileged-'+Date.now());await fs.mkdir(root,{recursive:true,mode:0o700});
async function restart(){execFileSync('/bin/launchctl',['kickstart','-k',`gui/${process.getuid()}/com.komlan.computer-agent`]);for(let i=0;i<40;i++){try{await call('system.health',{});return;}catch{await new Promise(r=>setTimeout(r,100));}}throw Error('Service failed to restart');}
async function step(name,fn){if(process.env.KOMLAN_VALIDATION_SECTIONS && !process.env.KOMLAN_VALIDATION_SECTIONS.split(',').some(prefix=>name.startsWith(prefix)))return;try{await fn();rows.push({name,status:'pass'});console.log('PASS',name);}catch(e){rows.push({name,status:'fail',code:e.code,message:e.message});console.log('FAIL',name,e.code,e.message);}}
const secret=crypto.randomBytes(24).toString('hex');const service='komlan-agent-validation-'+Date.now(),account=os.userInfo().username;
const keychainItem=validationKeychainItem(service,account);
try{
 await fs.writeFile(envPath,original.replace(/^AGENT_MODE=.*$/m,'AGENT_MODE=full').replace(/^ALLOW_FACETIME_CALLS=.*$/m,'ALLOW_FACETIME_CALLS=true'),{mode:0o600});await restart();
 await step('persistent zsh + one-shot',async()=>{
 const r=await call('terminal.exec',{cwd:root,command:'printf terminal-ok'});if(!r.rendered.includes('terminal-ok'))throw Error('No terminal output');const s=await call('terminal.start',{cwd:root});await call('terminal.input',{sessionId:s.sessionId,text:'export KOMLAN_VALIDATION=kept'});await call('terminal.input',{sessionId:s.sessionId,text:'printf "%s\\n" "$KOMLAN_VALIDATION"'});await new Promise(r=>setTimeout(r,300));if(!(await call('terminal.read',{sessionId:s.sessionId})).rendered.includes('kept'))throw Error('Session lost state');await call('terminal.terminate',{sessionId:s.sessionId});
 });
 await step('visible Terminal.app',async()=>{const marker=path.join(root,'visible-terminal.txt');await call('terminal.app_run',{cwd:root,command:'printf visible-terminal-ok > visible-terminal.txt'});let verified=false;for(let i=0;i<50;i++){if(await fs.readFile(marker,'utf8').catch(()=>null)==='visible-terminal-ok'){verified=true;break;}await new Promise(r=>setTimeout(r,100));}if(!verified)throw Error('Visible Terminal did not execute the marker command');
 });
 await step('Keychain secure fill/origin/clipboard/response/audit redaction',async()=>{
 keychainItem.create(secret);
 for(const browser of (process.env.KOMLAN_VALIDATION_BROWSERS?.split(',')??['Safari','Google Chrome'])){
  await call('browser.open_url',{app:browser,url:'http://127.0.0.1:49170/form?id='+encodeURIComponent(browser)});await call('ui.focus_app',{app:browser});for(let i=0;i<30;i++){const s=await call('ui.snapshot',{expectedApp:browser,maxElements:500});if(s.elements.some(e=>(e.name||e.description)==='Focus password'))break;await new Promise(r=>setTimeout(r,100));}
  await call('ui.focus_element',{expectedApp:browser,expectedWindow:'Komlan Agent Local Validation',name:'Validation name'});
  try{await call('credential.fill_keychain',{kind:'generic',expectedApp:browser,expectedOrigin:'http://127.0.0.1:49170',service,account});throw Error('Nonsecure field accepted');}catch(e){if(e.code!=='SECURE_FIELD_REQUIRED')throw e;}
  try{await call('ui.set_text',{expectedApp:browser,expectedWindow:'Wrong validation window',name:'Validation name',text:'never-write'});throw Error('Wrong window accepted');}catch(e){if(e.code!=='TARGET_MISMATCH')throw e;}
  await call('ui.focus_element',{expectedApp:browser,expectedWindow:'Komlan Agent Local Validation',name:'Validation password'});
  let ready=false;for(let i=0;i<30;i++){const s=await call('ui.snapshot',{expectedApp:browser,maxElements:100});if(s.focusedSubrole==='AXSecureTextField'){ready=true;break;}await new Promise(r=>setTimeout(r,100));}if(!ready)throw Error('Secure target never became focused');
  console.log('Credential target ready:',browser);
  const a={kind:'generic',expectedApp:browser,expectedOrigin:'http://127.0.0.1:49170',service,account,operationId:crypto.randomUUID()};
  try{await call('credential.fill_keychain',{...a,expectedOrigin:'https://wrong.example',operationId:crypto.randomUUID()});throw Error('Wrong origin accepted');}catch(e){if(e.code!=='ORIGIN_MISMATCH')throw e;}
  const before=execFileSync('/usr/bin/pbpaste',[]);const filled=await call('credential.fill_keychain',a);await new Promise(r=>setTimeout(r,400));const verification=await (await fetch('http://127.0.0.1:49170/verified?id='+encodeURIComponent(browser))).json();if(verification.hash!==crypto.createHash('sha256').update(secret).digest('hex'))throw Error('Browser DOM did not receive the exact test secret');console.log('Credential DOM hash verified:',browser);if(!filled.filled)throw Error('Did not fill');if(JSON.stringify(filled).includes(secret))throw Error('Secret leaked to response');if(!before.equals(execFileSync('/usr/bin/pbpaste',[])))throw Error('Clipboard changed');
  const snap=await call('ui.snapshot',{expectedApp:browser,includeValues:true,maxElements:500});if(JSON.stringify(snap).includes(secret))throw Error('Secret leaked to snapshot');
  await call('ui.set_text',{expectedApp:browser,name:'Validation password',text:''});
 }
 for(const f of ['audit.jsonl','idempotency.jsonl'])if((await fs.readFile(path.join(os.homedir(),'.komlan-agent',f),'utf8')).includes(secret))throw Error('Secret persisted in '+f);
 });
 await step('Mail visible draft with attachment',async()=>{const attachment=path.join(root,'attachment.txt');await fs.writeFile(attachment,'harmless attachment');await call('mail.compose_draft',{to:['validation@example.invalid'],subject:'Komlan Agent disposable validation — do not send',body:'Local integration test. Leave unsent.',attachments:[attachment],operationId:crypto.randomUUID()});});
 await step('FaceTime prepare-only + wrong target refusal',async()=>{
  await call('ui.focus_app',{app:'FaceTime'});let s=await call('ui.snapshot',{expectedApp:'FaceTime',maxElements:500});if(s.elements.some(e=>(e.name||e.description)==='Cancel'))await call('ui.click_element',{expectedApp:'FaceTime',name:'Cancel'});
  const target='komlan-agent-validation@example.invalid';const r=await call('facetime.prepare_call',{target,operationId:crypto.randomUUID()});if(!r.targetVerified)throw Error('Target not verified');
  try{await call('facetime.confirm_call',{target:'wrong@example.invalid'});throw Error('Wrong target accepted');}catch(e){if(e.code!=='FACETIME_NOT_PREPARED')throw e;}
  await call('ui.click_element',{expectedApp:'FaceTime',name:'Cancel'});
 });
}finally{
 await fs.writeFile(envPath,original,{mode:0o600});await restart();keychainItem.dispose();
 await fs.writeFile('validation-artifacts/live-privileged-'+Date.now()+'.json',JSON.stringify({root,rows},null,2),{mode:0o600});console.log('Normal Developer mode restored.');
}

process.exitCode=validationExitCode(rows);
