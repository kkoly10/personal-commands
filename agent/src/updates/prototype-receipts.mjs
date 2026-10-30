// Durable terminal receipts for the isolated updater. Never expire an operation
// identity merely to admit new work; unknown/in-flight outcomes stay hot.
import fs from 'node:fs/promises';
import path from 'node:path';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {canonical,sha256,updateError} from './prototype-manifest.mjs';

export class PrototypeReceiptArchive {
 constructor(root,accountId,deviceId){this.root=path.join(root,'receipt-archive');this.accountId=accountId;this.deviceId=deviceId;this.index={};this.obsolete=new Set();}
 async directory(create=false,kind=null){
  if(kind&&!await this.directory(create))return false;
  const directory=kind?path.join(this.root,kind):this.root;
  if(create)await fs.mkdir(directory,{recursive:true,mode:0o700});
  try{const stat=await fs.lstat(directory);if(!stat.isDirectory()||stat.isSymbolicLink())throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');return true;}
  catch(error){if(error.code==='ENOENT'&&!create)return false;throw error;}
 }
 file(digest,kind){if(!/^[a-f0-9]{64}$/.test(digest))throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');return path.join(this.root,kind,digest+'.json');}
 async record(digest,kind,maxBytes){
  if(!await this.directory(false,kind))throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');
  try{
   const file=this.file(digest,kind),stat=await fs.lstat(file);
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>maxBytes)throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');
   const text=await fs.readFile(file,'utf8');if(sha256(text)!==digest)throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');return JSON.parse(text);
  }catch{throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');}
 }
 async catalog(id){
  const prefix=sha256(id).slice(0,2),digest=this.index[prefix];if(!digest)return {schema:1,accountId:this.accountId,deviceId:this.deviceId,prefix,entries:{}};
  const catalog=await this.record(digest,'catalogs',1048576);
  if(catalog.schema!==1||catalog.accountId!==this.accountId||catalog.deviceId!==this.deviceId||catalog.prefix!==prefix||!catalog.entries||typeof catalog.entries!=='object'||Array.isArray(catalog.entries)||Object.keys(catalog.entries).length>10000||Object.entries(catalog.entries).some(([key,value])=>!/^[a-f0-9]{64}$/.test(key)||!key.startsWith(prefix)||typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value)))throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');
  return catalog;
 }
 async read(id){
  const catalog=await this.catalog(id),digest=catalog.entries[sha256(id)];if(!digest)return null;
  try{
   const record=await this.record(digest,'receipts',16384);
   if(record.schema!==1||record.accountId!==this.accountId||record.deviceId!==this.deviceId||record.operationId!==id||typeof record.receipt?.fingerprint!=='string'||!/^([a-f0-9]{64})$/.test(record.receipt.fingerprint)||!['completed','not_started'].includes(record.receipt.status))throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');
   if(record.receipt.status==='completed'&&record.receipt.result?.operationId!==id)throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');
   return record.receipt;
  }catch{throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');}
 }
 async put(id,receipt){
  if(!['completed','not_started'].includes(receipt.status))throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');
  const old=await this.read(id);
  if(old){
   if(old.fingerprint!==receipt.fingerprint||old.status==='completed'&&canonical(old)!==canonical(receipt))throw updateError('UPDATE_RECEIPT_ARCHIVE_CONFLICT');
   if(canonical(old)===canonical(receipt))return;
  }
  const text=canonical({schema:1,accountId:this.accountId,deviceId:this.deviceId,operationId:id,receipt})+'\n';
  if(Buffer.byteLength(text)>16384)throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');
  // Publish immutable files before changing the journal's bounded shard root.
  // A crash leaves either the old hot receipt/catalog or the new complete one.
  await this.directory(true,'receipts');await this.directory(true,'catalogs');
  const catalog=await this.catalog(id),key=sha256(id),oldReceipt=catalog.entries[key],oldCatalog=this.index[catalog.prefix];
  const receiptDigest=sha256(text);await atomicPrivateWrite(this.file(receiptDigest,'receipts'),text);
  catalog.entries[key]=receiptDigest;const catalogText=canonical(catalog)+'\n';
  if(Buffer.byteLength(catalogText)>1048576)throw updateError('UPDATE_RECEIPT_ARCHIVE_INVALID');
  const catalogDigest=sha256(catalogText);await atomicPrivateWrite(this.file(catalogDigest,'catalogs'),catalogText);this.index[catalog.prefix]=catalogDigest;
  if(oldCatalog&&oldCatalog!==catalogDigest)this.obsolete.add(this.file(oldCatalog,'catalogs'));
  if(oldReceipt&&oldReceipt!==receiptDigest)this.obsolete.add(this.file(oldReceipt,'receipts'));
 }
 async committed(){
  // Only after the caller has durably published the new journal roots may an
  // obsolete immutable catalog/receipt be removed. Unlink failure keeps it.
  for(const file of [...this.obsolete]){try{await fs.unlink(file);this.obsolete.delete(file);}catch(error){if(error.code==='ENOENT')this.obsolete.delete(file);}}
 }
}
