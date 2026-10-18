import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {clampInt} from '../src/utils.mjs';

test('native Control uses installed loopback configuration without touching owner state', {skip:process.platform!=='darwin'},async t=>{
 const source=await fs.readFile(new URL('../native/PersonalControlPanel.swift',import.meta.url),'utf8');
 const start=source.indexOf('// BEGIN LOCAL CONTROL CONNECTION');
 const end=source.indexOf('// END LOCAL CONTROL CONNECTION');
 assert.ok(start>=0&&end>start,'exact production connection helper must be present');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-control-connection-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const swift=`import Foundation
${source.slice(start,end)}
let input=try JSONSerialization.jsonObject(with:FileHandle.standardInput.readDataToEndOfFile()) as! [String:Any]
do {
 let route=input["route"] as? String ?? "status"
 let query=(input["query"] as? [String:String] ?? [:]).sorted{$0.key<$1.key}.map{URLQueryItem(name:$0.key,value:$0.value)}
 let url:URL
 if let directory=input["directory"] as? String {
  url=try PersonalControlConnection.routineURL(releaseRoot:URL(fileURLWithPath:directory),route:route,queryItems:query)
 } else {
  url=try PersonalControlConnection.routineURL(settings:PersonalControlConnection.settings(input["env"] as? String ?? ""),route:route,queryItems:query)
 }
 if input["request"] as? Bool == true {
  var request=URLRequest(url:url);request.timeoutInterval=3
  request.setValue("Bearer SYNTHETIC_CONTROL_FIXTURE",forHTTPHeaderField:"Authorization")
  let done=DispatchSemaphore(value:0)
  PersonalControlConnection.session.dataTask(with:request){data,response,error in
   if error != nil {print("REQUEST_FAILED")} else {print(String(data:data ?? Data(),encoding:.utf8) ?? "EMPTY")}
   done.signal()
  }.resume()
  if done.wait(timeout:.now()+5) != .success {exit(2)}
 } else {print(url.absoluteString)}
} catch {print("REJECTED");exit(1)}
`;
 const file=path.join(root,'Fixture.swift'),binary=path.join(root,'fixture');
 await fs.writeFile(file,swift);
 const build=spawnSync('/usr/bin/xcrun',['swiftc',file,'-o',binary],{encoding:'utf8',timeout:60000});
 assert.equal(build.status,0,build.stderr);
 function evaluate(input){return spawnSync(binary,[],{input:JSON.stringify(input),encoding:'utf8',timeout:10000});}
 function url(input,expected){const result=evaluate(input);assert.equal(result.status,0,result.stderr);assert.equal(result.stdout.trim(),expected);}
 async function request(input){
  return new Promise((resolve,reject)=>{
   const child=spawn(binary,[],{stdio:['pipe','pipe','pipe']});let out='',err='';
   const timer=setTimeout(()=>{child.kill();reject(Error('Native HTTP fixture timed out'));},10000);
   child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);
   child.once('error',error=>{clearTimeout(timer);reject(error);});
   child.once('close',status=>{clearTimeout(timer);resolve({status,out,err});});
   child.stdin.end(JSON.stringify({...input,request:true}));
  });
 }
 await t.test('defaults, quoted settings, first assignment and all existing routes',()=>{
  for(const route of ['status','privacy','workflow','routines','download-status'])url({route},'http://127.0.0.1:8790/personal/'+route);
  url({env:'# comment\r\n MCP_HOST = "localhost"\r\nMCP_PORT = \'9432\'\r\nMCP_PORT=8790\r\nMCP_HOST=evil.invalid'},'http://localhost:9432/personal/status');
  url({env:'MCP_HOST=::1\nMCP_PORT=9433'},'http://[::1]:9433/personal/status');
  url({env:'OTHER=value\nMCP_PORT=9434'},'http://127.0.0.1:9434/personal/status');
  url({env:'\uFEFFMCP_HOST=::1\nMCP_PORT=9435'},'http://[::1]:9435/personal/status');
 });
 await t.test('port parsing agrees with the actual Node configuration clamp',()=>{
  for(const raw of ['', 'invalid','0','-1','65536','999999999999999999999','999999999999999999999'.repeat(25),'8791suffix','+8792','8793.9','0x123','  8794  ']){
   url({env:'MCP_PORT='+raw},`http://127.0.0.1:${clampInt(raw,1,65535,8790)}/personal/status`);
  }
 });
 await t.test('download query remains a query and cannot change the destination',()=>{
  url({env:'MCP_HOST=::1\nMCP_PORT=9433',route:'download-status',query:{id:'job-123'}},'http://[::1]:9433/personal/download-status?id=job-123');
  const result=evaluate({route:'download-status',query:{id:'a&redirect=http://evil.invalid/#fragment'}});
  assert.equal(result.status,0,result.stderr);
  const parsed=new URL(result.stdout.trim());
  assert.equal(parsed.hostname,'127.0.0.1');assert.equal(parsed.pathname,'/personal/download-status');
  assert.deepEqual([...parsed.searchParams],[['id','a&redirect=http://evil.invalid/#fragment']]);assert.equal(parsed.hash,'');
 });
 await t.test('remote hosts, URL injection, and malformed routes fail closed',()=>{
  for(const host of ['','example.invalid','0.0.0.0','[::1]','127.0.0.1:8790','127.0.0.1@evil.invalid','localhost/evil','127.0.0.1#fragment','::ffff:127.0.0.1']){
   const result=evaluate({env:'MCP_HOST='+host});assert.equal(result.status,1,host);assert.equal(result.stdout.trim(),'REJECTED');
  }
  for(const route of ['','../health','/health','//evil.invalid','status?x=1','status#fragment','status%2f..','status\\evil'])assert.equal(evaluate({route}).status,1,route);
 });
 await t.test('settings come from the supplied release, and unreadable config cannot fall back to another agent',async()=>{
  const release=path.join(root,'release');await fs.mkdir(release);
  assert.equal(evaluate({directory:release}).status,1);
  await fs.writeFile(path.join(release,'.env'),'MCP_HOST=::1\nMCP_PORT=9436');
  url({directory:release},'http://[::1]:9436/personal/status');
 });
 await t.test('production request validates config before credential enrollment',()=>{
  const request=source.slice(source.indexOf('    private func routineRequest('),source.indexOf('    @objc private func routinesClicked()'));
  assert.ok(request.indexOf('PersonalControlConnection.routineURL(')>=0);
  assert.ok(request.indexOf('PersonalControlConnection.routineURL(')<request.indexOf('routineCredential()'));
  assert.doesNotMatch(request,/http:\/\/127\.0\.0\.1:8790/);
  assert.match(request,/PersonalControlConnection\.session\.dataTask/);
  assert.match(request,/\(200\.\.<300\)\.contains\(http\.statusCode\)/);
  assert.match(source,/routineRequest\("download-status",\s*queryItems:\[URLQueryItem\(name:"id",value:id\)\]/);
 });
 for(const host of ['127.0.0.1','::1'])await t.test(`compiled Swift sends real HTTP to custom ${host} port`,async()=>{
  const server=http.createServer((req,res)=>{
   res.writeHead(200,{'content-type':'application/json'});
   res.end(JSON.stringify({path:req.url,authorization:req.headers.authorization}));
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,host,resolve);});
  try {
   const result=await request({env:`MCP_HOST=${host}\nMCP_PORT=${server.address().port}`,route:'download-status',query:{id:'synthetic-job'}});
   assert.equal(result.status,0,result.err);
   assert.deepEqual(JSON.parse(result.out),{path:'/personal/download-status?id=synthetic-job',authorization:'Bearer SYNTHETIC_CONTROL_FIXTURE'});
  } finally {await new Promise(resolve=>server.close(resolve));}
 });
 await t.test('a redirect cannot forward a human credential to another listener',async()=>{
  let forwarded=0;
  const target=http.createServer((req,res)=>{forwarded++;res.end(JSON.stringify({forwarded:true}));});
  await new Promise((resolve,reject)=>{target.once('error',reject);target.listen(0,'127.0.0.1',resolve);});
  const origin=http.createServer((req,res)=>{res.writeHead(302,{location:`http://127.0.0.1:${target.address().port}/capture`});res.end(JSON.stringify({redirectBlocked:true}));});
  try {
   await new Promise((resolve,reject)=>{origin.once('error',reject);origin.listen(0,'127.0.0.1',resolve);});
   const result=await request({env:`MCP_PORT=${origin.address().port}`});
   assert.equal(result.status,0,result.err);
   assert.equal(forwarded,0,'native human requests must not follow even a loopback redirect');
   assert.deepEqual(JSON.parse(result.out),{redirectBlocked:true});
  } finally {
   await new Promise(resolve=>origin.close(resolve));
   await new Promise(resolve=>target.close(resolve));
  }
 });
});
