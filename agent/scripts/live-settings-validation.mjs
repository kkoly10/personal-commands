import fs from 'node:fs/promises';
import {call} from './mcp-client.mjs';
import {validationExitCode} from './validation-result.mjs';
const rows=[];
async function pane(title){
 for(let i=0;i<60;i++){
  try{
   const s=await call('ui.snapshot',{expectedApp:'System Settings',maxElements:600});
   if(s.window===title || (title==='General'&&s.elements.some(e=>e.role==='AXButton'&&(e.name||e.description)==='About')))return s;
  }catch(e){if(e.code!=='WINDOW_MISSING')throw e;}
  await new Promise(r=>setTimeout(r,100));
 }
 throw Error(`System Settings did not open ${title}`);
}
try{
 await call('settings.open',{pane:'appearance'});
 await call('ui.focus_app',{app:'System Settings'});
 let current=await pane('Appearance');
 for(const [from,to] of [['Appearance','General'],['General','Sound'],['Sound','Appearance']]){
  await call('ui.click_element',{expectedApp:'System Settings',...(current.window?{expectedWindow:current.window}:{}),role:'AXStaticText',name:to});
  current=await pane(to);
  rows.push({name:`Settings sidebar ${from} → ${to}`,status:'pass'});
  console.log('PASS',rows.at(-1).name);
 }
}catch(e){rows.push({name:'Settings semantic navigation',status:'fail',code:e.code,message:e.message});console.log('FAIL',e.code,e.message);}
await fs.mkdir('validation-artifacts',{recursive:true});
await fs.writeFile('validation-artifacts/live-settings.json',JSON.stringify(rows,null,2),{mode:0o600});
process.exitCode=validationExitCode(rows);
