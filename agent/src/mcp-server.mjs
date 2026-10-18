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

export function buildMcpServer(runtime,{client=runtime}={}) {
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
          const result = await client.call(descriptor.name, args ?? {});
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
        await client.call('system.health',{});await runtime.assertAiMetadataAccess();
        return { content: [{ type: 'text', text: JSON.stringify({ tools: runtime.listTools() }, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{type:'text',text:JSON.stringify({error:{code:error.code,message:error.message}})}] };
      }
    }
  );

  const taskSchema=z.strictObject({operationId:z.string().min(8).max(128),steps:z.array(z.strictObject({tool:z.string(),args:z.record(z.string(),z.unknown())})).min(1).max(100)});
  const idSchema=z.strictObject({operationId:z.string().min(8).max(128)});
  const wrap=fn=>async(args)=>{try{return {content:resultContent('task',await fn(args))};}catch(error){return {isError:true,content:resultContent('task',{error:{code:error.code??'EXECUTION_ERROR',message:error.message}})};}};
  const reads={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
  const writes={readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true};
  server.registerTool('task.run',{description:'Run a coordinated task with durable metadata checkpoints. Resubmit identical steps to task.resume after a safe interruption.',inputSchema:taskSchema,annotations:writes},wrap(args=>client.runTask(args)));
  server.registerTool('task.resume',{description:'Resume only confirmed checkpoints. Unknown external effects are never retried automatically.',inputSchema:taskSchema,annotations:writes},wrap(args=>client.resumeTask(args)));
  server.registerTool('task.status',{description:'Read this authenticated client’s durable task progress and metadata receipts.',inputSchema:idSchema,annotations:reads},wrap(args=>client.taskStatus(args.operationId)));
  server.registerTool('task.cancel',{description:'Request cancellation of this client’s task. An in-flight effect can remain uncertain.',inputSchema:idSchema,annotations:writes},wrap(args=>client.cancelTask(args.operationId)));
  server.registerTool('workflow.run',{description:'Execute a fixed email.send or download.https routine without model inference; normal policy and stable operation IDs apply.',inputSchema:z.strictObject({workflow:z.enum(['email.send','download.https']),operationId:z.string().min(8).max(128),input:z.record(z.string(),z.unknown())}),annotations:writes},wrap(args=>client.workflow(args)));

  return server;
}
