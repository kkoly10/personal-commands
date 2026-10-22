import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildBrowserWorkerPackage} from '../src/browser/worker-package.mjs';
const repo=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
try{
  const output=path.resolve(process.argv[2]??'output/browser-worker/personal-commands-browser.tar.gz');
  console.log(JSON.stringify(await buildBrowserWorkerPackage({repo,output})));
}catch(error){console.error(JSON.stringify({ok:false,code:error.code??'BROWSER_WORKER_PACKAGE_FAILED'}));process.exitCode=1;}
