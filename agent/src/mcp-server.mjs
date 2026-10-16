import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { assertAiAccess } from './policy.mjs';
import {publicOutput} from './output-boundary.mjs';

export function resultContent(toolName, result) {
  result=publicOutput(result);
  // The ChatGPT plugin bridge treats a nested content key as transport content.
  // Keep the runtime's content field for existing internal callers, but expose
  // plain UTF-8 reads as text at the MCP presentation boundary.
  if (toolName === 'filesystem.read' && result?.encoding === 'utf8' && typeof result.content === 'string') {
    const {content: body, ...metadata} = result;
    result = {...metadata, text: body};
  }
  let textResult = result;
  if (toolName === 'screen.capture' && result?.data) {
    const { data, ...rest } = result;
    textResult = { ...rest, imageDataReturnedSeparately: true };
  }
  const content = [{ type: 'text', text: JSON.stringify(textResult, null, 2) }];
  if (toolName === 'screen.capture' && result?.data && result?.mimeType?.startsWith('image/')) {
    content.push({ type: 'image', data: result.data, mimeType: result.mimeType });
  }
  return content;
}

export function buildMcpServer(runtime) {
  const server = new McpServer(
    { name: 'komlan-computer-agent-personal', version: runtime.config.version },
    { capabilities: { tools: { listChanged: false } }, maxToolInputElements: 10_000 }
  );

  for (const descriptor of runtime.registry.values()) {
    const inputSchema = z.fromJSONSchema(descriptor.inputSchema);
    server.registerTool(
      descriptor.name,
      {
        title: descriptor.name,
        description: descriptor.description,
        inputSchema,
        annotations: descriptor.meta.annotations
      },
      async (args) => {
        try {
          const result = await runtime.call(descriptor.name, args ?? {});
          return { content: resultContent(descriptor.name, result) };
        } catch (error) {
          const body = { error: { name: error.name ?? 'Error', code: error.code ?? 'EXECUTION_ERROR', message: error.message ?? String(error), ...(error.details ? { details: error.details } : {}) } };
          return { isError: true, content: [{ type: 'text', text: JSON.stringify(publicOutput(body), null, 2) }] };
        }
      }
    );
  }

  server.registerTool(
    'agent.capabilities',
    {
      title: 'agent.capabilities',
      description: 'List the tools exposed by this personal computer agent and their MCP risk annotations.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async () => {
      try {
        await runtime.assertAiMetadataAccess();
        return { content: [{ type: 'text', text: JSON.stringify({ tools: runtime.listTools() }, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{type:'text',text:JSON.stringify({error:{code:error.code,message:error.message}})}] };
      }
    }
  );

  return server;
}
