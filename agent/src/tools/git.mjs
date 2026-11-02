import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';

import fs from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {isSensitiveGitPath,assertSafeTransferBytes,assertSafeTransferFile,SENSITIVE_MAX_BYTES} from '../sensitive-material.mjs';
export {isSensitiveGitPath} from '../sensitive-material.mjs';
const execFileAsync=promisify(execFile);

export function parseGitNulNames(result) {
  if(result.exitCode!==0||result.truncated||
     (result.lines??[]).some(line=>line.lineTruncated))
    throw new AgentError('Cannot safely inspect candidate Git paths.','GIT_STAGING_PREFLIGHT_UNAVAILABLE');
  const stdout=(result.lines??[]).filter(line=>line.kind==='stdout').map(line=>line.text).join('\n');
  if(stdout&&!stdout.endsWith('\0'))
    throw new AgentError('Git path inventory is incomplete.','GIT_STAGING_PREFLIGHT_UNAVAILABLE');
  return stdout.split('\0').filter(Boolean);
}

export function createGitTools(config, processManager) {
  async function cwd(args,context={}) { return await assertAllowedPath(args.cwd, context.effectiveConfig??config, { mustExist: true }); }
  async function ensureRepo(dir,context={}) {
    const probe = await processManager.exec({ executable: 'git', args: ['rev-parse', '--show-toplevel'], cwd: dir, timeoutMs: 30000 });
    if (probe.exitCode !== 0) throw new AgentError(probe.rendered || 'Not a git repository.', 'GIT_ERROR');
    if(probe.truncated||probe.timedOut||probe.signal)throw new AgentError('Git repository identity was not observed completely.','GIT_STAGING_PREFLIGHT_UNAVAILABLE');
    const top = probe.rendered.replace(/^\[stdout\] /gm, '').trim().split(/\r?\n/).pop();
    const repoRoot = await assertAllowedPath(top, context.effectiveConfig??config, { mustExist: true });
    return repoRoot;
  }
  async function run(args, gitArgs, timeoutMs = 120000,context={}) {
    const dir = await cwd(args,context);
    await ensureRepo(dir,context);
    const result = await processManager.exec({ executable: 'git', args: gitArgs, cwd: dir, timeoutMs });
    if (result.exitCode !== 0) throw new AgentError(result.rendered || `git exited ${result.exitCode}`, 'GIT_ERROR', { exitCode: result.exitCode });
    return {cwd:dir,output:result.rendered,exitCode:result.exitCode,sessionId:result.sessionId,truncated:result.truncated===true,outputComplete:result.outputComplete!==false,nextOffset:result.nextOffset};
  }
  async function refuseSensitiveFiles(args,{staged=false}={},context={}) {
    const requestedDir=await cwd(args,context),repoRoot=await ensureRepo(requestedDir,context);
    const dir=staged?repoRoot:requestedDir;
    const patterns=Array.isArray(args.paths)&&args.paths.length?args.paths:['.'];
    const gitArgs=staged?['diff','--cached','--name-only','--diff-filter=ACMRT','-z']:
      ['ls-files','--modified','--others','--deleted','--exclude-standard','-z','--',...patterns];
    // Path inventory is machine data, not a human line transcript. Read the
    // bounded raw NUL stream so a normal repository is not cut at 16 KiB.
    let names;
    try{const {stdout}=await execFileAsync('git',gitArgs,{cwd:dir,encoding:'buffer',timeout:30000,maxBuffer:8*1024*1024});const text=new TextDecoder('utf-8',{fatal:true}).decode(stdout);if(text&&!text.endsWith('\0'))throw Error('incomplete');names=text.split('\0').filter(Boolean);}
    catch{throw new AgentError('Cannot inspect the complete selected Git path inventory; narrow the selected paths.','GIT_STAGING_PREFLIGHT_UNAVAILABLE');}
    if(staged&&names.some(isSensitiveGitPath))
      throw new AgentError('Refusing to stage or commit a credential-like file. Remove it from the selected paths and audit Git status.','GIT_SENSITIVE_PATH_DENIED');
    const budget={bytes:0};
    for(const name of names){
      await assertAllowedPath(path.resolve(dir,name),context.effectiveConfig??config,{mustExist:false});
      if(staged){
        // Read the index blob, never the possibly sanitized working copy.
        // Keep raw bytes out of managed process transcripts and public errors.
        try{
          const {stdout:kind}=await execFileAsync('git',['cat-file','-t',':'+name],{cwd:dir,encoding:'utf8',timeout:5000,maxBuffer:128});
          if(kind.trim()==='commit')continue; // submodule Git link
          if(kind.trim()!=='blob')throw Error('uninspectable index object');
          const {stdout}=await execFileAsync('git',['cat-file','blob',':'+name],{cwd:dir,encoding:'buffer',timeout:5000,maxBuffer:SENSITIVE_MAX_BYTES});
          assertSafeTransferBytes(stdout,{name,budget});
        }catch(error){
          if(error?.code==='SENSITIVE_MATERIAL_DENIED'||error?.code==='SENSITIVE_INSPECTION_UNAVAILABLE')throw error;
          throw new AgentError('Cannot inspect selected Git index content.','SENSITIVE_INSPECTION_UNAVAILABLE');
        }
      }else{
        const file=path.resolve(dir,name),relative=path.relative(repoRoot,file);
        if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))
          throw new AgentError('Candidate Git path escapes the repository.','SENSITIVE_INSPECTION_UNAVAILABLE');
        const stat=await fs.lstat(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
        if(!stat||stat.isDirectory())continue; // deletion or submodule
        if(isSensitiveGitPath(name))throw new AgentError('Refusing to stage a credential-like file.','GIT_SENSITIVE_PATH_DENIED');
        if(stat.isSymbolicLink())assertSafeTransferBytes(Buffer.from(await fs.readlink(file)),{name,budget});
        else await assertSafeTransferFile(file,{name,budget});
      }
    }
  }
  return {
    status: (args,context) => run(args, ['status', '--short', '--branch'],120000,context),
    diff: (args,context) => run(args, ['diff', ...(args.staged ? ['--staged'] : []), ...(args.path ? ['--', args.path] : [])],120000,context),
    log: (args,context) => run(args, ['log', `-${Math.max(1, Math.min(Number(args.limit) || 20, 100))}`, '--date=iso', '--pretty=format:%h%x09%ad%x09%an%x09%s'],120000,context),
    branch: (args,context) => run(args, ['branch', '--show-current'],120000,context),
    add: async (args,context) => { await refuseSensitiveFiles(args,{},context); return run(args, ['add', '--', ...(Array.isArray(args.paths) && args.paths.length ? args.paths : ['.'])],120000,context); },
    commit: async (args,context) => {
      if (!String(args.message ?? '').trim()) throw new AgentError('Commit message is required.', 'INVALID_ARGUMENT');
      await refuseSensitiveFiles(args,{staged:true},context);
      return await run(args, ['commit', '-m', String(args.message)],120000,context);
    },
    switchBranch: async (args,context) => {
      if (!String(args.branch ?? '').trim()) throw new AgentError('branch is required.', 'INVALID_ARGUMENT');
      return await run(args, args.create ? ['switch', '-c', String(args.branch)] : ['switch', String(args.branch)],120000,context);
    },
    push: async (args,context) => {
      const remote = args.remote == null ? null : String(args.remote).trim();
      const branch = args.branch == null ? null : String(args.branch).trim();
      if ((branch && !remote) ||
          (args.remote != null && (!remote || remote.startsWith('-') || /[\r\n]/.test(remote))) ||
          (args.branch != null && (!branch || branch.startsWith('-') ||
            !/^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(branch) ||
            branch.includes('..') || branch.includes('//') ||
            branch.endsWith('/') || branch.endsWith('.') || branch.endsWith('.lock'))))
        throw new AgentError('An unambiguous remote and branch are required.', 'GIT_PUSH_TARGET_INVALID');
      let expectedSha=null;
      const dir=await cwd(args,context);
      await ensureRepo(dir,context);
      if(remote && branch) {
        const before=await processManager.exec({
          executable:'git',args:['rev-parse','--verify',`refs/heads/${branch}`],
          cwd:dir,timeoutMs:30000
        });
        const value=String(before.rendered??'').replace(/^\[stdout\]\s*/gm,'').trim();
        if(before.exitCode!==0||!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/i.test(value))
          throw new AgentError('Cannot verify the exact local branch before push.', 'GIT_PUSH_SOURCE_UNVERIFIED');
        expectedSha=value.toLowerCase();
      }
      const result=await run(args,['push',...(remote?[remote]:[]),...(branch?[branch]:[])],300000,context);
      // A successful git exit does not independently establish remote state.
      // Do not retry a potentially completed push when remote inspection fails.
      if(!expectedSha)return {...result,pushRequested:true,remoteVerified:false,
        verified:false,retrySafe:false,reason:'EXPLICIT_REMOTE_AND_BRANCH_REQUIRED'};
      let readback;
      try {
        readback=await processManager.exec({
          executable:'git',args:['ls-remote','--heads',remote,`refs/heads/${branch}`],
          cwd:dir,timeoutMs:30000
        });
      }catch {
        return {...result,pushRequested:true,remoteVerified:false,verified:false,
          remote,branch,expectedSha,retrySafe:false,reason:'REMOTE_READBACK_UNAVAILABLE'};
      }
      if(readback.exitCode!==0)
        return {...result,pushRequested:true,remoteVerified:false,verified:false,
          remote,branch,expectedSha,retrySafe:false,reason:'REMOTE_READBACK_UNAVAILABLE'};
      const matches=String(readback.rendered??'').split(/\r?\n/).map(line=>
        line.replace(/^\[stdout\]\s*/,'').split('\t')).filter(parts=>
          parts.length===2&&parts[1]===`refs/heads/${branch}`&&
          /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/i.test(parts[0]));
      const remoteSha=matches.length===1?matches[0][0].toLowerCase():null;
      return {...result,pushRequested:true,remoteVerified:remoteSha===expectedSha,
        verified:remoteSha===expectedSha,remote,branch,expectedSha,remoteSha,
        retrySafe:false,...(remoteSha!==expectedSha?{reason:'REMOTE_SHA_NOT_CONFIRMED'}:{})};
    }
  };
}
