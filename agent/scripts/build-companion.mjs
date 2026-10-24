import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {buildCompanion,archiveCompanion} from '../src/companion/package.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url)),args=process.argv.slice(2);
try{
 const options={};
 while(args.length){const flag=args.shift();if(flag==='--allow-dirty')options.sourceDirty=true;else if(flag==='--windows-service')options.windowsService=true;else if(['--output','--node','--node-license','--archive'].includes(flag)&&args[0]&&!args[0].startsWith('--'))options[{'--output':'output','--node':'node','--node-license':'nodeLicense','--archive':'archive'}[flag]]=args.shift();else throw Object.assign(Error(),{code:'USAGE'});}
 const dirty=Boolean(execFileSync('git',['status','--porcelain'],{cwd:repo,encoding:'utf8'}).trim());
 if(dirty&&!options.sourceDirty)throw Object.assign(Error(),{code:'SOURCE_CHECKPOINT_REQUIRED'});
 options.sourceDirty=dirty;options.sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim();
 const built=await buildCompanion(options);
 console.log(JSON.stringify({...built,...(options.archive?{distributionArchive:await archiveCompanion({root:options.output,output:options.archive})}:{})},null,2));
}catch(e){console.error(JSON.stringify({error:{code:e.code??'COMPANION_BUILD_FAILED'},usage:'node scripts/build-companion.mjs --output <new absolute directory> --node <Node 24 executable> --node-license <matching Node LICENSE> [--archive <new absolute .tar.gz>] [--allow-dirty]'}));process.exitCode=1;}
