import path from 'node:path';import {fileURLToPath} from 'node:url';import {assertNativeBuild} from '../src/native-build-state.mjs';
if(process.platform==='darwin')await assertNativeBuild(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'));
