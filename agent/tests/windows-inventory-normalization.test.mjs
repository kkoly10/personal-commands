import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeWindowsInventory} from '../src/platform/windows-inventory.mjs';
import {cloudResult} from '../src/devices/worker.mjs';
import {publicTransportOutput} from '../src/output-boundary.mjs';

test('Windows inventory keeps valid registry text and the original result shape',()=>{
 const source={apps:[{name:'Québec 🧪',version:'1.0',publisher:'Maker',installLocation:'C:\\Apps'}]};
 assert.equal(normalizeWindowsInventory(source),source);
 assert.deepEqual(cloudResult(source),source);
});

test('Windows inventory replaces only JSONB-incompatible code units and marks every affected field',()=>{
 const source={apps:[
  {name:'Before\0After',version:'1\ud800.2',publisher:'Publisher 🧪',installLocation:'C:\\Apps\udfff'},
  {name:'Healthy',version:null,publisher:['Valid','Bad\0Entry'],installLocation:'C:\\Healthy'}
 ]};
 const result=normalizeWindowsInventory(source);
 assert.deepEqual(result.apps[0],{
  name:'Before\ufffdAfter',version:'1\ufffd.2',publisher:'Publisher 🧪',installLocation:'C:\\Apps\ufffd',
  textNormalization:{fields:['name','version','installLocation'],replacement:'U+FFFD'}
 });
 assert.deepEqual(result.apps[1],{
  name:'Healthy',version:null,publisher:['Valid','Bad\ufffdEntry'],installLocation:'C:\\Healthy',
  textNormalization:{fields:['publisher'],replacement:'U+FFFD'}
 });
 assert.deepEqual(result.inventoryTextNormalization,{affectedApps:2,replacement:'U+FFFD'});
 assert.equal(source.apps[0].name,'Before\0After','registry source remains untouched');
 const transport=publicTransportOutput('app.inventory',result);
 assert.deepEqual(transport,result,'transport retains normalized app names and loss markers');
 assert.deepEqual(cloudResult(transport),result,'normalized inventory can be stored in a cloud receipt');
});

test('Windows inventory does not alter valid surrogate pairs or literal escape text',()=>{
 const source=JSON.parse('{"apps":[{"name":"Emoji \\ud83e\\uddea and literal \\\\u0000","version":"2","publisher":null,"installLocation":"C:\\\\Apps"}]}');
 assert.equal(normalizeWindowsInventory(source),source);
});
