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
    push: async (args) => run(args, ['push', ...(args.remote ? [String(args.remote)] : []), ...(args.branch ? [String(args.branch)] : [])], 300000)
  };
}
