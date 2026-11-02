import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';
import {executeHostShell} from '../platform/shell-exec.mjs';

export function createShellTools(config, processManager) {
  return {
    async exec(args, context={}) {
      if (!String(args.command ?? '').trim()) throw new AgentError('command is required.', 'INVALID_ARGUMENT');
      const policy=context.effectiveConfig??config;
      const cwd = args.cwd ? await assertAllowedPath(args.cwd, policy, { mustExist: true }) : policy.allowedRoots[0];
      return await executeHostShell(policy,processManager,args.command,{cwd,timeoutMs:args.timeoutMs??policy.processTimeoutMs,...context});
    }
  };
}
