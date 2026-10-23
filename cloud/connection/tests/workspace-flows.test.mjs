import test from 'node:test';
import assert from 'node:assert/strict';
import {FileView, DraftStore, parentPath, homeLocation, resultView, fieldGroups, readContinuation} from '../public/app/flows.mjs';

const win='11111111-1111-4111-8111-111111111111',mac='22222222-2222-4222-8222-222222222222';
const sha='a'.repeat(64),page=(root,entries=[],extra={})=>({root,entries,snapshotSha256:sha,offset:0,nextOffset:null,moreAvailable:false,...extra});

test('late folder replies cannot replace a new computer or a newer folder request',()=>{
 const f=new FileView();f.select(win);const old=f.begin('C:\\Users\\Owner');f.select(mac);
 assert.equal(f.accept(old,page('/Users/owner')),false);assert.deepEqual(f.entries,[]);
 const first=f.begin('/Users/owner/A'),second=f.begin('/Users/owner/B');
 assert.equal(f.accept(first,page('/Users/owner/A')),false);assert.equal(f.accept(second,page('/Users/owner/B')),true);assert.equal(f.path,'/Users/owner/B');
 f.clear();assert.equal(f.accept(second,page('/Users/owner/B')),false);
});
test('directory pagination binds its original snapshot, offset and exact root',()=>{
 const f=new FileView();f.select(win);const t=f.begin('C:\\Docs');f.accept(t,page('C:\\Docs',[{path:'C:\\Docs\\café.txt',type:'file'}],{nextOffset:1,moreAvailable:true}));
 const next=f.begin(f.path,{append:true});assert.equal(next.snapshot,sha);assert.equal(next.offset,1);
 assert.throws(()=>f.accept(next,page('C:\\Other',[],{offset:1})),/changed/);
 const retry=f.begin(f.path,{append:true});assert.equal(f.accept(retry,page('C:\\Docs',[{path:'C:\\Docs\\日本語.txt',type:'file'}],{offset:1})),true);assert.equal(f.entries.length,2);
});
test('incomplete or unbounded file pages cannot be presented as complete directories',()=>{
 const f=new FileView();f.select(mac);let t=f.begin('/Users/owner');
 assert.throws(()=>f.accept(t,page('/Users/owner',[],{moreAvailable:true,nextOffset:null})),/incomplete/);
 t=f.begin('/Users/owner');assert.throws(()=>f.accept(t,{root:'/Users/owner'}),/incomplete/);
 t=f.begin('/Users/owner');f.accept(t,page('/Users/owner',[],{scanLimited:true,skipped:{protected:2}}));assert.equal(f.partial,true);
});
test('folder navigation preserves Windows drive/UNC roots and Unicode Mac paths',()=>{
 assert.equal(parentPath('C:\\Users\\Komlan','win32'),'C:\\Users');assert.equal(parentPath('C:\\','win32'),'C:\\');
 assert.equal(parentPath('\\\\server\\share\\日本語','win32'),'\\\\server\\share');assert.equal(parentPath('\\\\server\\share','win32'),'\\\\server\\share');
 assert.equal(parentPath('/Users/café/日本語','darwin'),'/Users/café');assert.equal(parentPath('/','darwin'),'/');
 assert.equal(homeLocation('C:\\Users\\Komlan','win32','Documents'),'C:\\Users\\Komlan\\Documents');assert.equal(homeLocation('/Users/café','darwin','Home'),'/Users/café');assert.throws(()=>homeLocation('/Users/x','darwin','../elsewhere'));
});
test('form drafts stay in bounded memory and never cross device/tool or survive disconnect',()=>{
 const d=new DraftStore(2);d.set(win,'filesystem.read',{path:'café.txt'});assert.equal(d.get(mac,'filesystem.read'),null);assert.equal(d.get(win,'filesystem.write'),null);
 const value=d.get(win,'filesystem.read');value.path='changed';assert.equal(d.get(win,'filesystem.read').path,'café.txt');
 d.set(win,'credential.fill_keychain',{secret:'NEVER_RETAIN'});assert.equal(d.get(win,'credential.fill_keychain'),null);
 d.set(mac,'filesystem.read',{path:'b'});d.set(mac,'shell.exec',{command:'c'});assert.equal(d.get(win,'filesystem.read'),null);d.clear();assert.equal(d.get(mac,'shell.exec'),null);
});
test('simple file forms keep required inputs visible and preserve optional native controls in Advanced',()=>{
 const schema={required:['path'],properties:{path:{type:'string'},offset:{type:'integer'},expectedSha256:{type:'string'},operationId:{type:'string'}}};
 const fields=fieldGroups('filesystem.read',schema);assert.deepEqual(fields.essential.map(x=>x[0]),['path']);assert.deepEqual(fields.advanced.map(x=>x[0]),['offset','expectedSha256']);
});
test('empty Unicode file previews and partial reads remain honest and are not HTML',()=>{
 let view=resultView({tool:'filesystem.read',body:{result:{content:'',encoding:'utf8',sourceSha256:sha}}});assert.equal(view.kind,'text');assert.equal(view.text,'');
 view=resultView({tool:'filesystem.read',body:{result:{text:'<script>café 日本語</script>',truncated:true,nextOffset:3,sourceSha256:sha}}});assert.equal(view.text,'<script>café 日本語</script>');assert.equal(view.partial,true);assert.equal(view.title,'File preview');
});
test('unknown effects, native refusals and nonzero command exits cannot look successful',()=>{
 assert.equal(resultView({tool:'shell.exec',unknown:true,body:{result:{rendered:'Maybe',exitCode:0}}}).status,'pending');
 assert.equal(resultView({tool:'shell.exec',body:{result:{rendered:'Failed',exitCode:2}}}).status,'failed');
 assert.equal(resultView({tool:'filesystem.read',body:{result:{error:{code:'PATH_PROTECTED'}}}}).status,'failed');
 assert.equal(resultView({tool:'process.exec',body:{result:{rendered:'actual stdout',exitCode:0}}}).text,'actual stdout');
 assert.match(resultView({tool:'shell.exec',body:{result:{rendered:'',exitCode:3}}}).emptyMessage,/command returned no output/);
});
test('read continuation requires a progressing native cursor and source hash, including long Unicode lines',()=>{
 const properties={expectedSha256:{},offset:{},characterOffset:{}},source={path:'/café.txt',truncated:true,sourceSha256:sha,offset:0,characterOffset:0,nextOffset:0,nextCharacterOffset:200};
 assert.deepEqual(readContinuation(source,properties),{path:'/café.txt',expectedSha256:sha,offset:0,characterOffset:200});
 for(const change of [{sourceSha256:null},{nextOffset:-1},{nextCharacterOffset:-1},{nextCharacterOffset:0},{nextOffset:0.5}])assert.equal(readContinuation({...source,...change},properties),null);
 assert.equal(readContinuation(source,{expectedSha256:{},offset:{}}),null);assert.equal(readContinuation(source,{}),null);
});
