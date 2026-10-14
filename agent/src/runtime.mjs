import { performance } from 'node:perf_hooks';
import { ProcessManager } from './process-manager.mjs';
import { buildRegistry } from './registry.mjs';
import { authorize } from './policy.mjs';
import { writeAudit, sanitizeAuditArgs } from './audit.mjs';
import { IdempotencyStore } from './idempotency.mjs';
import { AgentError } from './errors.mjs';

function publicError(error) {
  return { name: error.name ?? 'Error', code: error.code ?? 'EXECUTION_ERROR', message: error.message ?? String(error), ...(error.details ? { details: error.details } : {}) };
}

export class AgentRuntime {
  constructor(config) {
    this.config = config;
    this.processManager = new ProcessManager(config);
    this.registry = buildRegistry(config, this.processManager);
    this.idempotency = new IdempotencyStore(config);
  }

  async init() { await this.idempotency.init(); return this; }

  listTools() {
    return [...this.registry.values()].map(({ name, description, meta, inputSchema }) => ({ name, description, annotations: meta.annotations, inputSchema }));
  }

  async call(toolName, args = {}) {
    const tool = this.registry.get(toolName);
    if (!tool) throw new AgentError(`Unknown tool: ${toolName}`, 'TOOL_NOT_FOUND');
    const started = performance.now();
    let ok = false;
    let result;
    let error;
    try {
      await authorize(this.config, tool.meta, args);
      if (tool.meta.sideEffect) {
        const reservation = await this.idempotency.reserve(toolName, args);
        if (reservation.replay != null) {
          ok = true;
          result = typeof reservation.replay === 'object' && reservation.replay !== null
            ? { ...reservation.replay, idempotentReplay: true }
            : { value: reservation.replay, idempotentReplay: true };
          return result;
        }
      }
      result = await tool.handler(args);
      ok = true;
      if (tool.meta.sideEffect) await this.idempotency.complete(toolName, args, result, { storeResult: tool.meta.idempotencyStoreResult === true });
      return result;
    } catch (e) {
      error = publicError(e);
      if (tool.meta.sideEffect) await this.idempotency.fail(toolName, args, e).catch(() => {});
      throw e;
    } finally {
      const durationMs = Math.round(performance.now() - started);
      await writeAudit(this.config, { tool: toolName, args: sanitizeAuditArgs(toolName, args), ok, ...(error ? { error } : {}), durationMs }).catch(() => {});
    }
  }
}
