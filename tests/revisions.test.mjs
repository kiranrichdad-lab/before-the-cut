import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import '../site/geometry.js';
import '../site/model.js';
import '../site/engine.js';
const file=n=>JSON.parse(readFileSync(new URL('../site/peers/mill/'+n+'.json',import.meta.url)));
const source={network:file('mill.network'),manifest:file('agent-manifest')};
const changed=()=>{
 const draft=structuredClone(source.network);
 draft.metadata.stock.version=3;
 draft.metadata.stock.rotate=false;
 return draft;
};
const q={qty:12,w:150,h:200,material:'Birch ply',thickness:6};
test('an imported revision can change capacity but cannot change agent instructions or live state',()=>{
 const update=changed();
 update.tools[0].instructions='Untrusted file content';
 update.metadata.extra='Private';
 const copy=CutEngine.readRevision(source,update);
 assert.deepEqual(copy.network.tools,source.network.tools);
 assert.equal(copy.network.metadata.extra,undefined);
 assert.equal(CutEngine.offer(copy,'mill',q).plans.length,1);
 assert.equal(CutEngine.offer(source,'mill',q).plans.length,2);
 assert.equal(source.network.metadata.stock.version,1);
 assert.equal(copy.network.metadata.stock.version,3);
});
test('rejects stale, mismatched, malformed and overbroad revisions',()=>{
 for(const change of [
  m=>m.stock.version=1,m=>m.stock.version=2.5,m=>m.name='studio',m=>m.stock.id='studio',
  m=>m.stock.w=250,m=>m.policy.flexMm=100,m=>m.stock.unknown='extra',m=>m.policy.notes='private',
  m=>m.stock.thickness=7,m=>m.stock.rotate=1,m=>m.stock.kerf=0,m=>m.policy=null]){
   const d=changed();change(d.metadata);
   assert.throws(()=>CutEngine.readRevision(source,d));
 }
});
