import fs from 'node:fs/promises';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url),source=await fs.readFile(new URL('browser-ui/view.html',root),'utf8'),css=await fs.readFile(new URL('browser-ui/style.css',root),'utf8');
const bundle=await build({entryPoints:[fileURLToPath(new URL('browser-ui/app.mjs',root))],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'none'});
// Dependency templates can contain literal CRLF even on Linux. Git's text
// normalization must not change the committed build after a fresh checkout.
const js=bundle.outputFiles[0].text.replace(/\r\n/g,'\n');
const files={'browser/app.html':source.replace('<!-- PC_STYLE -->',()=>'<style>'+css+'</style>').replace('<!-- PC_SCRIPT -->',()=>'<script type="module">'+js.replace(/<\/script/gi,'<\\/script')+'</script>'),'browser/web.html':source.replace('<!-- PC_STYLE -->','<link rel="stylesheet" href="/browser/browser.css">').replace('<!-- PC_SCRIPT -->','<script type="module" src="/browser/browser.js"></script>'),'browser/browser.js':js,'browser/browser.css':css};
for(const [name,bytes]of Object.entries(files)){const file=new URL('public/'+name,root);if(process.argv.includes('--check')){if(await fs.readFile(file,'utf8').catch(()=>null)!==bytes)throw Error('Browser UI build is stale: '+name);}else{await fs.mkdir(new URL('./',file),{recursive:true});await fs.writeFile(file,bytes);}}
console.log(JSON.stringify({browserUiBuilt:true,checked:process.argv.includes('--check'),scriptBytes:Buffer.byteLength(js)}));
