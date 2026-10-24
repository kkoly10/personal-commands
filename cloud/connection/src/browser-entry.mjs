import fs from 'node:fs/promises';

// One public, credential-free shell for hosted and loopback development.
// Executor discovery and viewer credentials remain behind /app/api/ guards.
export async function serveBrowserEntry(req,res,{relayUrl}={}){
 const pathname=new URL(req.url,'https://connection.invalid').pathname;
 if(!['/browser','/browser/'].includes(pathname)||!['GET','HEAD'].includes(req.method))return false;
 let connect="'self'";
 try{const relay=new URL(relayUrl);if(relay.protocol==='wss:'&&!relay.username&&!relay.password)connect+=' '+relay.origin;}catch{}
 const body=await fs.readFile(new URL('../public/browser/web.html',import.meta.url));
 res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src ${connect}; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`});
 res.end(req.method==='HEAD'?undefined:body);return true;
}
