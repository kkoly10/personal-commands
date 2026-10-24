import {createBrowserRelay} from '../connection/src/browser-relay.mjs';
import fs from 'node:fs/promises';
const config=JSON.parse(await fs.readFile(process.env.PC_BROWSER_RELAY_CONFIG,'utf8'));
const relay=createBrowserRelay({...config,onEvent:value=>console.log(JSON.stringify({component:'browser-relay',...value}))});
await relay.listen({port:config.port??9081});
console.log(JSON.stringify({event:'browser-relay-ready',port:config.port??9081,recording:false}));
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>relay.close().then(()=>process.exit(0)));
