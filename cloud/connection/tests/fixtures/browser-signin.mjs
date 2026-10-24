import http from 'node:http';
import {randomBytes} from 'node:crypto';
// Loopback-only synthetic account. Never accepts or stores an owner's login.
export const fixtureCredentials={email:'fixture-user@example.test',password:'synthetic-password-20261024'};
export async function createSignInFixture(){
 const cookie=randomBytes(24).toString('hex'),proof={submissions:0,failedAttempts:0,authenticatedRequests:0,agentContinuations:0};
 const server=http.createServer(async(req,res)=>{
  res.setHeader('cache-control','no-store');
  if(req.url==='/proof'){res.setHeader('content-type','application/json');res.end(JSON.stringify(proof));return;}
  if(req.url==='/signin'&&req.method==='POST'){
   let body='';for await(const part of req){body+=part;if(body.length>4096){res.writeHead(413);res.end();return;}}
   const form=new URLSearchParams(body);proof.submissions++;
   if(form.get('email')!==fixtureCredentials.email||form.get('password')!==fixtureCredentials.password){proof.failedAttempts++;res.writeHead(401);res.end('Synthetic login failed');return;}
   res.writeHead(303,{'set-cookie':'pc_fixture='+cookie+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600',location:'/inside'});res.end();return;
  }
  if(['/inside','/report'].includes(req.url)){
   const authenticated=(req.headers.cookie??'').split(';').some(s=>s.trim()==='pc_fixture='+cookie);
   if(!authenticated){res.writeHead(303,{location:'/'});res.end();return;}
   proof.authenticatedRequests++;if(req.url==='/report')proof.agentContinuations++;
   res.setHeader('content-type','text/html; charset=utf-8');res.end(req.url==='/report'?'<title>Private fixture report</title><h1>Private fixture report ready</h1>':'<title>Signed in to owned fixture</title><h1>Signed in to owned fixture</h1><a href="/report">Continue task</a>');return;
  }
  res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><title>Owned synthetic sign-in</title><form method="POST" action="/signin"><input name="email" type="email" aria-label="Fixture email" style="position:absolute;left:20px;top:20px;width:250px;height:40px"><input name="password" type="password" aria-label="Fixture password" style="position:absolute;left:20px;top:90px;width:250px;height:40px"><button style="position:absolute;left:20px;top:160px">Sign in to fixture</button></form>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {server,origin:'http://127.0.0.1:'+server.address().port,proof,close:async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
