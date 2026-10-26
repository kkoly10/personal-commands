import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {shellInvocation} from './contracts.mjs';
import {windowsPowerShellChildEnv} from './windows-powershell-environment.mjs';

const digest=value=>createHash('sha256').update(value,'utf8').digest('hex');
const basename=value=>String(value??'').split(/[\\/]/).at(-1).toLowerCase().replace(/\.(exe|com|cmd|bat)$/,'');
const destructive=new Set(['shutdown','reboot','restart-computer','stop-computer','format-volume','clear-disk','initialize-disk']);
const network=new Set(['curl','wget','ssh','scp','sftp','ftp','nc','netcat','rsync','invoke-webrequest','invoke-restmethod','iwr','irm']);
const opaqueNames=new Set(['invoke-expression','iex','invoke-command','icm','start-process','saps','start','powershell','pwsh','cmd','bash','sh','zsh','fish','python','python3','node','wscript','cscript','rundll32','set-alias','new-alias','sal','nal','import-module','ipmo','add-type']);
const ranks={normal:0,network:1,external:2,privileged:3,catastrophic:4,human_verification:5};

// The parser receives JSON on stdin, not executable input or a command-line
// fragment. It does not load user profiles or invoke any submitted command.
export function inspectPowerShell(command,{timeoutMs=8000}={}){
  const executable=shellInvocation('', 'win32').executable;
  return new Promise((resolve,reject)=>{
    const child=execFile(executable,
      ['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./windows-command-analysis.ps1',import.meta.url))],
      {timeout:timeoutMs,maxBuffer:256*1024,windowsHide:true,encoding:'utf8',env:windowsPowerShellChildEnv(executable)},
      (error,stdout)=>{if(error)return reject(Object.assign(Error('Windows syntax analysis unavailable.'),{code:'COMMAND_ANALYSIS_UNAVAILABLE'}));try{resolve(JSON.parse(stdout.replace(/^\uFEFF/,'')));}catch{reject(Object.assign(Error('Windows syntax analysis invalid.'),{code:'COMMAND_ANALYSIS_UNAVAILABLE'}));}});
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify({command}));
  });
}

function validAnalysis(a,text){return a?.version===1&&a.parsed===true&&a.sourceSha256===digest(text)&&typeof a.opaque==='boolean'&&typeof a.requiresElevation==='boolean'&&Array.isArray(a.commands)&&a.commands.length<=512&&a.commands.every(c=>c&&(c.name===null||typeof c.name==='string'&&c.name.length<=65536)&&Array.isArray(c.arguments)&&c.arguments.length<=1024&&c.arguments.every(x=>x===null||typeof x==='string'&&x.length<=65536));}

export function classificationFromPowerShell(text,analysis,legacy){
  const fallback=legacy(text);
  if(fallback.level==='human_verification'||!validAnalysis(analysis,text))return {...fallback,classificationBasis:'CONSERVATIVE_TEXT_FALLBACK'};
  let result={level:'normal',reason:'no elevated risk in parsed command invocations'},opaque=analysis.opaque;
  const add=(level,reason)=>{if(ranks[level]>ranks[result.level])result={level,reason};};
  for(const row of analysis.commands){
    const name=basename(row.name),args=row.arguments;
    if(!name||opaqueNames.has(name)||/\.ps1$/i.test(name)||args.includes('--%'))opaque=true;
    if(destructive.has(name)||/^mkfs(?:\.|$)/.test(name))add('catastrophic','destructive system command invocation');
    if(name==='diskutil'&&/^(?:erase|partition)|^apfs\s+delete/i.test(args.filter(x=>x!==null).join(' ')))add('catastrophic','disk modification command invocation');
    if(name==='dd'&&args.some(x=>/^if=/i.test(x??'')))add('catastrophic','raw device copy invocation');
    if(name==='launchctl'&&['unload','bootout'].includes(args[0])&&args.some(x=>/system/i.test(x??'')))add('catastrophic','system service removal invocation');
    if(['rm','remove-item','del','erase','rmdir','rd'].includes(name)&&args.some(x=>/^(?:[a-z]:[\\/](?:\*)?|\/(?:\*)?|~(?:[\\/](?:\*)?)?)$/i.test(x??'')))add('catastrophic','root or home removal invocation');
    if(name==='sudo'||name==='runas')add('privileged','privileged command invocation');
    if(name==='git'&&args.includes('push'))add('external','git push changes a remote repository');
    if(network.has(name))add('network','network-capable command invocation');
  }
  // Code-bearing arguments, dynamic invocation and reflection do not earn a
  // data-string exemption. Syntax analysis is an accident guard, not a sandbox.
  if(opaque&&ranks[fallback.level]>ranks[result.level])result=fallback;
  return {...result,classificationBasis:opaque?'AST_WITH_CONSERVATIVE_FALLBACK':'POWERSHELL_AST'};
}

export async function classifyWindowsCommand(command,legacy,{inspect=inspectPowerShell}={}){
  const text=String(command??'');
  if(!text.trim())return {...legacy(text),classificationBasis:'EMPTY_COMMAND'};
  if(text.length>65536)return {...legacy(text),classificationBasis:'CONSERVATIVE_TEXT_FALLBACK'};
  try{return classificationFromPowerShell(text,await inspect(text),legacy);}
  catch{return {...legacy(text),classificationBasis:'CONSERVATIVE_TEXT_FALLBACK'};}
}
