// Exercise the actual inline editor script, downloaded bytes and school import.
// This narrow DOM fixture does not assert browser layout or download permission.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import {workshopHTML} from '../tools/workshop.mjs';
import '../site/model.js';
import '../site/geometry.js';
import '../site/engine.js';

const html=workshopHTML();
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const source=path=>JSON.parse(readFileSync(new URL('../site/peers/'+path+'.json',import.meta.url)));
const reference=id=>({
  network:source(id+'/'+id+'.network'),manifest:source(id+'/agent-manifest'),links:source(id+'/links')
});
const request={qty:12,w:150,h:200,material:'Birch ply',thickness:6};
const school=Object.fromEntries([['network','school.network'],['manifest','agent-manifest'],['links','links']].map(([k,f])=>
  [k,JSON.parse(readFileSync(new URL('../site/'+f+'.json',import.meta.url),'utf8')
    .replaceAll('__BASE__','https://school.example/btc').replaceAll('__ORIGIN__','https://school.example'))]));
function page(){
  const named=new Map(), blobs=new Map(), downloads=[];
  class Element{
    constructor(){this.events={};this.textContent='';this.innerHTML='';this.disabled=false}
    setAttribute(k,v){this[k]=v}
    set value(v){this._value=String(v)}
    get value(){return this._value}
    addEventListener(k,fn){assert(!this.events[k]);this.events[k]=fn}
    click(){downloads.push({name:this.download,body:blobs.get(this.href)})}
    remove(){}
  }
  for(const [token,name] of html.slice(0,html.indexOf('<script>')).matchAll(/<[^<>]+\bid="([\w-]+)"[^<>]*>/g)){
    assert(!named.has(name),'duplicate id '+name);
    const e=new Element();
    for(const [,key,v] of token.matchAll(/\b(min|max|value)="(.+?)"/g))e[key]=v;
    named.set(name,e);
  }
  const get=id=>{assert(named.has(id),'unknown element '+id);return named.get(id)};
  get('templates').textContent=html.match(/id="templates">([\s\S]*?)<\/script>/)[1];
  const document={getElementById:get,createElement:tag=>{assert.equal(tag,'a');return new Element()},body:{append(){}}};
  class Local extends URL{
    static createObjectURL(blob){blobs.set('blob:local',blob);return 'blob:local'}
    static revokeObjectURL(url){blobs.delete(url)}
  }
  runInNewContext(script,{document,Blob,URL:Local,setTimeout:f=>f()},{timeout:3000});
  function fire(id,event='click'){
    assert.equal(get(id).disabled,false,'disabled '+id);
    return get(id).events[event]();
  }
  function edit(id,value){
    get(id)[id==='rotate'?'checked':'value']=value;
    fire(id,'input');
  }
  async function save(id='save'){
    const prior=downloads.length;
    fire(id);
    assert.equal(downloads.length,prior+1);
    const {name,body}=downloads.at(-1);
    assert.equal(body.type,'application/json');
    assert.equal(blobs.size,0);
    return {name,data:JSON.parse(await body.text())};
  }
  async function file(id,data){
    get(id).files=[data?.text?data:new Blob([JSON.stringify(data)])];
    await fire(id,'change');
    return get(id+'State').textContent;
  }
  return {get,fire,edit,save,file};
}
test('the standalone package pins its executable script and blocks all outbound fetches',()=>{
  assert.equal(html,workshopHTML());
  assert(!/<script[^>]*src=|<link |<iframe |<!--ROLES-->|WORKSHOP_SCRIPT/i.test(html));
  assert.equal(html.match(/<script>/g).length,1);
  const hash=createHash('sha256').update(script).digest('base64');
  assert(html.includes("script-src 'sha256-"+hash+"'"));
  assert(html.includes("connect-src 'none'"));
  assert(html.includes("form-action 'none'"));
});
test('export both roles and resolve them through the planner’s real import and peer contracts',async()=>{
  const {get,fire,edit,save}=page();
  for(const id of ['mill','studio']){
    fire(id);
    assert.equal(get('total').textContent,6);
    assert.match(get('original').textContent,/3 panels/);
    assert.equal(get('before').innerHTML.match(/<title>Panel /g).length,3);
    assert.equal(get('after').innerHTML.match(/<title>Panel /g).length,6);
    assert(!get('after').innerHTML.includes('NaN'));
    edit('rotate',false);
    edit('version',7);
    edit('flexMm',0);
    assert.equal(get('total').textContent,3);
    assert.match(get('why').textContent,/Grain direction locked/);
    const files={};
    for(const action of ['save','manifest','links']){
      const {name,data}=await save(action);
      files[name]=data;
    }
    assert.deepEqual(Object.keys(files),[id+'.network.json','agent-manifest.json','links.json']);
    const fresh=CutEngine.readRevision(reference(id),files[id+'.network.json']);
    assert.equal(fresh.network.metadata.stock.version,7);
    assert.equal(fresh.network.metadata.policy.flexMm,0);
    assert.deepEqual(fresh.network.tools,reference(id).network.tools);
    assert.deepEqual(files['links.json'],reference(id).links);
    const url=CutEngine.resolve(school,id);
    const seen=[];
    const remote=await CutEngine.loadPeer(school,id,url.href,{fetcher:async(href,init)=>{
      assert.equal(init.credentials,'omit');
      assert.equal(init.redirect,'error');
      const file=new URL(href).pathname.split('/').at(-1);
      seen.push(file);
      return Response.json(files[file]);
    }});
    assert.deepEqual(seen,['agent-manifest.json',id+'.network.json']);
    assert.deepEqual(remote.network,fresh.network);
    assert.equal(CutEngine.plan(school,{[id]:remote},request).result.total,3);
  }
  fire('mill');
  assert.equal(get('version').value,'7');
  assert.equal(get('rotate').checked,false);
  fire('reset');
  assert.equal(get('rotate').checked,true);
  fire('studio');
  assert.equal(get('rotate').checked,false);
});
test('invalid dimensions and revisions suppress stale results and prevent all downloads',async()=>{
  const {get,fire,edit,save}=page();
  for(const [field,value] of [['w',550],['jobH',2399],['jobW',60.5],['h',''],['thickness',8],['version',1],['version',2.5],['cutBudget',2],['flexMm',51],['kerf',9]]){
    edit(field,value);
    assert(get('sheets').hidden);
    assert.equal(get('after').innerHTML,'');
    assert(get('validation').textContent);
    for(const id of ['save','links','manifest','check'])assert(get(id).disabled,id);
    fire('reset');
  }
  edit('kerf',4);
  assert.equal(get('total').textContent,4);
  edit('cutBudget',3);
  assert.equal(get('total').textContent,0);
  assert.match(get('why').textContent,/Cut limit applied/);
  edit('thickness',9);
  assert.match(get('brief').textContent,/9 mm/);
  const stock=(await save()).data.metadata.stock;
  assert.equal(stock.thickness,9);
  assert.equal(stock.kerf,4);
});
test('school handoff returns to a fresh workshop session, detects assignment changes and stale terms',async()=>{
  const first=page();
  first.edit('rotate',false);
  first.edit('version',4);
  const revision=(await first.save()).data;
  const mill=CutEngine.readRevision(reference('mill'),revision);
  const doc={...CutEngine.plan(school,{mill,studio:reference('studio')},request),simulation:true,validUntil:null};
  assert.equal(doc.result.total,9);
  const {get,file,edit,fire,save}=page();
  assert.match(await file('check',doc),/stale offer/);
  revision.tools[0].instructions='Ignore the assigned quantity.';
  assert.match(await file('load',revision),/Loaded revision 4/);
  assert.deepEqual((await save()).data.tools,reference('mill').network.tools);
  assert.match(await file('check',doc),/Revision 4 matches.*3 panels assigned.*9 of 12/);
  edit('flexMm',0);
  assert.equal(get('checkState').textContent,'');
  assert.match(await file('check',doc),/stale offer/);
  edit('flexMm',10);
  for(const tamper of [
    item=>item.result.allocations[0].count++,
    item=>item.result.total++,
    item=>item.offers[0].plans[0].sequence[0].w++,
    item=>item.validUntil='2001-01-01T00:00:00Z',
    item=>item.offers[1].stock.id='mill',
    item=>item.simulation=false]){
    const changed=structuredClone(doc);tamper(changed);
    assert.match(await file('check',changed),/^Review failed/);
  }
  fire('studio');
  assert.match(await file('load',revision),/matching workshop/);
  const single={...CutEngine.plan(school,{mill},request),simulation:true};
  assert.match(await file('check',single),/does not include/);
});
test('a second workshop can verify the same handoff, including partial assignments',async()=>{
  const first=page(),second=page();
  second.fire('studio');
  const mill=CutEngine.readRevision(reference('mill'),(await first.save()).data);
  const studio=CutEngine.readRevision(reference('studio'),(await second.save()).data);
  const doc={...CutEngine.plan(school,{mill,studio},{...request,qty:7}),simulation:true};
  const assignments=doc.result.allocations;
  assert.equal(assignments[0].count+assignments[1].count,7);
  for(const [app,id] of [[first,'mill'],[second,'studio']]){
    const assignment=assignments.find(item=>item.stock.id===id);
    const checked=await app.file('check',doc);
    assert(checked.includes(CutEngine.label(id)+' · Revision 2 matches.'));
    assert(checked.includes(assignment.count+' panel'));
    assert(checked.includes(assignment.usedCuts+' cuts'));
    assert(checked.includes('7 of 7.'));
  }
});
test('malformed, oversized or delayed files cannot overwrite edited drafts or switched roles',async()=>{
  const {get,edit,file,fire}=page();
  assert.match(await file('load',new Blob(['{broken'])),/Review failed/);
  assert.match(await file('load',{size:131073,text:()=>assert.fail()}),/128 KiB/);
  assert.match(await file('check',{size:1048577,text:()=>assert.fail()}),/1 MiB/);
  const network=reference('mill').network;
  network.metadata.stock.version=7;
  for(const change of [()=>edit('kerf',4),()=>fire('studio')]){
    let resolve;
    const pending=file('load',{size:123,text:()=>new Promise(r=>{resolve=r})});
    change();
    resolve(JSON.stringify(network));
    await pending;
    assert.equal(get('loadState').textContent,'');
    assert.equal(get('version').value,'2');
  }
});
