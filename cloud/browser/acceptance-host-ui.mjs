import {AppBridge,PostMessageTransport} from '@modelcontextprotocol/ext-apps/app-bridge';
const frame=document.getElementById('app'),status=document.getElementById('status');
const invoke=async(name,args={})=>{const r=await fetch('/api/tool',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,args})});if(!r.ok)throw Error('Acceptance session unavailable');return r.json();};
const bridge=new AppBridge(null,{name:'Personal Commands local acceptance host',version:'1.0.0'},{serverTools:{},logging:{}},{hostContext:{theme:'dark',displayMode:'inline',availableDisplayModes:['inline']}});
bridge.oncalltool=({name,arguments:args})=>invoke(name,args);
bridge.oninitialized=async()=>{try{const result=await invoke('browser.viewer.renew');await bridge.sendToolInput({arguments:{sessionId:result.structuredContent.sessionId,execution:'cloud',deviceId:result.structuredContent.deviceId}});await bridge.sendToolResult(result);status.textContent='Standard MCP Apps bridge connected · actual DigitalOcean browser';}catch{status.textContent='Acceptance connection unavailable';}};
bridge.onsizechange=({height})=>{frame.style.height=Math.max(600,Math.min(1400,height))+'px';};
await bridge.connect(new PostMessageTransport(frame.contentWindow,frame.contentWindow));frame.src='/widget';
