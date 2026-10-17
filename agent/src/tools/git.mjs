import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';

export function createGitTools(config, processManager) {
  async function cwd(args) { return await assertAllowedPath(args.cwd, config, { mustExist: true }); }
  async function ensureRepo(dir) {
    const probe = await processManager.exec({ executable: 'git', args: ['rev-parse', '--show-toplevel'], cwd: dir, timeoutMs: 30000 });
    if (probe.exitCode !== 0) throw new AgentError(probe.rendered || 'Not a git repository.', 'GIT_ERROR');
    const top = probe.rendered.replace(/^\[stdout\] /gm, '').trim().split(/\r?\n/).pop();
    const repoRoot = await assertAllowedPath(top, config, { mustExist: true });
    return repoRoot;
  }
  async function run(args, gitArgs, timeoutMs = 120000) {
    const dir = await cwd(args);
    await ensureRepo(dir);
    const result = await processManager.exec({ executable: 'git', args: gitArgs, cwd: dir, timeoutMs });
    if (result.exitCode !== 0) throw new AgentError(result.rendered || `git exited ${result.exitCode}`, 'GIT_ERROR', { exitCode: result.exitCode });
    return { cwd: dir, output: result.rendered, exitCode: result.exitCode };
  }
  return {
    status: (args) => run(args, ['status', '--short', '--branch']),
    diff: (args) => run(args, ['diff', ...(args.staged ? ['--staged'] : []), ...(args.path ? ['--', args.path] : [])]),
    log: (args) => run(args, ['log', `-${Math.max(1, Math.min(Number(args.limit) || 20, 100))}`, '--date=iso', '--pretty=format:%h%x09%ad%x09%an%x09%s']),
    branch: (args) => run(args, ['branch', '--show-current']),
    add: (args) => run(args, ['add', '--', ...(Array.isArray(args.paths) && args.paths.length ? args.paths : ['.'])]),
    commit: async (args) => {
      if (!String(args.message ?? '').trim()) throw new AgentError('Commit message is required.', 'INVALID_ARGUMENT');
      return await run(args, ['commit', '-m', String(args.message)]);
    },
    switchBranch: async (args) => {
      if (!String(args.branch ?? '').trim()) throw new AgentError('branch is required.', 'INVALID_ARGUMENT');
      return await run(args, args.create ? ['switch', '-c', String(args.branch)] : ['switch', String(args.branch)]);
    },
    push: async (args) => {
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
      const dir=await cwd(args);
      await ensureRepo(dir);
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
      const result=await run(args,['push',...(remote?[remote]:[]),...(branch?[branch]:[])],300000);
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
