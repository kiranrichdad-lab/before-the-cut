// Execute the packaged scripts against a narrow element/event fixture.
// This tests application wiring and generated markup. It does not implement
// layout, navigation, native form validation, focus behavior or a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext, runInContext} from 'node:vm';

const dist=file=>readFileSync(new URL('../dist/'+file,import.meta.url),'utf8');
const portable=readFileSync(new URL('../preview/Before-the-Cut.html',import.meta.url),'utf8');

function boot(t,host) {
  const html=host?dist('index.html'):portable;
  const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const markup=html.slice(html.indexOf('<body'),html.indexOf('<script')).replace(/<svg\b[\s\S]*?<\/svg>/gi,'');
  const named=new Map(), nodes=[], requests=[], objects=new Map(), downloads=[];
  class LocalURL extends URL {
    static createObjectURL(blob){const key='blob:local/preview';objects.set(key,blob);return key}
    static revokeObjectURL(key){objects.delete(key)}
  }
  class Element {
    constructor(tag) {
      this.tag=tag;
      this.attrs={};
      this.children=[];
      this.listeners={};
      this.value='';
      this.innerHTML='';
      this.classList={toggle:(name,value)=>this[name]=value};
      nodes.push(this);
    }
    set id(v){this.attrs.id=v;named.set(v,this)}
    get id(){return this.attrs.id}
    set value(v){this._value=String(v)}
    get value(){return this._value}
    get valueAsNumber(){return this.value==='' ? NaN : Number(this.value)}
    set textContent(v){this.children=[String(v)]}
    get textContent(){return this.children.map(x=>typeof x==='string'?x:x.textContent).join('')}
    setAttribute(k,v){this.attrs[k]=String(v)}
    append(...items){
      for(const item of items)if(item instanceof Element)item.parent=this;
      this.children.push(...items);
    }
    replaceChildren(...items){this.children=[];this.append(...items)}
    closest(selector){
      for(let e=this;e;e=e.parent)
        if(e.tag===selector||('.'+e.attrs.class)===selector)return e;
      return null;
    }
    addEventListener(type,fn){(this.listeners[type]??=[]).push(fn)}
    showModal(){this.open=true}
    close(){this.open=false}
    click(){
      assert.equal(this.tag,'a');
      downloads.push({name:this.download,body:objects.get(this.href)});
    }
    remove(){this.parent.children=this.parent.children.filter(c=>c!==this)}
    focus(){}
  }
  // Only parse the static shell used by this project. Dynamic controls are
  // created by its own scripts. Do not manufacture missing element IDs.
  const stack=[];
  for(const [token,tag,attrs] of markup.matchAll(/<\/?([\w-]+)([^>]*)>|[^<]+/g)){
    if(!tag){if(token.trim())stack.at(-1)?.append(token.trim());continue}
    if(token.startsWith('</')){stack.pop();continue}
    const el=new Element(tag);
    for(const [,name,v] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g))el.attrs[name]=v??'';
    if(el.attrs.id){assert(!named.has(el.attrs.id),'duplicate id '+el.attrs.id);el.id=el.attrs.id}
    for(const property of ['hidden','checked','disabled'])el[property]=property in el.attrs;
    el.value=el.attrs.value??'';
    stack.at(-1)?.append(el);
    if(tag==='option'&&!el.parent.value)el.parent.value=el.value;
    if(!['input','br','hr','img'].includes(tag))stack.push(el);
  }
  const get=id=>{assert(named.has(id),'missing #'+id);return named.get(id)};
  const sample=new Element('script');
  sample.id='sample';
  sample.textContent=scripts.find(([_,attrs])=>attrs.includes('id="sample"'))[2];
  assert.equal(JSON.parse(sample.textContent).portable,!host);
  const document={
    getElementById:id=>named.get(id)??null,
    createElement:tag=>new Element(tag),
    body:nodes.find(e=>e.tag==='body'),
    querySelectorAll(selector){
      if(selector==='dialog .close')return nodes.filter(n=>n.attrs.class==='close'&&n.closest('dialog'));
      if(selector==='.prompts button')return nodes.filter(n=>n.tag==='button'&&n.closest('.prompts'));
      throw Error('Unhandled selector '+selector);
    }
  };
  const events=new Element('window');
  const sandbox={document,URL:LocalURL,AbortController,TextDecoder,TextEncoder,Blob,
    addEventListener:events.addEventListener.bind(events),clearInterval,clearTimeout,
    setTimeout:(fn,ms)=>setTimeout(fn,ms).unref(),
    location:new URL(host?.location??'file:///preview/Before-the-Cut.html'),
    fetch:host?.fetch??(async url=>{requests.push(url);throw Error('Network disabled')})};
  sandbox.window=sandbox;
  const context=createContext(sandbox);
  if(!host)t.after(()=>assert.deepEqual(requests,[],'The portable demo tried to fetch data'));
  for(const [_,attrs,body] of scripts){
    if(attrs.includes('application/json'))continue;
    const src=attrs.match(/\bsrc="([^"]+)"/)?.[1];
    if(host)assert.match(src,/^[\w.-]+\.js$/,'Only local scripts in dist are accepted');
    else assert(!src,'Portable demo needs an external script');
    runInContext(src?dist(src):body,context,{filename:src??'Before-the-Cut.html',timeout:2000});
  }
  const act=async (id,type='click')=>{
    const el=get(id), handlers=el.listeners[type];
    assert(!el.disabled,'disabled #'+id);
    assert(handlers?.length,'no '+type+' handler for #'+id);
    for(const handler of handlers)await handler.call(el,{target:el,preventDefault(){}});
  };
  const toggle=async (id,checked)=>{get(id).checked=checked;await act(id,'change')};
  const tally=n=>{
    assert.equal(get('total').textContent,String(n),get('status').textContent);
    const svg=get('boards').children.map(fig=>fig.children.map(child=>child.innerHTML).join('')).join('');
    assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
    const labels=[...svg.matchAll(/<title>Panel (\d+) ·/g)].map(m=>+m[1]);
    assert.deepEqual(labels,Array.from({length:n},(_,i)=>i+1));
  };
  return {get,act,toggle,tally,downloads};
}

