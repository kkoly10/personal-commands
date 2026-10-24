// Qualification probe, not a normal passing unit test. Exit 1 records an open gap.
// The input is source syntax, with no credential value or credential access.
import {createHash} from 'node:crypto';import {publicToolOutput} from '../../agent/src/output-boundary.mjs';
const source="const token=(req.headers.cookie??''); const form={password:DEMO_PASSWORD};",sha=x=>createHash('sha256').update(x).digest('hex');
const returned=publicToolOutput('filesystem.read',{path:'owned-example.mjs',text:source,sourceSha256:sha(source),decodingLossy:false,lineEndingNormalization:'NONE'});
const result={qualification:'model-visible-source-fidelity',sourceContentPreserved:returned.text===source,sourceSha256:sha(source),returnedTextSha256:sha(returned.text),transformationExplicitlyDeclared:returned.outputTransformed===true||returned.redacted===true,knownSyntheticSourceOnly:true,secretFilterDisabled:false};
console.log(JSON.stringify(result));process.exitCode=result.sourceContentPreserved||result.transformationExplicitlyDeclared?0:1;
