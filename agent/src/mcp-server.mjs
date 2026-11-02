import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { assertAiAccess } from './policy.mjs';
import {publicOutput,publicTransportOutput} from './output-boundary.mjs';
import {registerDeviceTools} from './devices/mcp.mjs';
import {taskSchema} from './tasks/task-schema.mjs';

export function resultContent(toolName, result) {
  result=publicTransportOutput(toolName,result);
  // Preserve the established UTF-8 presentation shape for existing clients.
  // This compatibility normalization is not a demonstrated fix for ChatGPT's
  // response-rendering failure; JSON fields inside TextContent remain data.
  if (toolName === 'filesystem.read' && result?.encoding === 'utf8' && typeof result.content === 'string') {
    const {content: body, ...metadata} = result;
    result = {...metadata, text: body};
  }
  if(toolName==='task'&&Array.isArray(result?.results))result={...result,results:result.results.map(item=>{
    if(item?.encoding==='utf8'&&typeof item.content==='string'){const {content,...metadata}=item;return {...metadata,text:content};}return item;
  })};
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
    { capabilities: { tools: { listChanged: typeof runtime.onCatalogChanged==='function' } }, maxToolInputElements: 10_000 }
  );

  const nativeTools=new Map();
  const registerNative=descriptor=>{
    const inputSchema = z.fromJSONSchema(descriptor.inputSchema);
    return server.registerTool(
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
  };
  for (const descriptor of runtime.registry.values())nativeTools.set(descriptor.name,registerNative(descriptor));
  if(typeof runtime.onCatalogChanged==='function'){
    const unsubscribe=runtime.onCatalogChanged(()=>{
      const current=runtime.registry;
      for(const [name,handle] of nativeTools)if(!current.has(name)){handle.remove();nativeTools.delete(name);}
      for(const descriptor of current.values()){
        const existing=nativeTools.get(descriptor.name);
        if(existing)existing.update({title:descriptor.name,description:descriptor.description,paramsSchema:z.fromJSONSchema(descriptor.inputSchema),annotations:descriptor.meta.annotations});
        else nativeTools.set(descriptor.name,registerNative(descriptor));
      }
    });
    const close=server.close.bind(server);server.close=async()=>{unsubscribe();return close();};
    // HTTP per-request transports close the underlying protocol server directly,
    // so the McpServer wrapper's close method alone cannot release this listener.
    const onclose=server.server.onclose;server.server.onclose=()=>{unsubscribe();onclose?.();};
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
        return { content: [{ type: 'text', text: JSON.stringify({ tools: await runtime.describeTools() }, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{type:'text',text:JSON.stringify({error:{code:error.code,message:error.message}})}] };
      }
    }
  );

  if(runtime.config.runtimeRole==='browser-only-worker')return server;
  const idSchema=z.strictObject({operationId:z.string().min(8).max(128)});
  const wrap=fn=>async(args)=>{try{return {content:resultContent('task',await fn(args))};}catch(error){return {isError:true,content:resultContent('task',{error:{code:error.code??'EXECUTION_ERROR',message:error.message}})};}};
  const reads={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
  const writes={readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true};
  server.registerTool('task.run',{description:'Run steps for the existing user-authorized task through this authenticated connection. Do not ask for a separate approval for each ordinary in-scope step. Optional requestContext records the original instruction without granting permissions. Existing policy, Stop and privacy checks apply. Resubmit identical steps to task.resume after a safe interruption.',inputSchema:taskSchema,annotations:writes},wrap(args=>client.runTask(args)));
  server.registerTool('task.resume',{description:'Continue the same user-authorized task without repeating its consent prompt. Omitted requestContext reuses the recorded original instruction. Resume only confirmed checkpoints; unknown effects require reconciliation, not blind retry. Existing permissions still apply.',inputSchema:taskSchema,annotations:writes},wrap(args=>client.resumeTask(args)));
  server.registerTool('task.status',{description:'Read this authenticated client’s durable task progress and metadata receipts.',inputSchema:idSchema,annotations:reads},wrap(args=>client.taskStatus(args.operationId)));
  server.registerTool('task.cancel',{description:'Request cancellation of this client’s task. An in-flight effect can remain uncertain.',inputSchema:idSchema,annotations:writes},wrap(args=>client.cancelTask(args.operationId)));
  server.registerTool('workflow.run',{description:'Execute a fixed email.send or download.https routine without model inference; normal policy and stable operation IDs apply.',inputSchema:z.strictObject({workflow:z.enum(['email.send','download.https']),operationId:z.string().min(8).max(128),input:z.record(z.string(),z.unknown())}),annotations:writes},wrap(args=>client.workflow(args)));

  const routineSave=z.strictObject({operationId:z.string().min(8).max(128),name:z.string().min(1).max(120),workflow:z.enum(['email.send','download.https']),input:z.record(z.string(),z.unknown()),trigger:z.record(z.string(),z.unknown()).optional(),condition:z.record(z.string(),z.unknown()).nullable().optional(),enabled:z.boolean().optional()});
  const routineId=z.strictObject({id:z.string().regex(/^[a-f0-9]{64}$/)});
  server.registerTool('routine.save',{description:'Save a named deterministic email or HTTPS download routine with manual, once, interval, file-change or authenticated event trigger and an optional file-exists condition. Inputs remain private in protected local state.',inputSchema:routineSave,annotations:writes},wrap(args=>client.routine('save',args)));
  server.registerTool('routine.list',{description:'List this authenticated client’s saved routines without message bodies or download URLs.',inputSchema:z.strictObject({}),annotations:reads},wrap(args=>client.routine('list',args)));
  server.registerTool('routine.history',{description:'Read bounded run metadata for this client’s saved routine. Submitted email is not proof of recipient delivery.',inputSchema:routineId,annotations:reads},wrap(args=>client.routine('history',args)));
  server.registerTool('routine.run',{description:'Queue one occurrence of this client’s saved routine with a stable operation ID. Execution does not depend on AI inference.',inputSchema:z.strictObject({id:z.string().regex(/^[a-f0-9]{64}$/),operationId:z.string().min(8).max(128)}),annotations:writes},wrap(args=>client.routine('run',args)));
  server.registerTool('routine.set_enabled',{description:'Pause or enable this client’s saved routine. Uncertain previous effects require reconciliation before enabling.',inputSchema:z.strictObject({id:z.string().regex(/^[a-f0-9]{64}$/),enabled:z.boolean()}),annotations:writes},wrap(args=>client.routine('set_enabled',args)));
  server.registerTool('routine.remove',{description:'Remove this client’s saved routine from future scheduling while retaining occurrence receipts.',inputSchema:routineId,annotations:writes},wrap(args=>client.routine('remove',args)));
  server.registerTool('routine.emit',{description:'Emit a named authenticated event for this client’s matching saved routines. Stable operation IDs prevent duplicate event delivery.',inputSchema:z.strictObject({name:z.string().min(1).max(80),operationId:z.string().min(8).max(128)}),annotations:writes},wrap(args=>client.routine('emit',args)));
  registerDeviceTools(server,runtime,client,resultContent);
  return server;
}