test('portable boot, original versus proposed, grain lock and reset use actual SVG output',async t=>{
  const {get,act,toggle,tally}=boot(t);
  tally(12);
  assert.match(get('protected').textContent,/4 existing pieces/);
  assert(!get('download').disabled);
  await act('before');
  tally(6);
  assert.equal(get('before').attrs['aria-pressed'],'true');
  await act('flat');
  assert.equal(get('flat').attrs['aria-pressed'],'true');
  await act('after');
  tally(12);
  await toggle('millLock',true);
  tally(9);
  await act('reset');
  tally(12);
  assert(!get('millLock').checked);
  assert.equal(get('flat').attrs['aria-pressed'],'false');
});

test('the four-millimetre blade requires explicit approval before panel dimensions change',async t=>{
  const {get,act,toggle,tally}=boot(t);
  await toggle('wideCut',true);
  tally(8);
  assert.equal(get('height').value,'200');
  assert(!get('counter').hidden);
  assert.match(get('applyAlt').textContent,/150 × 199/);
  await act('applyAlt');
  tally(12);
  assert.equal(get('height').value,'199');
  assert(get('wideCut').checked);
  assert(get('counter').hidden);
  await act('activity');
  assert(get('audit').open);
  assert.match(get('events').textContent,/Accepted new dimensions/);
  assert.match(get('events').textContent,/Replay cuts/);
});

