import { loadDotEnv } from './env.mjs';
import { loadConfig } from './config.mjs';
import { AgentRuntime } from './runtime.mjs';

let singleton;
export async function getRuntime() {
  if (!singleton) {
    loadDotEnv();
    const config = await loadConfig();
    singleton = await new AgentRuntime(config).init();
  }
  return singleton;
}
