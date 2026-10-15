import {validationExitCode} from './validation-result.mjs';
import fs from 'node:fs/promises';import {call} from './mcp-client.mjs';
const rows=[];
for(const browser of ['Safari','Google Chrome']) {
 for(const [name,args] of [['browser.open_url',{app:browser,url:'http://127.0.0.1:49170/form'}],['ui.focus_app',{app:browser}],['browser.front_url',{browser}],['browser.front_title',{browser}],['browser.list_tabs',{browser,limit:100}],['ui.snapshot',{expectedApp:browser,maxElements:500,includeValues:true}],['ui.set_text',{expectedApp:browser,name:'Validation name',text:'harmless-validation'}]]) {
  try {const r=await call(name,args);rows.push({browser,name,status:'pass'});console.log('PASS',browser,name,name==='ui.snapshot'?JSON.stringify(r.elements.filter(e=>(e.name+' '+e.description).includes('Validation')||(e.name+' '+e.description).includes('Focus password'))):'');}
  catch(e){rows.push({browser,name,status:'fail',code:e.code,message:e.message});console.log('FAIL',browser,name,e.code,e.message);break;}
 }
}
await fs.writeFile('validation-artifacts/live-ui.json',JSON.stringify(rows,null,2),{mode:0o600});

process.exitCode=validationExitCode(rows);