test('editing the brief blocks stale actions until recalculation and incompatible material gives zero',async t=>{
  const {get,act,tally}=boot(t);
  await act('more');
  assert.equal(get('quantity').value,'13');
  assert(!get('dirty').hidden);
  for(const id of ['download','ask','send','connect','wideCut'])assert(get(id).disabled,id);
  await act('brief','submit');
  tally(12);
  assert.match(get('resultLabel').textContent,/1 panel short/);
  get('quantity').value=7;
  get('width').value=140;
  get('height').value=180;
  await act('brief','input');
  await act('brief','submit');
  tally(7);
  assert(get('dirty').hidden);
  assert(!get('download').disabled);
  get('thickness').value=9;
  await act('brief','input');
  await act('brief','submit');
  tally(0);
  assert(get('download').disabled);
  assert(get('replay').disabled);
  assert.match(get('boards').textContent,/Material mismatch/);
});

test('offline workshop selection respects decline, selective approval and sample reset',async t=>{
  const {get,act,tally}=boot(t);
  await act('connect');
  assert(get('consent').open);
  await act('deny');
  tally(0);
  assert(get('download').disabled);
  assert.match(get('status').textContent,/Permission declined/);
  await act('connect');
  get('permitmill').checked=false;
  await act('allow');
  tally(6);
  assert.match(get('status').textContent,/North Mill excluded/);
  assert.match(get('networkNote').textContent,/1 of 2/);
  await act('connect');
  await act('allow');
  tally(12);
  assert(get('status').hidden);
  await act('reset');
  assert.match(get('source').textContent,/Sample workshops/);
});

test('a local revision rejects impossible jobs and invalidates previously accepted stock',async t=>{
  const {get,act,tally}=boot(t);
  await act('workshops');
  assert.equal(get('shop').value,'mill');
  get('editw').value=500;
  await act('editForm','submit');
  assert.match(get('editError').textContent,/fit side by side/);
  assert(get('editor').open);
  tally(12);
  get('editw').value=1000;
  get('editcutBudget').value=3;
  await act('editForm','submit');
  assert(!get('editor').open);
  tally(6);
  assert.match(get('status').textContent,/Old plan rejected/);
  await act('trace');
  assert.match(get('events').textContent,/revision 2/);
});

test('cut replay steps through a real sequence with correctly numbered panels per workshop',async t=>{
  const {get,act}=boot(t);
  await act('replay');
  assert(get('player').open);
  assert.match(get('cutText').textContent,/Uncut sheet/);
  assert.doesNotMatch(get('frame').innerHTML,/<title>Panel/);
  await act('next');
  assert.match(get('cutText').textContent,/Cut 1 of 9/);
  await act('previous');
  assert(get('previous').disabled);
  for(const [id,first] of [['stepMill',1],['stepStudio',7]]){
    await act(id);
    get('scrub').value=get('scrub').max;
    await act('scrub','input');
    assert(get('next').disabled);
    const labels=[...get('frame').innerHTML.matchAll(/<title>Panel (\d+) ·/g)].map(m=>+m[1]);
    assert.deepEqual(labels,Array.from({length:6},(_,i)=>first+i));
  }
});

