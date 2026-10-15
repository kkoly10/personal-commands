import { performance } from 'node:perf_hooks';
import { ProcessManager } from './process-manager.mjs';
import { buildRegistry } from './registry.mjs';
import { authorize, killSwitchActive } from './policy.mjs';
import { writeAudit, sanitizeAuditArgs } from './audit.mjs';
import { IdempotencyStore } from './idempotency.mjs';
import { AgentError } from './errors.mjs';
import { RemoteSessionManager } from './remote/session-manager.mjs';
import { ResourceArbiter } from './coordination/resource-arbiter.mjs';

function publicError(error) {
  return { name: error.name ?? 'Error', code: error.code ?? 'EXECUTION_ERROR', message: error.message ?? String(error), ...(error.details ? { details: error.details } : {}) };
}

export class AgentRuntime {
  constructor(config) {
    this.config = config;
    this.coordinator = new ResourceArbiter();
    this.processManager = new ProcessManager(config);
    this.registry = buildRegistry(config, this.processManager);
    this.remoteSessions = new RemoteSessionManager({
      onHumanTakeover: () => this.coordinator.invalidateQueued('REMOTE_CONTROL_LEASE_DENIED', { foregroundOnly:true }),
      onPrivateBarrier: async () => {
        this.coordinator.invalidateQueued('PRIVATE_HUMAN_ACTIVE');
        this.processManager.stopAll('SIGKILL');
        const downloads = await this.registry.get('download.list')?.handler({}).catch?.(() => null);
        for (const job of downloads?.downloads ?? []) {
          if (job.status === 'running') await this.registry.get('download.cancel')?.handler({ id: job.id }).catch?.(() => {});
        }
      }
    });
    this.idempotency = new IdempotencyStore(config);
  }

  async init() {
    await this.idempotency.init();
    this.killWatcher=setInterval(async()=>{
      if(this.checkingKill)return;this.checkingKill=true;
      try { if(await killSwitchActive(this.config)) {
        if (!this.killWasActive) this.coordinator.invalidateQueued('KILL_SWITCH_ACTIVE');
        this.killWasActive = true;
        this.processManager.stopAll('SIGKILL');
        const jobs=await this.registry.get('download.list').handler({});
        for(const job of jobs.downloads??[])if(job.status==='running')await this.registry.get('download.cancel').handler({id:job.id});
      } else { this.killWasActive = false; }} catch { /* Retry the emergency monitor on its next bounded tick. */ } finally {this.checkingKill=false;}
    },100);this.killWatcher.unref();return this;
  }
  close(){clearInterval(this.killWatcher);this.coordinator.invalidateQueued('AGENT_CLOSED');this.processManager.stopAll();}

  listTools() {
    return [...this.registry.values()].map(({ name, description, meta, inputSchema }) => ({ name, description, annotations: meta.annotations, inputSchema }));
  }

  async call(toolName, args = {}, invocation = {}) {
    const tool = this.registry.get(toolName);
    if (!tool) throw new AgentError(`Unknown tool: ${toolName}`, 'TOOL_NOT_FOUND');
    // Client identity is supplied by the authenticated transport adapter, not
    // by tool args. MCP currently has one legacy bearer credential.
    const clientId = typeof invocation.clientId === 'string' &&
      /^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,79}$/.test(invocation.clientId)
      ? invocation.clientId : 'legacy-mcp';
    let began = false;
    try {
      return await this.coordinator.run({
        tool: toolName, meta: tool.meta, args,
        clientId, signal: invocation.signal
      }, async () => {
        began = true;
        return this._callCoordinated(toolName, args, tool, clientId);
      });
    } catch (error) {
      if (!began) {
        // Queue failures must be audited too, without storing raw tool args.
        await writeAudit(this.config, {
          tool: toolName, clientId, phase: 'coordination',
          ok: false, error: { code: error.code ?? 'EXECUTION_ERROR' }
        }).catch(() => {});
      }
      throw error;
    }
  }

  async _callCoordinated(toolName, args, tool, clientId) {
    const started = performance.now();
    let ok = false;
    let result;
    let error;
    let reserved = false;
    let aiOperation;
    try {
      aiOperation = this.remoteSessions.beginAiOperation(toolName, tool.meta);
      await authorize(this.config, tool.meta, args);
      if (tool.meta.sideEffect) {
        const reservation = await this.idempotency.reserve(toolName, args);
        reserved = reservation.reserved;
        if (reservation.replay != null) {
          result = typeof reservation.replay === 'object' && reservation.replay !== null
            ? { ...reservation.replay, idempotentReplay: true }
            : { value: reservation.replay, idempotentReplay: true };
          this.remoteSessions.assertAiCompletionAllowed(aiOperation);
          ok = true;
          return result;
        }
      }
      result = await tool.handler(args);
      if (tool.meta.sideEffect) await this.idempotency.complete(toolName, args, result, { storeResult: tool.meta.idempotencyStoreResult === true });
      this.remoteSessions.assertAiCompletionAllowed(aiOperation);
      ok = true;
      return result;
    } catch (e) {
      error = publicError(e);
      if (reserved) await this.idempotency.fail(toolName, args, e).catch(() => {});
      throw e;
    } finally {
      if (aiOperation) this.remoteSessions.endAiOperation(aiOperation);
      const durationMs = Math.round(performance.now() - started);
      await writeAudit(this.config, { tool: toolName, clientId, args: sanitizeAuditArgs(toolName, args), ok, ...(error ? { error: {code:error.code, name:error.name} } : {}), durationMs }).catch(() => {});
    }
  }
}
