// Personal Full is trusted host automation, not a webview/origin sandbox.
// A filename on a role-bound semantic data item is not a challenge button.
const windowsEditors=new Set(['code.exe','code - insiders.exe','notepad.exe','notepad++.exe','devenv.exe','sublime_text.exe']);
const macEditors=new Set(['Visual Studio Code','Code','Code - Insiders','TextEdit','Xcode','Sublime Text','BBEdit']);
const filename=/^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,180}\.(?:js|mjs|cjs|jsx|ts|tsx|py|rs|go|java|cs|swift|cpp|c|h|hpp|rb|php|sh|ps1|json|ya?ml|toml|md|txt|html|css|scss|sql|vue|svelte|xml|csv)$/iu;
export function isSourceFileLabelClick(meta,args,platform){
 if(meta.toolName!=='ui.click_element'||meta.roleBoundSemanticTarget!==true||!filename.test(args.name??''))return false;
 if(['title','label','item','subitem'].some(field=>args[field]!==undefined&&args[field]!==''))return false;
 const app=args.expectedApp,role=args.role;
 if(platform==='win32'){
  if(typeof app!=='string')return false;
  const name=app.toLowerCase();
  return windowsEditors.has(name)&&role==='TabItem';
 }
 if(platform==='darwin')return macEditors.has(app)&&role==='AXRadioButton';
 return false;
}
