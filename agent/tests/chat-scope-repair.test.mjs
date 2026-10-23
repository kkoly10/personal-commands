import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {tempConfig} from './helpers.mjs';
import {SearchManager} from '../src/search-manager.mjs';
import {ProcessManager} from '../src/process-manager.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {officeSpec} from '../src/documents/spec.mjs';
import {documentEnvironment,isolatedPythonArguments} from '../src/documents/isolated-runtime.mjs';
import {ClientRegistry,tokenDigest} from '../src/client-registry.mjs';
import {fileURLToPath} from 'node:url';
import {createTerminalTools} from '../src/tools/terminal.mjs';

const python=process.env.PC_DOCUMENT_TEST_PYTHON,renderer=process.env.PC_DOCUMENT_TEST_RENDERER;
const native={skip:python&&renderer?false:'Requires configured independent document Python and supported renderer.'};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const py=(code,args=[])=>execFileSync(python,isolatedPythonArguments(['-c',code,...args]),{env:documentEnvironment(),encoding:'utf8',timeout:45000});
async function owned(t,{runtime=false}={}){
 const c=await tempConfig({mode:'full',localMcpToken:'scope-test-'+randomUUID(),allowedExecutables:new Set(['node','python','python3']),documentBackends:{python,soffice:renderer,node:process.execPath,rendererKind:process.env.PC_DOCUMENT_TEST_RENDERER_KIND??'libreoffice'}});
 const m=runtime?await new AgentRuntime(c).init():new ProcessManager(c);
 t.after(async()=>{if(runtime)await m.close();else{m.stopAll('SIGTERM');await Promise.all([...m.sessions.values()].map(s=>s.done));}if(process.env.PC_SCOPE_REPAIR_EVIDENCE){const dest=path.join(process.env.PC_SCOPE_REPAIR_EVIDENCE,'owned-'+randomUUID());await fs.cp(c.__root,dest,{recursive:true});await fs.writeFile(path.join(dest,'TEST-NAME.txt'),t.name+'\n');}await fs.rm(c.__root,{recursive:true,force:true});});
 const out=path.join(c.__root,'out');await fs.mkdir(out);
 return {c,m,out,call:(tool,args)=>m.call(tool,args)};
}
test('legacy literal search advertises live regex/streaming discovery without changing literal semantics',async t=>{
 const {c}=await owned(t),s=new SearchManager(c);t.after(()=>s.close());await fs.writeFile(path.join(c.__root,'a.txt'),'INV-101\nINV-(101|202)\n');
 const r=await s.search({path:c.__root,pattern:'INV-(101|202)',extensions:['txt']},{ownerClientId:'scope-owner'});
 assert.equal(r.regex,false);assert.equal(r.resultCount,1);assert.equal(r.results[0].line,2);
 assert.equal(r.discovery.tool,'agent.capabilities');assert.equal(r.discovery.regexRequiresExplicitFlag,true);assert.deepEqual(r.discovery.streamingTools,['filesystem.search_start','filesystem.search_read','filesystem.search_cancel']);
});
test('cancel receipt distinguishes requested stop from observed worker termination',async t=>{
 const {c}=await owned(t),s=new SearchManager(c);t.after(()=>s.close());await fs.writeFile(path.join(c.__root,'slow'),'a'.repeat(24000)+'!');const r=await s.start({path:c.__root,pattern:'(a+)+$',regex:true},{ownerClientId:'scope-owner'});
 const done=await s.cancel({searchId:r.searchId},{ownerClientId:'scope-owner'});assert.equal(done.status,'cancelled');assert.equal(done.workerStopped,true);assert.equal(s.get(r.searchId,{ownerClientId:'scope-owner'}).worker.threadId,-1);
});
test('interactive input can explicitly end stdin, flush once and let the actual process exit naturally',async t=>{
 const {c,m}=await owned(t);const result=path.join(c.__root,'stdin.json');const source="let s='';process.stdout.write('Label: ');process.stdin.setEncoding('utf8');process.stdin.on('data',b=>s+=b);process.stdin.on('end',()=>{require('fs').writeFileSync(process.argv[1],JSON.stringify({text:s}),{flag:'wx'});console.log('EOF observed')})";
 const session=m.start({executable:process.execPath,args:['-e',source,result],cwd:c.__root,interactive:true});
 m.input(session.sessionId,'Cotonou à Québec');m.input(session.sessionId,'',{endInput:true});
 for(let i=0;i<150&&m.get(session.sessionId).status==='running';i++)await wait(10);
 const final=m.read(session.sessionId,{offset:0});assert.equal(final.status,'exited');assert.equal(final.exitCode,0);assert.equal(final.stdin.eofRequested,true);assert.equal(final.stdin.writableFinished,true);assert.deepEqual(JSON.parse(await fs.readFile(result,'utf8')),{text:'Cotonou à Québec\n'});
 assert.equal(m.input(session.sessionId,'',{endInput:true}).alreadyEnded,true);assert.throws(()=>m.input(session.sessionId,'new effect'),{code:'SESSION_INPUT_CLOSED'});
});
test('Word insertion supports an explicit source paragraph style',()=>{
 assert.equal(officeSpec.safeParse({version:1,kind:'word_patch',template:'/owned/a.docx',operations:[{action:'insert_after',part:'word/document.xml',index:0,expectedText:'Title',text:'Body',styleId:'Normal'}]}).success,true);
});
test('historical session readback with no child reports unavailable stdin and rejects new input',async t=>{
 const {m}=await owned(t);const session={sessionId:'historical-owned',interactive:true,lines:[{n:0,kind:'stdout',text:'retained output'}],baseLine:0,nextLine:1,status:'exited',exitCode:0,startedAt:new Date().toISOString(),done:Promise.resolve()};m.sessions.set(session.sessionId,session);
 const result=m.read(session.sessionId,{offset:0});assert.equal(result.stdin.available,false);assert.equal(result.stdin.eofRequested,false);assert.equal(result.stdin.writableFinished,false);assert.match(result.rendered,/retained output/);assert.throws(()=>m.input(session.sessionId,'new input'),{code:'SESSION_NOT_INTERACTIVE'});
});
test('actual XLSX structural read exposes comments, number formats, freeze panes and authored widths',native,async t=>{
 const {c,call}=await owned(t,{runtime:true}),source=path.join(c.__root,'a.xlsx');py("from openpyxl import Workbook;from openpyxl.comments import Comment;import sys;w=Workbook();s=w.active;s.title='Données';s.append(['Title','Note']);s.append([3.25,'=literal']);s['B2'].data_type='s';s['A2'].number_format='0.00';s['A2'].comment=Comment('Keep à Québec','QA');s.freeze_panes='A2';s.column_dimensions['B'].width=28;w.save(sys.argv[1])",[source]);
 const before=await fs.readFile(source),r=await call('documents.read',{path:source,sheet:'Données',range:'A1:B2',includeStructure:true});
 assert.equal(r.rows[1][0].numberFormat,'0.00');assert.deepEqual(r.rows[1][0].comment,{text:'Keep à Québec',author:'QA'});assert.equal(r.structure.freezePanes,'A2');assert.equal(r.structure.columnDimensions.find(c=>c.min===2).width,28);assert.equal(r.structureIncluded,true);assert.deepEqual(await fs.readFile(source),before);
});
test('actual PDF structural read returns inherited geometry without changing its pages',native,async t=>{
 const {c,call}=await owned(t,{runtime:true}),source=path.join(c.__root,'a.pdf');py("from pypdf import PdfWriter;import sys;w=PdfWriter();p=w.add_blank_page(width=360,height=480);p.rotate(90);p.cropbox.lower_left=(20,30);p.cropbox.upper_right=(300,440);w.write(sys.argv[1])",[source]);
 const before=await fs.readFile(source),r=await call('documents.read',{path:source,ocr:'never',includeStructure:true});assert.deepEqual(r.pages[0].geometry,{mediaBox:[0,0,360,480],cropBox:[20,30,300,440],rotation:90});assert.deepEqual(await fs.readFile(source),before);
});
test('real Word insert after a Title can be Normal while explicit inheritance preserves Title',native,async t=>{
 const {c,call,out}=await owned(t,{runtime:true}),source=path.join(c.__root,'a.docx');py("from docx import Document;import sys;d=Document();d.add_paragraph('Title',style='Title');d.add_paragraph('Keep body');d.sections[0].header.paragraphs[0].text='Keep header';d.save(sys.argv[1])",[source]);
 const before=await fs.readFile(source),op={action:'insert_after',part:'word/document.xml',index:0,expectedText:'Title',text:'New body'};
 const read=await call('documents.read',{path:source,includeStructure:true});assert.ok(read.paragraphStyles.some(s=>s.id==='Normal'));assert.equal(read.items[0].styleId,'Title');
 for(const styleId of ['Normal',undefined]){const key='word-style-'+randomUUID(),r=await call('documents.generate',{operationKey:key,outputDirectory:out,spec:{version:1,kind:'word_patch',template:source,operations:[{...op,...(styleId?{styleId}:{inheritStyle:true})}]}}),file=path.join(out,r.files.find(f=>f.name.endsWith('.docx')).name);
  const actual=JSON.parse(py("from docx import Document;import zipfile,json,sys;d=Document(sys.argv[1]);a=zipfile.ZipFile(sys.argv[2]);b=zipfile.ZipFile(sys.argv[1]);print(json.dumps({'style':d.paragraphs[1].style.style_id,'text':d.paragraphs[1].text,'preserved':all(a.read(n)==b.read(n) for n in a.namelist() if n!='word/document.xml')}))",[file,source]));
  assert.deepEqual(actual,{style:styleId??'Title',text:'New body',preserved:true});assert.equal((await call('documents.verify',{operationKey:key})).state,'published');const observed=await call('documents.read',{path:file,includeStructure:true});assert.equal(observed.items[1].styleId,styleId??'Title');
 }
 assert.deepEqual(await fs.readFile(source),before);
});
test('EOF retains authenticated session ownership and replay never submits the payload twice',async t=>{
 const token='owned-eof-'+randomUUID(),otherToken='other-eof-'+randomUUID(),c=await tempConfig({mode:'full',localMcpToken:token}),clients=new ClientRegistry(c).init();clients.enroll({clientId:'other-eof',kind:'ai',digest:tokenDigest(otherToken)});
 const r=await new AgentRuntime(c,{authenticateClient:t=>clients.authenticate(t)}).init();t.after(async()=>{await r.close();await fs.rm(c.__root,{recursive:true,force:true});});const owner=await r.connectClient(token),other=await r.connectClient(otherToken);
 const session=await owner.call('process.start',{executable:process.execPath,cwd:c.__root,interactive:true,args:['-e',"let s='';process.stdin.on('data',b=>s+=b);process.stdin.on('end',()=>console.log('RESULT:'+JSON.stringify(s)))"]});
 await assert.rejects(other.call('process.input',{sessionId:session.sessionId,text:'',endInput:true,operationId:'other-eof-attempt'}),{code:'PROCESS_OWNER_MISMATCH'});
 const args={sessionId:session.sessionId,text:'one answer',appendNewline:true,endInput:true,operationId:'owned-eof-once'};const first=await owner.call('process.input',args),again=await owner.call('process.input',args);assert.equal(first.accepted,true);assert.equal(again.idempotentReplay,true);assert.equal(again.priorResultUnavailable,true);
 for(let i=0;i<150&&r.processManager.get(session.sessionId).status==='running';i++)await wait(10);
 const final=await owner.call('process.read',{sessionId:session.sessionId,offset:0});assert.equal(final.exitCode,0);assert.ok(final.rendered.includes('RESULT:"one answer\\n"'));assert.equal(final.stdin.writableFinished,true);
 await assert.rejects(owner.call('process.input',{...args,text:'different answer'}),{code:'IDEMPOTENCY_CONFLICT'});
});
test('POSIX closed-pipe and Windows injected stream errors remain observable without crashing later operations',async t=>{
 const {c,m}=await owned(t);const s=m.start({executable:process.execPath,cwd:c.__root,interactive:true,args:['-e',"require('fs').closeSync(0);console.log('INPUT_CLOSED');setInterval(()=>{},1000)"]});
 for(let i=0;i<100&&!m.read(s.sessionId,{offset:0}).rendered.includes('INPUT_CLOSED');i++)await wait(10);
 m.input(s.sessionId,'owned text');
 // Windows' job host retains its own inherited read handle while the child
 // runs. Closing only the inner child's fd 0 therefore does not close every
 // reader. Exercise the listener boundary with an explicit injected error;
 // the separate native EOF test still requires real flush, file and exit.
 if(process.platform==='win32'){assert.equal(m.read(s.sessionId).stdin.errorCode,null);m.get(s.sessionId).child.stdin.emit('error',Object.assign(new Error('Owned injected pipe error'),{code:'EPIPE'}));}
 for(let i=0;i<100&&!m.read(s.sessionId).stdin.errorCode;i++)await wait(10);
 assert.equal(m.read(s.sessionId).stdin.errorCode,'EPIPE');assert.throws(()=>m.input(s.sessionId,'again'),{code:'SESSION_INPUT_CLOSED'});const later=await m.exec({executable:process.execPath,cwd:c.__root,args:['-e',"console.log('STILL_WORKING')"]});assert.equal(later.exitCode,0);assert.match(later.rendered,/STILL_WORKING/);
});
test('XLSX metadata remains selected-range scoped and accepts multiple ordinary window views',native,async t=>{
 const {c,call}=await owned(t,{runtime:true}),source=path.join(c.__root,'views.xlsx');py("from openpyxl import Workbook;from openpyxl.comments import Comment;from openpyxl.worksheet.views import SheetView;import sys;w=Workbook();s=w.active;s.append(['A','B']);s.append([1,2]);s['A2'].comment=Comment('Visible','QA');s['B2'].comment=Comment('UNRELATED_COMMENT','Other');s.freeze_panes='A2';s.views.sheetView.append(SheetView(workbookViewId=1));w.save(sys.argv[1])",[source]);
 const before=await fs.readFile(source),r=await call('documents.read',{path:source,range:'A2:A2',includeStructure:true});assert.equal(r.structure.views.length,2);assert.equal(r.structure.freezePanes,'A2');assert.equal(r.rows[0][0].address,'A2');assert.equal(r.rows[0][0].comment.text,'Visible');assert.ok(!JSON.stringify(r).includes('UNRELATED_COMMENT'));assert.deepEqual(await fs.readFile(source),before);
 await assert.rejects(call('documents.read',{path:source,includeStructure:'true'}),{code:'INVALID_ARGUMENT'});await assert.rejects(call('documents.read',{path:source,includeStructure:true,expectedSha256:'0'.repeat(64)}),{code:'DOCUMENT_SOURCE_CHANGED'});
 const ordinary=await call('documents.read',{path:source,range:'A2:A2'});assert.equal(ordinary.structureIncluded,false);assert.equal(ordinary.rows[0][0].numberFormat,undefined);assert.match(ordinary.structuralReadback,/includeStructure=true/);
});
test('unknown or character-only Word styles fail before publication; explicit style does not inherit anchor direct formatting',native,async t=>{
 const {c,call,out}=await owned(t,{runtime:true}),source=path.join(c.__root,'style.docx');py("from docx import Document;from docx.shared import Inches;import sys;d=Document();p=d.add_paragraph('Title',style='Title');p.paragraph_format.left_indent=Inches(1);d.save(sys.argv[1])",[source]);
 const op={action:'insert_after',part:'word/document.xml',index:0,expectedText:'Title',text:'Body'},spec={version:1,kind:'word_patch',template:source,operations:[op]},before=await fs.readdir(out);
 for(const styleId of ['MISSING_STYLE','DefaultParagraphFont'])await assert.rejects(call('documents.generate',{operationKey:'bad-style-'+randomUUID(),outputDirectory:out,spec:{...spec,operations:[{...op,styleId}]}}),{code:'WORD_PATCH_STYLE_UNKNOWN'});
 await assert.rejects(call('documents.generate',{operationKey:'ambiguous-style-'+randomUUID(),outputDirectory:out,spec:{...spec,operations:[{...op,styleId:'Normal',inheritStyle:true}]}}),{code:'WORD_PATCH_STYLE_AMBIGUOUS'});
 assert.deepEqual(await fs.readdir(out),before);
 const r=await call('documents.generate',{operationKey:'normal-style-'+randomUUID(),outputDirectory:out,spec:{...spec,operations:[{...op,styleId:'Normal'}]}}),file=path.join(out,r.files.find(f=>f.name.endsWith('.docx')).name);
 const actual=JSON.parse(py("from docx import Document;import sys,json;d=Document(sys.argv[1]);print(json.dumps({'anchorIndent':d.paragraphs[0].paragraph_format.left_indent.inches,'bodyIndent':d.paragraphs[1].paragraph_format.left_indent,'style':d.paragraphs[1].style.style_id}))",[file]));assert.deepEqual(actual,{anchorIndent:1,bodyIndent:null,style:'Normal'});
 const jobs=await fs.readdir(path.join(c.stateDir,'documents')),validCommands=[];
 for(const job of jobs){const p=path.join(c.stateDir,'documents',job,'command.json');const v=JSON.parse(await fs.readFile(p,'utf8'));if(v.spec.operations[0].styleId==='Normal'&&!v.spec.operations[0].inheritStyle)validCommands.push(p);}
 assert.equal(validCommands.length,1,'Select the unique valid published control, never a rejected Normal+inheritStyle job');const command=validCommands[0];
 const target=path.join(c.__root,'mutated');await fs.mkdir(target);
 const result=JSON.parse(py("import sys,json,pathlib,zipfile;from lxml import etree as E;sys.path.insert(0,sys.argv[1]);import flexible_edits as f;c=json.loads(pathlib.Path(sys.argv[2]).read_bytes());z=zipfile.ZipFile(sys.argv[3]);tree=E.fromstring(z.read('word/document.xml'));p=tree.find('w:body',f.NS)[1];p.find('w:pPr/w:pStyle',f.NS).set('{'+f.W+'}val','Title');f.X.write_parts(z,pathlib.Path(sys.argv[4])/'report.docx',{'word/document.xml':E.tostring(tree)});\ntry:\n f.validate(c,pathlib.Path(sys.argv[4]));r={'rejected':False}\nexcept Exception as e:r={'rejected':True,'code':str(e)}\nprint(json.dumps(r))",[fileURLToPath(new URL('../src/documents/codecs',import.meta.url)),command,file,target]));assert.deepEqual(result,{rejected:true,code:'WORD_PATCH_PRESERVATION'});
});
test('Word observation reports an unresolved declared style separately from its default rendering style',native,async t=>{
 const {c,call}=await owned(t,{runtime:true}),source=path.join(c.__root,'unresolved.docx');py("from docx import Document;from docx.oxml import OxmlElement;from docx.oxml.ns import qn;import sys;d=Document();p=d.add_paragraph('Body');s=OxmlElement('w:pStyle');s.set(qn('w:val'),'NonexistentSourceStyle');p._p.get_or_add_pPr().append(s);d.save(sys.argv[1])",[source]);
 const r=await call('documents.read',{path:source,includeStructure:true});assert.equal(r.items[0].styleId,'NonexistentSourceStyle');assert.equal(r.items[0].styleDefinitionFound,false);assert.equal(r.items[0].effectiveStyleId,'Normal');
});
test('Word style pagination is explicit and absent source style parts are never manufactured as available styles',native,async t=>{
 const {c,call}=await owned(t,{runtime:true}),source=path.join(c.__root,'styles.docx'),missing=path.join(c.__root,'no-style-part.docx');py("from docx import Document;import sys;d=Document();d.add_paragraph('Body');d.save(sys.argv[1])",[source]);
 const a=await call('documents.read',{path:source,includeStructure:true,length:1});assert.equal(a.paragraphStyles.length,1);assert.equal(a.paragraphStylesTruncated,true);assert.equal(a.paragraphStylesNextOffset,1);
 const b=await call('documents.read',{path:source,includeStructure:true,length:1,styleOffset:a.paragraphStylesNextOffset,expectedSha256:a.sourceSha256});assert.equal(b.paragraphStyles.length,1);assert.notEqual(a.paragraphStyles[0].id,b.paragraphStyles[0].id);
 py("import zipfile,sys;from lxml import etree as E;z=zipfile.ZipFile(sys.argv[1]);\nwith zipfile.ZipFile(sys.argv[2],'w') as out:\n for info in z.infolist():\n  if info.filename=='word/styles.xml':continue\n  raw=z.read(info.filename)\n  if info.filename=='word/_rels/document.xml.rels':\n   tree=E.fromstring(raw)\n   for rel in list(tree):\n    if rel.get('Type','').endswith('/styles'):tree.remove(rel)\n   raw=E.tostring(tree)\n  if info.filename=='[Content_Types].xml':\n   tree=E.fromstring(raw)\n   for part in list(tree):\n    if part.get('PartName')=='/word/styles.xml':tree.remove(part)\n   raw=E.tostring(tree)\n  out.writestr(info,raw)",[source,missing]);const before=await fs.readFile(missing),r=await call('documents.read',{path:missing,includeStructure:true});assert.deepEqual(r.paragraphStyles,[]);assert.equal(r.items[0].styleId,null);assert.equal(r.items[0].styleDefinitionFound,false);assert.deepEqual(await fs.readFile(missing),before);
});
test('default Word insertion follows a declared next paragraph style instead of repeating a title',native,async t=>{
 const {c,call,out}=await owned(t,{runtime:true}),source=path.join(c.__root,'next-style.docx');py("from docx import Document;import sys;d=Document();d.add_paragraph('Title',style='Title');d.styles['Title'].next_paragraph_style=d.styles['Normal'];d.save(sys.argv[1])",[source]);
 const r=await call('documents.generate',{operationKey:'default-next-'+randomUUID(),outputDirectory:out,spec:{version:1,kind:'word_patch',template:source,operations:[{action:'insert_after',part:'word/document.xml',index:0,expectedText:'Title',text:'Ordinary body'}]}}),file=path.join(out,r.files.find(f=>f.name.endsWith('.docx')).name);
 assert.equal(py("from docx import Document;import sys;print(Document(sys.argv[1]).paragraphs[1].style.style_id)",[file]).trim(),'Normal');
});
test('actual Mac terminal alias closes the same shell pipe and verifies a natural exit',{skip:process.platform!=='darwin'},async t=>{
 const {c,m}=await owned(t),tools=createTerminalTools(c,m),s=await tools.start({cwd:c.__root},{env:{ZDOTDIR:c.__root}});
 await tools.input({sessionId:s.sessionId,text:"printf 'EOF_READY\\n'; cat; printf 'EOF_DRAINED\\n'; exit 0"});
 for(let i=0;i<150&&!m.read(s.sessionId,{offset:0}).rendered.includes('EOF_READY');i++)await wait(10);
 await tools.input({sessionId:s.sessionId,text:'Owned line'});await tools.input({sessionId:s.sessionId,text:'',endInput:true});
 for(let i=0;i<150&&m.get(s.sessionId).status==='running';i++)await wait(10);const final=await tools.read({sessionId:s.sessionId,offset:0});assert.equal(final.exitCode,0);assert.match(final.rendered,/Owned line/);assert.match(final.rendered,/EOF_DRAINED/);assert.equal(final.stdin.writableFinished,true);
});
test('PDF geometry is selected-page scoped and resolves actual inherited page-tree attributes',native,async t=>{
 const {c,call}=await owned(t,{runtime:true}),source=path.join(c.__root,'inherited.pdf');py("from pypdf import PdfWriter;from pypdf.generic import NameObject,NumberObject,RectangleObject;import sys;w=PdfWriter();w.add_blank_page(width=360,height=480);w.add_blank_page(width=360,height=480);parent=w._pages.get_object();parent[NameObject('/Rotate')]=NumberObject(180);parent[NameObject('/CropBox')]=RectangleObject([20,30,300,440]);w.write(sys.argv[1])",[source]);
 const before=await fs.readFile(source),r=await call('documents.read',{path:source,ocr:'never',offset:1,length:1,includeStructure:true});assert.equal(r.pages.length,1);assert.equal(r.pages[0].index,1);assert.deepEqual(r.pages[0].geometry,{mediaBox:[0,0,360,480],cropBox:[20,30,300,440],rotation:180});assert.deepEqual(await fs.readFile(source),before);
});
