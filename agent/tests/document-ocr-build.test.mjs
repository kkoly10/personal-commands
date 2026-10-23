import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {verifyOcrBuild} from '../src/documents/ocr-build.mjs';
test('OCR build binding rejects missing, stale source, stale binary and wrong manifest version',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-ocr-build-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));await fs.mkdir(path.join(root,'native'));await fs.mkdir(path.join(root,'bin'));
 await assert.rejects(verifyOcrBuild(root),{code:'DOCUMENT_OCR_BUILD_REQUIRED'});
 const sha=s=>createHash('sha256').update(s).digest('hex'),source=path.join(root,'native/DocumentOCR.swift'),binary=path.join(root,'bin/pc-document-ocr'),manifest=path.join(root,'bin/document-ocr-build.json'),record={version:1,sourceSha256:sha('owned source'),binarySha256:sha('owned binary')};
 await fs.writeFile(source,'owned source');await fs.writeFile(binary,'owned binary');await fs.writeFile(manifest,JSON.stringify(record));await verifyOcrBuild(root);
 for(const [file,changed] of [[source,'changed source'],[binary,'changed binary'],[manifest,JSON.stringify({...record,version:2})]]){const original=await fs.readFile(file);await fs.writeFile(file,changed);await assert.rejects(verifyOcrBuild(root),{code:'DOCUMENT_OCR_BUILD_REQUIRED'});await fs.writeFile(file,original);}await verifyOcrBuild(root);
});
