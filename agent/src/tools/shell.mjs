import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';
import {shellInvocation} from '../platform/contracts.mjs';

export function createShellTools(config, processManager) {
  return {
    async exec(args, context={}) {
      if (!String(args.command ?? '').trim()) throw new AgentError('command is required.', 'INVALID_ARGUMENT');
      const cwd = args.cwd ? await assertAllowedPath(args.cwd, config, { mustExist: true }) : config.allowedRoots[0];
      return await processManager.exec({ ...shellInvocation(args.command,config.platform??process.platform), cwd, timeoutMs: args.timeoutMs ?? config.processTimeoutMs, ...context });
    }
  };
}
