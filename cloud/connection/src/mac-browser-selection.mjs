// The native Mac adapter historically defaults an omitted browser to Safari.
// A remote chat can mistake an empty Safari list for an empty Chrome list.
// Require an explicit selection at cloud entry points, before device dispatch.
export const MAC_BROWSER_NAMES=Object.freeze(['Safari','Google Chrome','Chromium','Brave Browser','Microsoft Edge']);
export function requireMacBrowserSelection(platform,tool,args){
 if(platform==='darwin'&&tool==='browser.list_tabs'&&args?.browser===undefined){
  throw Object.assign(Error('Select the Mac browser explicitly.'),{code:'BROWSER_SELECTION_REQUIRED'});
 }
}
