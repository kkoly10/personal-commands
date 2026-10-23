import {writeRuntimeProvenance} from '../src/installation/runtime-provenance.mjs';
const [root,sourceCommit,nativeBase]=process.argv.slice(2);
if(!root||!sourceCommit||!nativeBase)throw Error('Usage: write-runtime-provenance.mjs root sourceCommit nativeBase');
const result=await writeRuntimeProvenance(root,{sourceCommit,nativeBase,nativeRebuilt:process.argv.includes('--rebuilt-native')});
if(result.state!=='verified')throw Error('RUNTIME_PROVENANCE_INVALID');
console.log(JSON.stringify(result));
