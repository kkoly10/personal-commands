import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';
import {executeHostShell} from '../platform/shell-exec.mjs';

export function createShellTools(config, processManager) {
  return {
    async exec(args, context={}) {
      if (!String(args.command ?? '').trim()) throw new AgentError('command is required.', 'INVALID_ARGUMENT');
      const cwd = args.cwd ? await assertAllowedPath(args.cwd, config, { mustExist: true }) : config.allowedRoots[0];
      return await executeHostShell(config,processManager,args.command,{cwd,timeoutMs:args.timeoutMs??config.processTimeoutMs,...context});
    }
  };
}
