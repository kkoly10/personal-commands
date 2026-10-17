import test from 'node:test';import assert from 'node:assert/strict';
import {previewTarget as t,checkProject,checkSecret,checkDeployment} from './preview-guards.mjs';
test('preview project requires the exact team, project and existing protection',()=>{
 const p={id:t.project,accountId:t.team,name:t.name,ssoProtection:{deploymentType:'all_except_custom_domains'}};checkProject(p);
 for(const change of [{id:'other'},{accountId:'other'},{name:'other'},{ssoProtection:null},{ssoProtection:{deploymentType:'all_except_custom_domains',enabled:false}}])assert.throws(()=>checkProject({...p,...change}));
});
test('QA Secret metadata must be write-only, branch scoped and Preview only',()=>{
 const e={id:'env_qa',key:'PC_G2_SECRET',type:'sensitive',target:['preview'],gitBranch:t.branch};assert.equal(checkSecret(e,e.key).id,e.id);
 for(const change of [{target:['production']},{target:['preview','development']},{type:'encrypted'},{gitBranch:'main'},{key:'OTHER'},{id:''}])assert.throws(()=>checkSecret({...e,...change},e.key));
});
test('only the exact disposable preview deployment may be accepted for cleanup',()=>{
 const d={id:'dpl_Qa123',projectId:t.project,name:t.name,url:'qc-preview-qa123-komlan-kouhikos-projects.vercel.app',target:null};assert.equal(checkDeployment(d).target,'preview');
 for(const change of [{projectId:'other'},{name:'other'},{target:'production'},{url:'unrelated.vercel.app'},{id:'qc-preview'}])assert.throws(()=>checkDeployment({...d,...change}));
});