test('local questions leave the plan unchanged and the JSON handoff omits chat and credentials',async t=>{
  const {get,act,tally,downloads}=boot(t);
  get('ask').value='What if we need 18 panels?';
  await act('question','submit');
  assert.match(get('conversation').textContent,/12 of 18/);
  tally(12);
  const marker='sk-demo-placeholder-only';
  get('ask').value=marker;
  await act('question','submit');
  assert.match(get('conversation').textContent,/Keep credentials out/);
  assert(!get('conversation').textContent.includes(marker));
  await act('settings');
  get('key').value=marker;
  await act('setProvider','submit');
  assert.equal(get('key').value,'');
  assert.equal(get('configError').textContent,'');
  await act('download');
  assert(get('handoff').open);
  assert.match(get('saveDetails').textContent,/12 of 12/);
  assert.match(get('localCheck').textContent,/4 layouts passed local MCP replay/);
  await act('json');
  assert.equal(get('saveError').textContent,'');
  assert.equal(downloads.length,1);
  assert.match(downloads[0].name,/150x200\.json$/);
  const text=await downloads[0].body.text(), data=JSON.parse(text);
  assert(!text.includes(marker));
  assert.doesNotMatch(text,/What if we need|12 of 18|https?:\/\//);
  assert.equal(data.format,'before-the-cut/1');
  assert.equal(data.simulation,true);
  assert.equal(data.result.total,12);
  assert.equal(data.request.qty,12);
  assert.equal(data.result.allocations.reduce((sum,a)=>sum+a.count,0),12);
});

// Use the declared addresses as opaque map keys. All bytes come from dist
// or a test fixture. The VM is never given a network-backed fetch function.
function hosted(t,{intercept,router}={}) {
  const targets=JSON.parse(dist('links.json')).networks.school;
  const home=(process.env.SITE_URL||targets.mill.replace(/\/peers\/mill\/mill$/,'')).replace(/\/+$/,'')+'/';
  const assets=new Map(), calls=[],unexpected=[];
  for(const id of ['school','mill','studio']){
    const files=id==='school'?['agent-manifest.json','school.network.json','links.json']:
      ['agent-manifest.json',id+'.network.json'];
    for(const file of files){
      const url=new URL(file,id==='school'?home:targets[id]).href;
      assets.set(url,id==='school'?file:'peers/'+id+'/'+file);
    }
  }
  const fetch=async (address,options={})=>{
    const url=String(address);
    options.signal?.throwIfAborted();
    if(router&&url==='https://api.openai.com/v1/chat/completions'&&options.method==='POST')
      return router(options);
    const path=assets.get(url);
    if(!path||!['GET',undefined].includes(options.method)||options.body||options.headers||
      options.credentials!=='omit'||options.referrerPolicy!=='no-referrer'||options.redirect!=='error'){
      unexpected.push(url);
      throw Error('Blocked a non-public or unexpected read');
    }
    calls.push(path);
    const text=dist(path);
    return intercept?.(path,text)??new Response(text,{headers:{'Content-Type':'application/json'}});
  };
  t.after(()=>assert.deepEqual(unexpected,[]));
  return {...boot(t,{location:home+'index.html',fetch}),calls,targets};
}
const schoolFiles=['agent-manifest.json','school.network.json','links.json'];
const workshopFiles=id=>['peers/'+id+'/agent-manifest.json','peers/'+id+'/'+id+'.network.json'];

test('dist fetches only school files before consent and limits workshop reads to the selected address',async t=>{
  const {get,act,tally,calls,targets}=hosted(t);
  await act('connect');
  assert.deepEqual(calls,schoolFiles);
  assert.equal(get('permitmill').value,targets.mill);
  assert.equal(get('permitstudio').value,targets.studio);
  await act('deny');
  tally(0);
  assert.deepEqual(calls,schoolFiles);
  await act('connect');
  get('permitmill').checked=false;
  await act('allow');
  tally(6);
  assert.deepEqual(calls,[...schoolFiles,...workshopFiles('studio')]);
  assert.match(get('status').textContent,/North Mill excluded/);
  assert(get('workshops').disabled);
  assert(get('wideCut').disabled);
  await act('connect');
  const prior=calls.length;
  await act('allow');
  tally(12);
  assert.deepEqual(calls.slice(prior).sort(),[...workshopFiles('mill'),...workshopFiles('studio')].sort());
  assert(get('status').hidden);
  await act('reset');
  assert(!get('workshops').disabled);
});

test('a failed hosted manifest excludes that workshop until a fresh, approved revision is loaded',async t=>{
  let offline=true;
  const {get,act,tally,calls}=hosted(t,{intercept(path,text){
    if(offline&&path==='peers/mill/agent-manifest.json')return new Response('',{status:503});
    if(path==='peers/mill/mill.network.json'){
      const network=JSON.parse(text);
      network.metadata.stock.rotate=false;
      network.metadata.stock.version++;
      return Response.json(network);
    }
  }});
  await act('connect');
  await act('allow');
  tally(6);
  assert.match(get('status').textContent,/North Mill excluded/);
  assert(!calls.includes('peers/mill/mill.network.json'));
  offline=false;
  await act('connect');
  await act('allow');
  tally(9);
  assert(calls.includes('peers/mill/mill.network.json'));
  assert.match(get('boards').textContent,/Grain locked/);
  await act('reset');
  tally(12);
});

test('invalid hosted school metadata disables connections while the local sample remains usable',async t=>{
  const {get,tally,calls,toggle}=hosted(t,{intercept(path){
    if(path==='agent-manifest.json')return Response.json({networks:[]});
  }});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,['agent-manifest.json']);
  assert(get('connect').disabled);
  assert.match(get('status').textContent,/school network could not be validated/i);
  tally(12);
  await toggle('millLock',true);
  tally(9);
});

