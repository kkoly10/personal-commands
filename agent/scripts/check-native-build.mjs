import path from 'node:path';import {fileURLToPath} from 'node:url';import {assertNativeBuild} from '../src/native-build-state.mjs';
import {assertPtyBuild} from '../src/pty-build-state.mjs';
if(process.platform==='darwin'){const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');await assertNativeBuild(root);await assertPtyBuild(root);}
if(process.platform==='darwin'){const {verifyOcrBuild}=await import('../src/documents/ocr-build.mjs');await verifyOcrBuild(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'));}
