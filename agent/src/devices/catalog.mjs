import extraCatalog from '../../protocol/device-extra-tools.json' with {type:'json'};
import * as z from 'zod/v4';

// The registry alone omits the existing task, routine and metadata MCP tools.
// Reuse the same extra descriptors that installed cloud workers announce.
export function sourceDeviceCatalog(runtime){
 const registered=runtime.listTools().map(({availability,...tool})=>tool);
 const tools=[...registered,...extraCatalog];
 if(new Set(tools.map(t=>t.name)).size!==tools.length)throw Error('DEVICE_CATALOG_DUPLICATE');
 // Use the same public schema conversion as the MCP server, including its
 // integer bounds and dialect, rather than publishing a divergent contract.
 return [...registered.map(tool=>({...tool,inputSchema:z.toJSONSchema(z.fromJSONSchema(tool.inputSchema),{io:'input'})})),...extraCatalog];
}