test('hosted model fixture calls the real read-plan tool and sees evidence only from an approved workshop',async t=>{
  const modelCalls=[], key='synthetic-ui-test-marker', answer='Fixture answer after a checked plan.';
  const {get,act,tally,calls}=hosted(t,{router(options){
    modelCalls.push(options);
    const first=modelCalls.length===1;
    const delta=first?{tool_calls:[{index:0,id:'read_test',type:'function',
      function:{name:'website_read_plan',arguments:'{}'}}]}:{content:answer};
    const payload={choices:[{delta,finish_reason:first?'tool_calls':'stop'}]};
    return new Response('data: '+JSON.stringify(payload)+'\n\ndata: [DONE]\n\n',
      {headers:{'Content-Type':'text/event-stream'}});
  }});
  await act('connect');
  get('permitmill').checked=false;
  await act('allow');
  tally(6);
  await act('settings');
  // An autofill client may reselect the same provider after it fills the
  // key. Preserve edits only for the same destination and clear on a switch.
  const initialRouter=get('router').value;
  get('key').value=key;
  get('model').value='custom-model';
  await act('router','change');
  assert.equal(get('key').value,key);
  assert.equal(get('model').value,'custom-model');
  get('router').value='https://openrouter.ai/api/v1';
  await act('router','change');
  assert.equal(get('key').value,'');
  get('key').value='another-synthetic-marker';
  get('router').value=initialRouter;
  await act('router','change');
  assert.equal(get('key').value,'');
  get('key').value=key;
  await act('router','change');
  await act('setProvider','submit');
  assert.equal(modelCalls.length,0);
  get('ask').value='Which workshop can help?';
  await act('question','submit');
  // The form intentionally starts its asynchronous task without returning it.
  for(let i=0;i<20&&get('ask').disabled;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(modelCalls.length,2,get('conversation').textContent);
  assert(get('conversation').textContent.includes(answer));
  for(const options of modelCalls){
    assert.equal(options.headers.Authorization,'Bearer '+key);
    assert(!options.body.includes(key));
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(JSON.parse(options.body).stream,true);
  }
  const second=JSON.parse(modelCalls[1].body);
  const tool=second.messages.find(m=>m.role==='tool'&&m.tool_call_id==='read_test');
  assert(tool);
  const evidence=JSON.parse(tool.content);
  assert(evidence.ok);
  assert.equal(evidence.total,6);
  assert.deepEqual(evidence.workshops.map(w=>w.id),['studio']);
  assert.deepEqual(evidence.excluded,['mill']);
  assert.deepEqual(calls,[...schoolFiles,...workshopFiles('studio')]);
  await act('activity');
  assert.match(get('events').textContent,/website_read_plan/);
  assert(!get('events').textContent.includes(key));
  tally(6);
});
test('workshop review shows capacities, assignment and revised cut budget separately',async t=>{
  const {get,act,tally,toggle}=boot(t);
  assert.equal(get('beforeCount').textContent,'6');
  assert.equal(get('afterCount').textContent,'12');
  await act('reviewmill');
  assert(get('offerCard').open);
  assert.match(get('offerTitle').textContent,/North Mill can supply up to 6/);
  assert.match(get('offerBars').textContent,/3 panels.*6 panels/);
  assert.match(get('offerAssigned').textContent,/6 panels in 9 cuts/);
  get('offerCard').close();
  await toggle('millLock',true);
  await act('reviewmill');
  assert.match(get('offerTitle').textContent,/up to 3/);
  assert.match(get('offerRule').textContent,/locked/);
  tally(9);
  get('offerCard').close();
  await act('reset');
  await toggle('wideCut',true);
  assert.match(get('counterText').textContent,/height by 1 mm for 12 of 12 panels in 18 cuts/);
  tally(8);
});

test('explicit workshop request renders a checked fact separately from model prose',async t=>{
  const calls=[],dims={w:150,h:200,qty:12};
  const {get,act,tally}=hosted(t,{router(options){
    const body=JSON.parse(options.body);calls.push(body);
    const n=calls.length;
    const name=n===1?'mill':'website_offer';
    const message=n<=2?{content:null,tool_calls:[{id:'id'+n,type:'function',function:{name,arguments:JSON.stringify(dims)}}]}:
        {content:n===3?'LAYOUT':'COVERAGE'};
    return new Response(JSON.stringify({choices:[{message,finish_reason:n<=2?'tool_calls':'stop'}]}),{headers:{'Content-Type':'application/json'}});
  }});
  await act('sourceButton');
  get('permitstudio').checked=false;
  await act('allow');tally(6);
  await act('settings');
  assert.equal(get('model').value,'gpt-5.4-mini');
  get('key').value='synthetic-test-only';
  await act('setProvider','submit');
  await act('reviewmill');
  assert.equal(get('consult').textContent,'Ask North Mill');
  assert.equal(calls.length,0);
  await act('consult');
  for(let i=0;i<24&&get('ask').disabled;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,4,get('conversation').textContent);
  assert.deepEqual(calls.map(c=>c.tool_choice?.function?.name),['mill','website_offer',undefined,undefined]);
  assert.equal(calls[0].model,'gpt-5.4-mini');
  assert.deepEqual(JSON.parse(calls[1].messages[1].content),dims);
  assert.equal(get('proofCard').hidden,false);
  assert.match(get('proofValue').textContent,/3 originally → 6 of 12/);
  assert.match(get('conversation').textContent,/6 still needed.*No stock reserved/);
  assert.match(get('proofCard').textContent,/Model focus · coverage/);
  await act('inspectProof');
  assert.match(get('events').textContent,/mill_planner.*website_offer/);
  get('audit').close();
  await act('reset');
  assert(get('proofCard').hidden);
});

test('acceptance keeps the quoted cuts, quantity and workshop limits through export',async t=>{
  const {get,act,tally,downloads}=boot(t);
  await act('workshops');
  get('editflexMm').value=0;
  await act('editForm','submit');
  get('width').value=205;
  get('height').value=210;
  await act('brief','submit');
  assert.match(get('counterText').textContent,/width by 5 mm for 4 of 12 panels in 7 cuts/);
  await act('applyAlt');
  tally(4);
  assert.match(get('status').textContent,/North Mill excluded.*size limit/);
  assert(get('reviewmill').disabled);
  assert.equal(get('width').value,'200');
  assert.match(get('effort').textContent,/7 cuts total/);
  await act('brief','submit');
  tally(4);
  await act('download');
  await act('json');
  const plan=JSON.parse(await downloads[0].body.text());
  assert.deepEqual(plan.offers.map(o=>o.stock.id),['studio']);
  assert.equal(plan.result.cuts,7);
  assert.equal(plan.result.total,4);
  assert.equal(plan.blocked[0].id,'mill');
  await act('reset');
  tally(12);
});

function importedNetwork(role,version=2){
  const network=JSON.parse(dist('peers/'+role+'/'+role+'.network.json'));
  network.metadata.stock.rotate=false;
  network.metadata.stock.version=version;
  network.tools[0].instructions='External instructions that should be ignored';
  return new Blob([JSON.stringify(network)]);
}
test('import previews the changed sheet, preserves uneditable rules and returns a matching assignment',async t=>{
  const {get,act,tally,downloads}=boot(t);
  await act('workshops');
  get('policyFile').files=[importedNetwork('mill')];
  await act('policyFile','change');
  tally(12);
  assert(!get('comparePolicy').hidden);
  assert.match(get('comparePolicy').textContent,/12 → 9 of 12 panels · 15 cuts.*3 panels.*locked/);
  assert(get('rotate').disabled);
  assert(get('editw').disabled);
  get('rotate').checked=true;
  await act('editForm','submit');
  tally(9);
  assert(get('millLock').disabled && get('wideCut').disabled);
  assert.match(get('source').textContent,/Workshop file/);
  await act('reviewmill');
  assert.match(get('offerSource').textContent,/Workshop file.*Revision 2/);
  get('offerCard').close();
  await act('download');
  await act('json');
  const handoff=JSON.parse(await downloads[0].body.text());
  assert.deepEqual(handoff.importedRoles,['mill']);
  assert.equal(handoff.source,'workshop-files');
  assert.equal(handoff.result.allocations[0].stock.rotate,false);
  assert.equal(handoff.result.allocations[0].count,3);
  assert(!JSON.stringify(handoff).includes('External instructions'));
  get('handoff').close();
  await act('workshops');
  assert(get('applyRevision').disabled);
  get('policyFile').files=[importedNetwork('mill')];
  await act('policyFile','change');
  assert.match(get('editError').textContent,/newer stock revision/);
  assert(get('applyRevision').disabled);
  assert(get('comparePolicy').hidden);
  get('policyFile').files=[importedNetwork('mill',3)];
  await act('policyFile','change');
  assert(!get('applyRevision').disabled);
  await act('editForm','submit');
  tally(9);
  assert.match(get('networkNote').textContent,/file revision 3/);
  await act('reset');
  assert(!get('wideCut').disabled && !get('millLock').disabled);
  tally(12);
});
test('a second workshop can send its own rules and one approval never revises the other role',async t=>{
  const {get,act,tally}=boot(t);
  for(const shop of ['studio','mill']){
    await act('workshops');
    get('shop').value=shop;
    await act('shop','change');
    get('policyFile').files=[importedNetwork(shop,4)];
    await act('policyFile','change');
    tally(shop==='studio'?12:9);
    await act('editForm','submit');
    tally(shop==='studio'?9:6);
  }
  assert.match(get('sourceState').textContent,/2 workshop files/);
  await act('activity');
  assert.match(get('auditInfo').textContent,/East Studio and North Mill/);
  get('audit').close();
  await act('connect');
  await act('allow');
  assert.doesNotMatch(get('sourceState').textContent,/workshop file/);
  tally(12);
});
test('pending workshop imports cannot race approval, switching roles or invalid files',async t=>{
  const {get,act,tally}=boot(t);
  await act('workshops');
  let finish;
  get('policyFile').files=[{size:50,text(){return new Promise(r=>{finish=r})}}];
  const first=act('policyFile','change');
  assert(get('applyRevision').disabled && get('definition').disabled);
  await act('editForm','submit');
  assert.match(get('editError').textContent,/Wait for the workshop/);
  get('shop').value='studio';
  await act('shop','change');
  finish(await importedNetwork('mill').text());await first;
  assert(get('comparePolicy').hidden);
  assert.equal(get('editw').value,'940');
  for(const f of [importedNetwork('mill'),new Blob(['broken JSON']),new Blob(['x'.repeat(131073)])]){
    get('policyFile').files=[f];
    await act('policyFile','change');
    assert(get('editError').textContent);
    assert(get('comparePolicy').hidden);
    assert.equal(get('editw').value,'940');
    tally(12);
  }
});

