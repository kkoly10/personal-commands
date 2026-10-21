import test from 'node:test';
import assert from 'node:assert/strict';
import {isShippingSource} from '../src/installation/shipping-source.mjs';
test('release copying excludes generated Python bytecode on both path styles',()=>{
 for(const p of ['src/docs/__pycache__','src/docs/__pycache__/codec.cpython-313.pyc','src\\docs\\__pycache__\\codec.pyc','src/docs/codec.pyc','src/docs/codec.pyo'])assert.equal(isShippingSource(p),false,p);
 for(const p of ['src/docs/codec.py','src/docs/render.mjs','src/installation/shipping-source.mjs','node_modules/pkg/index.mjs','src/docs/pycache_note.txt'])assert.equal(isShippingSource(p),true,p);
});
