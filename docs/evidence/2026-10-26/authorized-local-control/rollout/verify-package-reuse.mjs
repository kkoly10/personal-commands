import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const root=path.dirname(fileURLToPath(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const mbytes=await fs.readFile(path.join(root,'SOURCE.json'));if(sha(mbytes)!==process.argv[2])throw Error('FROZEN_SOURCE_CHANGED');const m=JSON.parse(mbytes);
for(const item of m.inventory){const file=path.join(root,'source',item.path),st=await fs.lstat(file),data=await fs.readFile(file);if(!st.isFile()||st.isSymbolicLink()||data.length!==item.bytes||sha(data)!==item.sha256)throw Error('FROZEN_SOURCE_FILE_CHANGED');}
const previous=JSON.parse(await fs.readFile(path.join(root,'update-status.json'),'utf8'));if(previous.phase!=='failed_before_activation'||previous.reason!=='CURRENT_WORKER_HAS_ACTIVE_CHILD_PROCESSES')throw Error('REUSE_REQUIRES_KNOWN_NO_ACTIVATION');
const {verifyCompanion}=await import('./source/agent/src/companion/package.mjs');const result=JSON.parse(await fs.readFile(path.join(root,'package-result.json'),'utf8'));const actual=await verifyCompanion(path.join(root,'companion'));
if(actual.sourceCommit!==m.sourceCommit||actual.treeDigest!=='92473429a9a78ec2e613a6121756a3640190a69a697c561c6cabed7359d427a1'||actual.treeDigest!==result.treeDigest)throw Error('VERIFIED_PACKAGE_CHANGED');
for(const item of m.inventory){const file=path.join(root,'companion',item.path.slice(6));if(await fs.access(file).then(()=>true,()=>false)&&sha(await fs.readFile(file))!==item.sha256)throw Error('PACKAGED_SOURCE_CHANGED');}
console.log(JSON.stringify({verified:true,sourceCommit:actual.sourceCommit,treeDigest:actual.treeDigest,reusedKnownNoActivationPackage:true}));
