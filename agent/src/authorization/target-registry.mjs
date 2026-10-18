import {executableIdentity} from '../platform/contracts.mjs';
import {verifyOwnedGithubDevelopmentPush} from './owned-github-verification.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const runGit=promisify(execFile);

// Entries must come from owner-managed local state, never MCP args, webpages,
// repository README text, or a model-generated project label.
// This adapter is deliberately storage-agnostic so personal/local policy and
// future signed organization policy use the same verification interface.
const CLI_PROVIDERS = Object.freeze({vercel:'vercel',supabase:'supabase',gh:'github'});

function splitFlag(argv,key) {
  const at=argv.findIndex(v=>v===key);
  if(at>=0) return String(argv[at+1]??'');
  const prefix=key+'=';
  return String(argv.find(v=>v.startsWith(prefix))??'').slice(prefix.length);
}
function within(root,target) {
  const rel=path.relative(root,target);
  return rel==='' || (rel!=='..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel));
}
function vercelEnvironment(argv,defaultEnv) {
  if(argv.includes('--prod')||argv.includes('--production'))return 'production';
  if(argv[0]==='env' && ['add','rm','remove'].includes(argv[1])) {
    const choices=['production','preview','development'].filter(x=>argv.includes(x));
    return choices.length===1?choices[0]:'unknown';
  }
  if(argv[0]==='deploy'||argv.includes('--prebuilt'))return 'preview';
  return defaultEnv;
}

export class VerifiedTargetRegistry {
  constructor(entries = [], {ownerGithubVerifier=verifyOwnedGithubDevelopmentPush} = {}) {
    this.ownerGithubVerifier=ownerGithubVerifier;
    // A target is deliberately exact: provider, identity, optional workspace,
    // and registered environment must agree before side effects are allowed.
    this.entries = entries.map(e=>Object.freeze({
      provider:String(e.provider||'').toLowerCase(),
      id:String(e.id||''),
      workspaceRoot:e.workspaceRoot?path.resolve(e.workspaceRoot):'',
      environment:String(e.environment||'unknown').toLowerCase(),
      remoteName:e.remoteName??'origin',protectedBranches:Object.freeze([...(e.protectedBranches??['main','master'])]),allowedBranches:e.allowedBranches?Object.freeze([...e.allowedBranches]):null,
      protectedTarget:e.protectedTarget===true
    }));
  }

  async _git(args){
    const remote=args.remote??'origin',branch=args.branch;
    if(!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(remote)||typeof branch!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch))return {};
    const cwd=args.cwd?await fs.realpath(args.cwd).catch(()=>null):null;if(!cwd)return {};
    const matches=this.entries.filter(e=>e.provider==='git'&&e.remoteName===remote);
    for(const e of matches){
      const root=await fs.realpath(e.workspaceRoot).catch(()=>null);if(!root||!within(root,cwd))continue;
      if(e.allowedBranches&&!e.allowedBranches.includes(branch))continue;
      try{
        const opts={cwd,encoding:'utf8',timeout:5000,maxBuffer:8192,windowsHide:true};
        const top=(await runGit('git',['rev-parse','--show-toplevel'],opts)).stdout.trim();
        if(await fs.realpath(top)!==root)continue;
        const urls=(await runGit('git',['remote','get-url','--push','--all',remote],opts)).stdout.trim().split(/\r?\n/);
        if(urls.length!==1||urls[0]!==e.id)continue;
        return {verifiedEnvironment:e.environment,targetVerified:true,verifiedExternalTarget:true,protectedTarget:e.protectedTarget||e.protectedBranches.includes(branch),provider:'git'};
      }catch{return {};}
    }
    // An explicit owner-managed workspace rule always wins. Do not broaden
    // its allowed-branch scope using the automatic owner-repository path.
    for(const entry of this.entries) {
      if(entry.provider!=='git')continue;
      const granted=await fs.realpath(entry.workspaceRoot).catch(()=>null);
      if(granted&&within(granted,cwd))return {};
    }
    // Routine pushes to the owner's *independently authenticated* GitHub
    // repositories may use a standing Full-Control grant from their phone.
    // The resolver is read-only; the authorization policy still requires
    // verified owner Full Control and rejects protected or force pushes.
    return this.ownerGithubVerifier({cwd,remote,branch});
  }
  async resolve({tool,meta,args={}}) {
    if(tool==='git.push')return this._git(args);
    if(tool!=='process.exec' && tool!=='process.start')return {};
    const executable=executableIdentity(args.executable);
    const provider=CLI_PROVIDERS[executable];
    if(!provider)return {};
    const argv=Array.isArray(args.args)?args.args.map(String):[];
    // Routing overrides need their own attestation, not the cwd's standing grant.
    if(argv.some(a=>/^(?:--cwd|--workdir|--db-url|--local-config|--global-config|--scope|--target|--environment|-C)(?:=|$)/.test(a)))return {};
    const candidateWorkspace=args.cwd?await fs.realpath(path.resolve(args.cwd)).catch(()=>null):null;
    const explicit=provider==='vercel'?splitFlag(argv,'--project'):
      provider==='supabase'?splitFlag(argv,'--project-ref'):
      splitFlag(argv,'--repo');
    const possible=[];
    for(const known of this.entries) {
      if(known.provider!==provider || (explicit && known.id!==explicit))continue;
      let actualRoot='';
      if(known.workspaceRoot) {
        actualRoot=await fs.realpath(known.workspaceRoot).catch(()=>null);
        if(!actualRoot || !candidateWorkspace || !within(actualRoot,candidateWorkspace))continue;
      }
      possible.push({...known,workspaceRoot:actualRoot});
    }
    if(possible.length!==1)return {};
    const entry=possible[0];
    if(!entry.id)return {};
    // Vercel's linked project identity must match. A stale/mislinked .vercel
    // directory must never inherit development permissions by path alone.
    if(provider==='vercel' && entry.workspaceRoot) {
      // Reject nested working directories that may carry their own .vercel link.
      if(candidateWorkspace!==entry.workspaceRoot)return {};
      try {
        const file=path.join(entry.workspaceRoot,'.vercel/project.json');
        const actualFile=await fs.realpath(file);
        if(!within(entry.workspaceRoot,actualFile))return {};
        const link=JSON.parse(await fs.readFile(actualFile,'utf8'));
        if(link.projectId!==entry.id)return {};
      }catch{return {};}
    }
    // Supabase CLI target identity is the explicit --project-ref or linked
    // project-ref. Refuse mismatch rather than relying on org/account names.
    if(provider==='supabase' && entry.workspaceRoot) {
      try {
        const file=path.join(entry.workspaceRoot,'supabase/.temp/project-ref');
        if((await fs.readFile(file,'utf8')).trim()!==entry.id)return {};
      }catch{return {};}
    }
    const environment=provider==='vercel'?
      vercelEnvironment(argv,entry.environment):entry.environment;
    return {
      verifiedEnvironment:environment,
      targetVerified:true,
      verifiedExternalTarget:true,
      protectedTarget:entry.protectedTarget,
      externalWrite:meta.sideEffect===true,
      // The registry supplies no credentials, keys, or token material.
      provider
    };
  }
}
