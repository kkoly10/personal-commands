import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeBrowserHostContext,browserPanelGeometry} from '../browser-ui/state.mjs';
test('partial host updates retain untouched edges and replace fixed/flexible sizing per axis',()=>{
 let context=mergeBrowserHostContext({displayMode:'fullscreen',safeAreaInsets:{top:59,bottom:112,left:0,right:0},containerDimensions:{maxHeight:600,width:393}},{safeAreaInsets:{bottom:90},containerDimensions:{height:852}});
 assert.deepEqual(context.safeAreaInsets,{top:59,bottom:90,left:0,right:0});assert.deepEqual(context.containerDimensions,{height:852,width:393});assert.equal(context.displayMode,'fullscreen');
 context=mergeBrowserHostContext(context,{containerDimensions:{maxHeight:480,maxWidth:900}});assert.deepEqual(context.containerDimensions,{maxHeight:480,maxWidth:900});
});
test('a display-mode transition cannot retain an obsolete inline height or safe area',()=>{
 const inline={displayMode:'inline',containerDimensions:{height:300},safeAreaInsets:{top:0,right:0,bottom:0,left:0}};
 const full=mergeBrowserHostContext(inline,{displayMode:'fullscreen'});
 const geometry=browserPanelGeometry(full,{width:393,height:852,embedded:true,expanded:true});assert.equal(geometry.height,852);assert.equal(geometry.bottom,128);
 const exact=mergeBrowserHostContext(inline,{displayMode:'fullscreen',containerDimensions:{height:800},safeAreaInsets:{top:59,right:0,bottom:112,left:0}});assert.equal(exact.containerDimensions.height,800);assert.equal(exact.safeAreaInsets.bottom,112);
});
test('fullscreen prefers supplied safe edges, including explicit zero, rather than adding two sets of padding',()=>{
 const geometry=browserPanelGeometry({platform:'mobile',safeAreaInsets:{top:59,right:0,bottom:112,left:0},containerDimensions:{height:852}},{width:393,height:852,embedded:true,expanded:true});
 assert.deepEqual(geometry,{height:852,top:59,right:0,bottom:112,left:0});
 assert.equal(browserPanelGeometry({safeAreaInsets:{bottom:0}},{width:393,height:852,embedded:true,expanded:true}).bottom,0);
});
test('missing host insets have a conservative fullscreen fallback, never an inline or standalone composer gap',()=>{
 assert.deepEqual(browserPanelGeometry({},{width:393,height:852,embedded:true,expanded:true}),{height:852,top:64,right:0,bottom:128,left:0});
 const landscape=browserPanelGeometry({platform:'mobile'},{width:852,height:393,embedded:true,expanded:true});assert(landscape.top>=59);assert(landscape.bottom>=112);
 assert.equal(browserPanelGeometry({},{width:1200,height:800,embedded:true,expanded:true}).bottom,84);
 for(const input of [{embedded:true,expanded:false},{embedded:false,expanded:true}])assert.equal(browserPanelGeometry({},{width:393,height:852,...input}).bottom,0);
});
test('embedded layout uses host/iframe dimensions rather than a misleading iframe visual viewport',()=>{
 const context={containerDimensions:{height:480}};
 assert.equal(browserPanelGeometry(context,{height:852,embedded:true,visualHeight:300}).height,480);
 assert.equal(browserPanelGeometry(context,{height:852,embedded:false,visualHeight:300}).height,300);
 assert.equal(browserPanelGeometry({containerDimensions:{height:1400}},{height:852,embedded:true}).height,852);
});
test('malformed host sizing and safe edges cannot generate negative or nonfinite CSS dimensions',()=>{
 const geometry=browserPanelGeometry({containerDimensions:{height:NaN,maxHeight:-2},safeAreaInsets:{top:Infinity,right:-20,bottom:'400',left:999999}},{width:393,height:852,embedded:true,expanded:true});
 assert.deepEqual(geometry,{height:852,top:64,right:0,bottom:128,left:0});
});
