import path from 'node:path';
import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';

export function createProcessTools(config, processManager) {
  function validateArgs(args) {
    if (!Array.isArray(args) || !args.every((v) => typeof v === 'string')) throw new AgentError('args must be an array of strings.', 'INVALID_ARGUMENT');
    if (args.length > 256) throw new AgentError('Too many process arguments.', 'INVALID_ARGUMENT');
    for (const arg of args) if (arg.includes('\u0000') || arg.length > 32_768) throw new AgentError('Invalid process argument.', 'INVALID_ARGUMENT');
  }

  async function normalize(args,context={}) {
    validateArgs(args.args ?? []);
    const policy=context.effectiveConfig??config;
    const cwd = await assertAllowedPath(args.cwd, policy, { mustExist: true });
    const executable = String(args.executable ?? '');
    if(/[\0\r\n]/.test(executable)||(!path.isAbsolute(executable)&&/[\\/]/.test(executable)))throw new AgentError('Executable must be a name or absolute path.','INVALID_ARGUMENT');
    if (!executable) throw new AgentError('executable is required.', 'INVALID_ARGUMENT');
    const env = args.env && typeof args.env === 'object' ? Object.fromEntries(Object.entries(args.env).filter(([k, v]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof v === 'string').slice(0, 100)) : {};
    return { executable, args: args.args ?? [], cwd, env };
  }

  return {
    async exec(args, context={}) {
      const normalized = await normalize(args,context);
      return await processManager.exec({ ...normalized, timeoutMs: args.timeoutMs, ...context });
    },
    async start(args, context={}) {
      const normalized = await normalize(args,context);
      return processManager.start({ ...normalized, interactive: Boolean(args.interactive), ...context });
    },
    async read(args) { return processManager.read(String(args.sessionId), { offset: Number(args.offset ?? -100), limit: Number(args.limit ?? 200),...Object.fromEntries(['stream','byteOffset','byteLength','expectedSha256'].filter(k=>args[k]!==undefined).map(k=>[k,args[k]])) }); },
    async input(args) { return processManager.input(String(args.sessionId), String(args.text ?? ''), { appendNewline: args.appendNewline, endInput: args.endInput === true }); },
    async terminate(args) { return processManager.terminate(String(args.sessionId), String(args.signal ?? 'SIGTERM')); },
    async list() { return { sessions: processManager.list() }; }
  };
}
