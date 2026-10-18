import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const folder=path.join(repo,'plugins/personal-commands');
const data=JSON.parse(await fs.readFile(path.join(folder,'plugin.json'),'utf8'));
if(data.name!=='personal-commands'||!/^0\.\d+\.\d+$/.test(data.version))
  throw Error('Unexpected plugin identity/version');
const iface=data.extensions?.['com.openai']?.interface;
if(iface?.displayName!=='Personal Commands'||iface?.category!=='Productivity')throw Error('Plugin interface invalid');
if(data.extensions?.['com.openai']?.requires_local_executor!==true)throw Error('Expected desktop-only skill metadata');
for(const key of ['logo','logoDark','composerIcon','composerIconDark']){
  const relative=iface[key];if(!relative?.startsWith('./assets/'))throw Error('Asset path invalid: '+key);
  const bytes=await fs.readFile(path.join(folder,relative));
  if(bytes.length<64||bytes.length>5*1024*1024)throw Error('Invalid image size: '+key);
  if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Not PNG: '+key);
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  if(width!==height||width<48||width>4096)throw Error('Image not valid square: '+key);
}
const skill=await fs.readFile(path.join(folder,'skills/desktop/SKILL.md'),'utf8');
if(!skill.startsWith('---\n')||!skill.includes('Personal Commands Desktop'))throw Error('Skill missing');
if('mcpServers' in data||'apps' in data.extensions?.['com.openai']||await fs.stat(path.join(folder,'mcp.json')).catch(()=>null))
  throw Error('Never invent a local/public MCP endpoint in a branding-only package');
console.log(JSON.stringify({ok:true,version:data.version,assets:4,skill:true,publication:'draft_not_published',noFakeMcp:true}));
