import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

test('actual local developer server serves both browser entries with the hosted media policy',async t=>{
 const child=spawn(process.execPath,[fileURLToPath(new URL('../scripts/web-dev.mjs',import.meta.url))],{env:{...process.env,PORT:'0',PC_OWNER_TOKEN:'synthetic-local-developer-owner-proof',PC_PUBLIC_URL:'https://hub.invalid',PC_AUTH_SUPABASE_URL:'',PC_AUTH_SUPABASE_KEY:'',PC_BROWSER_RELAY_URL:'wss://relay.example.test/browser/v1/media'},stdio:['ignore','pipe','pipe']});
 t.after(async()=>{if(child.exitCode===null){const exited=once(child,'exit');child.kill('SIGTERM');await exited;}});
 const address=await new Promise((resolve,reject)=>{
  let output='';const timer=setTimeout(()=>reject(Error('Developer server startup deadline')),10000);
  child.once('error',error=>{clearTimeout(timer);reject(error);});
  child.once('exit',()=>{clearTimeout(timer);reject(Error('Developer server exited before readiness'));});
  child.stdout.on('data',chunk=>{output+=chunk;for(const line of output.split('\n')){try{const v=JSON.parse(line);if(v.service==='Personal Commands web workspace'){clearTimeout(timer);resolve(new URL(v.url).origin);}}catch{}}});
 });
 for(const path of ['/browser','/browser/']){
  const response=await fetch(address+path);
  assert.equal(response.status,200,path);
  assert.match(response.headers.get('content-type'),/^text\/html/);
  assert.match(response.headers.get('content-security-policy'),/connect-src 'self' wss:\/\/relay\.example\.test;/);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const html=await response.text();assert(html.includes('Take control'));assert(html.includes('Sign in to workspace'));assert(!html.includes('synthetic-local-developer-owner-proof'));
 }
 const blocked=await fetch(address+'/app/api/browser/executors');assert.equal(blocked.status,401);assert.equal((await blocked.json()).error.code,'WEB_SESSION_REQUIRED');
});
