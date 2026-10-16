import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';

const run=promisify(execFile);
const gitOptions=cwd=>({cwd,timeout:5000,maxBuffer:8192,encoding:'utf8',windowsHide:true});
const ghOptions=()=>({timeout:8000,maxBuffer:32768,encoding:'utf8',windowsHide:true});
const validBranch=/^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const validComponent=/^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function parseOwnedGithubRemote(value) {
  if(typeof value!=='string'||value.length>512||value.includes('\\n')||value.includes('\\r'))return null;
  const m=value.match(/^(?:https:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._-]*?)(?:\.git)?$/);
  if(!m||!validComponent.test(m[1])||!validComponent.test(m[2]))return null;
  return {owner:m[1],repo:m[2],canonical:m[1]+'/'+m[2]};
}

export function validatedDevelopmentBranch(branch) {
  return typeof branch==='string'&&branch.length<=140&&validBranch.test(branch)&&
    !branch.includes('..')&&!branch.includes('//')&&!branch.endsWith('/')&&
    !branch.endsWith('.lock')&&!['main','master','HEAD'].includes(branch);
}

export async function verifyOwnedGithubDevelopmentPush({cwd,branch,remote='origin',git=run,gh=run}={}) {
  // No writes, no Keychain/API token returned to the model. GitHub CLI has
  // to independently attest the current account and repository ownership.
  if(!cwd||remote!=='origin'||!validatedDevelopmentBranch(branch))return {};
  try{
    const opts=gitOptions(cwd);
    const [rootResult,branchResult,urlsResult]=await Promise.all([
      git('git',['rev-parse','--show-toplevel'],opts),
      git('git',['branch','--show-current'],opts),
      git('git',['remote','get-url','--push','--all',remote],opts)
    ]);
    const root=await import('node:fs/promises').then(fs=>fs.realpath(rootResult.stdout.trim()));
    const actualCwd=await import('node:fs/promises').then(fs=>fs.realpath(cwd));
    if(root!==actualCwd||branchResult.stdout.trim()!==branch)return {};
    const urls=urlsResult.stdout.trim().split(/\r?\n/);
    if(urls.length!==1)return {};
    const target=parseOwnedGithubRemote(urls[0]);
    if(!target)return {};
    const [user,repository]=await Promise.all([
      gh('gh',['api','--hostname','github.com','user','--jq','.login'],ghOptions()),
      gh('gh',['api','--hostname','github.com','repos/'+target.canonical],ghOptions())
    ]);
    const login=user.stdout.trim();
    const repo=JSON.parse(repository.stdout);
    if(!login||login.toLowerCase()!==target.owner.toLowerCase()||
       repo.owner?.login?.toLowerCase()!==login.toLowerCase()||
       repo.full_name?.toLowerCase()!==target.canonical.toLowerCase()||
       repo.permissions?.push!==true||repo.archived===true||repo.disabled===true||
       repo.default_branch?.toLowerCase()===branch.toLowerCase())return {};
    // Existing non-default branches can still be protected. A permission
    // failure (not an actual 404) is *never* interpreted as an absent branch.
    try{
      const {stdout}=await gh('gh',['api','--hostname','github.com',
        'repos/'+target.canonical+'/branches/'+encodeURIComponent(branch)],ghOptions());
      const remoteBranch=JSON.parse(stdout);
      if(remoteBranch.protected!==false)return {};
    }catch(error){
      const message=String(error?.stderr??'');
      if(!/HTTP\s+404\b/.test(message))return {};
    }
    return {provider:'git',targetVerified:true,verifiedExternalTarget:true,
      verifiedEnvironment:'development',protectedTarget:false,
      verifiedBy:'authenticated_owner_github_and_exact_local_branch'};
  }catch{return {};}
}
