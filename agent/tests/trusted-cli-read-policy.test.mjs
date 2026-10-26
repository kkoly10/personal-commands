import test from 'node:test';
import assert from 'node:assert/strict';
import {ProfilePolicyGate} from '../src/authorization/policy-gate.mjs';
import {VerifiedTargetRegistry} from '../src/authorization/target-registry.mjs';
const meta={sideEffect:true,capability:'process',rawProcess:true};
const gate=()=>new ProfilePolicyGate({policyProfile:'personal_trusted_owner'},{ownerAuthority:{verifiedOwnerTrust:async()=>true},targetResolver:new VerifiedTargetRegistry([])});
const request=(executable,args,extra={})=>({tool:'process.exec',meta,args:{executable,args,cwd:process.cwd()},...extra});
const reads=[
 ['gh',['pr','diff','30']],['gh',['pr','diff']],['gh',['pr','diff','30','--patch','--color=never']],
 ['gh',['-R','owner/repo','pr','diff','30','-e','generated/*','--exclude=vendor/*']],
 ['C:\\Program Files\\GitHub CLI\\GH.EXE',['pr','diff','30','--name-only']],
 ['/opt/homebrew/bin/gh',['issue','list']],['gh',['issue','ls','--repo=owner/repo','-L20','--state','all']],
 ['gh',['issue','list','-a','@me','-S','is:open','--json','number,title','-q','.[].number']],
 ['gh',['api','user']],['gh',['api','--method','GET','user']],['gh',['api','user','--method=GET']],
 ['gh',['api','user','-XGET']],['gh',['api','user','-X=GET']],['gh',['api','repos/{owner}/{repo}/issues?state=open','--paginate','--slurp']],
 ['gh',['api','user','-H','Accept: application/vnd.github+json','--header=X-GitHub-Api-Version: 2022-11-28']],
 ['vercel',['logs','https://owned-fixture.vercel.app']],['C:\\tools\\vercel.cmd',['logs','dpl_disposable','--no-follow','--json']],
 ['vercel',['--scope','owned-team','logs','--deployment=dpl_disposable','--environment','production','--since','1h']],
 ['vercel',['logs','requests','--query','httpStatus >= 500','--limit=10']],
 ['vercel',['logs','runtime','-p','owned-project','-q','level:error','--json']],
 ['supabase',['db','lint','--local']],['C:\\tools\\SUPABASE.EXE',['--workdir','C:\\disposable','db','lint','--local=true','-s','public','--level','warning']],
 ['supabase',['db','lint','--local','--fail-on=error','--output','json']]
];
test('verified Full allows canonical CLI reads without inventing a cloud write target',async()=>{
 for(const [executable,args]of reads){const r=await gate().decide(request(executable,args));assert.equal(r.manifest.impact,'read',JSON.stringify([executable,args]));assert.equal(r.result.decision,'ALLOW');assert.equal(r.result.reasonCode,'READ_ONLY');await gate().enforce(request(executable,args));}
});
test('API method, payload, GraphQL, override headers and ambiguous syntax remain non-read operations',async()=>{
 const cases=[['api','user','-XPOST'],['api','user','--method=DELETE'],['api','user','--method','PATCH'],
  ['api','user','--method','get'],['api','user','--method','GET','-XPOST'],['api','user','-XGET','--method=GET'],
  ['api','user','--method'],['api','user','-f','name=demo'],['api','user','-fname=demo'],['api','user','-F','name=demo'],
  ['api','user','--field=name=demo'],['api','user','--raw-field','name=demo'],['api','user','--input','payload.json'],
  ['api','user','--input=payload.json','-XGET'],['api','user','-XGET','-f','name=demo'],
  ['api','graphql','-XGET'],['api','/graphql','--method=GET'],['api','%67raphql','-XGET'],['api','https://api.github.com/graphql?query=mutation%20fixture','-XGET'],
  ['api','user','-H','X-HTTP-Method-Override: DELETE'],['api','user','--header=Authorization: fixture'],['api','user','-H','Accept: application/json\r\nX-HTTP-Method-Override: DELETE'],
  ['api','user','--unknown'],['api','user','extra'],['api','user','--','--method=GET']];
 for(const args of cases){const r=await gate().decide(request('gh',args));assert.notEqual(r.manifest.impact,'read',JSON.stringify(args));assert.notEqual(r.result.decision,'ALLOW');await assert.rejects(gate().enforce(request('gh',args)),{code:'AUTHORIZATION_REQUIRED'});}
});
test('mutation lookalikes, unknown options, command words inside values and scope changes do not earn read classification',async()=>{
 const cases=[['gh',['issue','delete','30']],['gh',['pr','merge','30']],['gh',['pr','diff','30','--force=true']],
  ['gh',['issue','list','--delete=30']],['gh',['--repo','pr','diff','30']],['gh',['pr','diff','--repo']],
  ['gh',['pr','diff','30','--unrecognized']],['gh',['issue','list','create']],['gh',['issue','list','--json=number','--yes']],
  ['vercel',['deploy']],['vercel',['logs','--delete=true']],['vercel',['logs','dpl_fixture','--output','file.log']],
  ['vercel',['--scope','logs','deploy']],['vercel',['logs','dpl_fixture','remove']],
  ['supabase',['db','push','--local']],['supabase',['db','reset','--local']],['supabase',['db','lint','--linked']],
  ['supabase',['db','lint','--local','--linked']],['supabase',['db','lint','--local=false']],
  ['supabase',['db','lint','--local','--db-url=postgres://fixture']],['supabase',['db','lint','--local','--create-ticket']],
  ['supabase',['db','lint','--local','--unknown']],['supabase',['db','lint','--local','--local=false']]];
 for(const [executable,args]of cases){const r=await gate().decide(request(executable,args));assert.notEqual(r.manifest.impact,'read',JSON.stringify([executable,args]));assert.notEqual(r.result.decision,'ALLOW');}
});
test('new read classification retains Stop, Private Human and standing policy controls',async()=>{
 for(const [executable,args]of reads){for(const [extra,reason]of [[{killSwitch:true},'KILL_SWITCH_ACTIVE'],[{privateHuman:true},'PRIVATE_HUMAN_ACTIVE']]){const r=await gate().decide(request(executable,args,extra));assert.equal(r.result.decision,'BLOCK');assert.equal(r.result.reasonCode,reason);}}
 const standing=new ProfilePolicyGate({policyProfile:'personal_trusted_owner',standingPermissions:{'process.exec':'block'}},{ownerAuthority:{verifiedOwnerTrust:async()=>true},targetResolver:new VerifiedTargetRegistry([])});
 assert.equal((await standing.decide(request('gh',['api','user']))).result.reasonCode,'STANDING_BLOCK');
});
