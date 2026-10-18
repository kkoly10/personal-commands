import fs from 'node:fs/promises';
const root=new URL('../../',import.meta.url);
const read=async file=>JSON.parse(await fs.readFile(new URL(file,root),'utf8'));
const write=async(file,data)=>fs.writeFile(new URL(file,root),JSON.stringify(data,null,2)+'\n');
const scope=await read('docs/SCOPE-CHANGE-REGISTER.json');
if(!scope.changes.some(x=>x.id==='SCOPE-017'))scope.changes.push({id:'SCOPE-017',title:'Personal Windows enrollment and explicit multi-device routing',origin:'Direct owner request on 2026-10-18',reason:'Connect this Windows computer through Personal Commands alongside the Mac, with reliable reconnect and future device enrollment.',workstreams:['CONN-01','EXP-01','MULTI-01'],displaces:[],status:'IMPLEMENTED_LIVE_ACCEPTANCE_PENDING',acceptance:'Real two-computer routing, privacy/stop, certificate trust, one-use enrollment, revocation, offline and restart acceptance; independently reachable cross-network hosting remains explicit.',report:'docs/MULTI-DEVICE-2026-10-18.md'});
scope.asOf='2026-10-18';await write('docs/SCOPE-CHANGE-REGISTER.json',scope);
const ledger=await read('docs/ROADMAP-STATUS.json');
for(const id of ['CONN-01','EXP-01','MULTI-01']){
 const item=ledger.features.find(x=>x.id===id);if(!item)throw Error('Unknown workstream '+id);
 item.latestDeviceExpansion={date:'2026-10-18',status:'IMPLEMENTED_LIVE_ACCEPTANCE_PENDING',report:'docs/MULTI-DEVICE-2026-10-18.md',limits:'Mac hub must be online and privately reachable. No independent worldwide Windows connectivity or reboot claim.'};
 if(!item.evidence.includes('docs/MULTI-DEVICE-2026-10-18.md'))item.evidence.push('docs/MULTI-DEVICE-2026-10-18.md');
}
await write('docs/ROADMAP-STATUS.json',ledger);
const catalog=await read('docs/CAPABILITY-REGISTRY.json');
for(const name of ['devices.list','devices.select','devices.capabilities','devices.call'])if(!catalog.mcpTools.some(x=>x.name===name))catalog.mcpTools.push({name,workstreams:['CONN-01','EXP-01','MULTI-01']});
catalog.asOf='2026-10-18';await write('docs/CAPABILITY-REGISTRY.json',catalog);
