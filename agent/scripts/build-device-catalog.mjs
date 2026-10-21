import fs from 'node:fs/promises';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from '../tests/helpers.mjs';
import {sourceDeviceCatalog} from '../src/devices/catalog.mjs';
const config=await tempConfig({platform:'darwin'});
try{const runtime=new AgentRuntime(config);const tools=sourceDeviceCatalog(runtime);await fs.writeFile(new URL('../../cloud/connection/tool-catalog.json',import.meta.url),JSON.stringify(tools,null,2)+'\n');console.log(JSON.stringify({tools:tools.length}));}finally{await fs.rm(config.__root,{recursive:true,force:true});}
