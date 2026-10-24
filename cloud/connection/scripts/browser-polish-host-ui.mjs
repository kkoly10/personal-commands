// A synthetic MCP host for layout checks, never a connection to an owner device.
import {AppBridge,PostMessageTransport} from '@modelcontextprotocol/ext-apps/app-bridge';
const iframe=document.getElementById('app');let mode='inline';
const missing=new URL(location.href).searchParams.has('missing-insets');
const context=()=>({theme:'dark',platform:'mobile',displayMode:mode,availableDisplayModes:['inline','fullscreen'],containerDimensions:{height:innerHeight,width:innerWidth},...(!missing?{safeAreaInsets:{top:mode==='fullscreen'?59:0,right:0,bottom:mode==='fullscreen'?112:0,left:0}}:{})});
const invoke=async(name,args={})=>{const response=await fetch('/fixture/tool',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,args})});if(!response.ok)throw Error('Synthetic fixture unavailable');return response.json();};
const bridge=new AppBridge(null,{name:'Synthetic layout host — no native device',version:'1.0.0'},{serverTools:{},logging:{},message:{text:{}}},{hostContext:context()});
bridge.oncalltool=({name,arguments:args})=>invoke(name,args);
bridge.onrequestdisplaymode=async request=>{mode=request.mode==='fullscreen'?'fullscreen':'inline';document.body.classList.toggle('expanded',mode==='fullscreen');bridge.setHostContext(context());return {mode};};
bridge.onmessage=async value=>{await fetch('/fixture/continuation',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:value.role})});return {};};
bridge.oninitialized=async()=>{const result=await invoke('browser.viewer.renew',{execution:'cloud',deviceId:'33333333-3333-4333-8333-333333333333',sessionId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'});await bridge.sendToolResult(result);};
window.addEventListener('resize',()=>bridge.setHostContext(context()));
await bridge.connect(new PostMessageTransport(iframe.contentWindow,iframe.contentWindow));iframe.src='/widget';
