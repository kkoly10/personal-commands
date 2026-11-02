import fs from 'node:fs/promises';
import path from 'node:path';
import {createPrivateKey} from 'node:crypto';
import {buildReleaseOffer,readPublisherInput} from '../src/updates/release-publisher.mjs';

try{
 const args=process.argv.slice(2),options={};
 while(args.length){const flag=args.shift();if(!['--plan','--key-file','--key-id','--out'].includes(flag)||!args.length||options[flag])throw Object.assign(Error(),{code:'RELEASE_PUBLISHER_USAGE'});options[flag]=args.shift();}
 if(Object.keys(options).length!==4||['--plan','--key-file','--out'].some(k=>!path.isAbsolute(options[k])))throw Object.assign(Error(),{code:'RELEASE_PUBLISHER_USAGE'});
 const plan=JSON.parse((await readPublisherInput(options['--plan'],65536)).toString('utf8')),privateKey=createPrivateKey(await readPublisherInput(options['--key-file'],32768,{privateFile:true}));
 const result=await buildReleaseOffer(plan,{keyId:options['--key-id'],privateKey});
 const out=await fs.open(options['--out'],'wx',0o600);try{await out.writeFile(JSON.stringify(result.envelope,null,2)+'\n');await out.sync();}finally{await out.close();}
 console.log(JSON.stringify(result.summary));
}catch(error){console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]+$/.test(error.code??'')?error.code:'RELEASE_PUBLISHER_FAILED'},usage:'node scripts/create-release-offer.mjs --plan <absolute JSON> --key-file <private Ed25519 PEM> --key-id <configured publisher> --out <new absolute JSON>'}));process.exitCode=1;}
