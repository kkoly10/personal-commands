import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {AgentError} from '../errors.mjs';

export async function verifyOcrBuild(root){
 try{
  const expected=JSON.parse(await fs.readFile(path.join(root,'bin/document-ocr-build.json'),'utf8'));
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  if(expected.version!==1||expected.sourceSha256!==sha(await fs.readFile(path.join(root,'native/DocumentOCR.swift')))||expected.binarySha256!==sha(await fs.readFile(path.join(root,'bin/pc-document-ocr'))))throw Error();
 }catch{throw new AgentError('Native document OCR helper is missing or stale. Build before packaging.','DOCUMENT_OCR_BUILD_REQUIRED');}
}
