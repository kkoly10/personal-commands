import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';

export function createShellTools(config, processManager) {
  return {
    async exec(args) {
      if (!String(args.command ?? '').trim()) throw new AgentError('command is required.', 'INVALID_ARGUMENT');
      const cwd = args.cwd ? await assertAllowedPath(args.cwd, config, { mustExist: true }) : config.allowedRoots[0];
      return await processManager.exec({ executable: '/bin/zsh', args: ['-lc', String(args.command)], cwd, timeoutMs: args.timeoutMs ?? config.processTimeoutMs });
    }
  };
}
