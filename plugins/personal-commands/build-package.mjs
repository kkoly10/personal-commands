import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const folder=path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const meta=JSON.parse(await fs.readFile(path.join(folder,'plugin.json'),'utf8'));
const out=path.join(folder,'dist');
await fs.mkdir(out,{recursive:true});
const target=path.join(out,'personal-commands-'+meta.version+'.zip');
await fs.rm(target,{force:true});
execFileSync('/usr/bin/zip',['-q','-r',target,'plugin.json','assets','skills','README.md'],
  {cwd:folder,stdio:'inherit',timeout:15000});
const info=execFileSync('/usr/bin/unzip',['-Z','-1',target],{encoding:'utf8',timeout:15000});
const files=info.trim().split('\n').filter(Boolean);
for(const required of ['plugin.json','assets/logo.png','assets/logo-dark.png','assets/composer-icon.png','assets/composer-icon-dark.png','skills/desktop/SKILL.md'])if(!files.includes(required))throw Error('Missing ZIP file: '+required);
if(files.some(x=>x.startsWith('..')||x.startsWith('/')||x.includes('/.env')))throw Error('Unsafe ZIP path');
console.log(JSON.stringify({zip:path.relative(path.resolve(folder,'../..'),target),entries:files.length,bytes:(await fs.stat(target)).size,ready:'branding_draft_not_submitted'}));
