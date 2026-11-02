// Deliberate failure injection into a disposable prototype supervisor only.
import {createPublicKey} from 'node:crypto';
import {PrototypeUpdateSupervisor} from '../../src/updates/prototype-supervisor.mjs';
process.once('message',async args=>{
 let armed=false,supervisor;
 const reportAndExit=async code=>{const state={faultInjected:true,code,workerPids:[supervisor.current?.child.pid,supervisor.candidate?.child.pid].filter(Boolean)};await new Promise(resolve=>process.send(state,resolve));process.exit(code);};
 const hooks=args.mode==='effect-receipt'?{beforePersist:async journal=>{if(armed&&Object.values(journal.receipts).some(r=>r.status==='completed'))await reportAndExit(78);}}:args.mode==='before-selection'?{beforeSelection:async()=>{if(armed)await reportAndExit(77);}}:{afterSelection:async()=>{if(armed)await reportAndExit(77);}};
 try{
  supervisor=await new PrototypeUpdateSupervisor({root:args.root,keys:new Map([['fixture-key',createPublicKey({key:Buffer.from(args.publicKey,'base64'),format:'der',type:'spki'})]]),origin:args.origin,accountId:'fixture-account',deviceId:'fixture-device',capabilities:['commands','receipts','browser-media'],autoActivate:false,hooks}).init();
  await supervisor.receive(args.first);await supervisor.activate();
  if(args.mode==='effect-receipt'){armed=true;await supervisor.submit('crash-after-effect',{marker:'once-before-lost-receipt'});}
  else{await supervisor.submit('completed-before-crash',{marker:'completed'});await supervisor.receive(args.second);armed=true;await supervisor.activate();}
  throw Error('Expected injected exit did not occur');
 }catch(e){process.send?.({error:e.code??e.message});await supervisor?.close().catch(()=>{});process.exitCode=1;process.disconnect?.();}
});
