import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import '../site/geometry.js';
import '../site/engine.js';
import '../site/model.js';

const {checkBrief, validateSite, resolve, loadSite, loadPeer, offer, plan, recheck, reply} = globalThis.CutEngine;
const origin = 'https://test.invalid';
const base = origin + '/showcase';
const request = Object.freeze({w:150,h:200,qty:12,material:'Birch ply',thickness:6});
const files = new Map();
for (const id of ['school','mill','studio']) {
  const dir = id==='school' ? '' : 'peers/' + id + '/';
  for (const name of ['agent-manifest.json', id+'.network.json', 'links.json']) {
    const text = readFileSync(new URL('../site/'+dir+name,import.meta.url),'utf8');
    files.set(base+'/'+dir+name,text.replaceAll('__BASE__',base).replaceAll('__ORIGIN__',origin));
  }
}
function fixtures() {
  const site = id => {
    const prefix = base+'/' + (id==='school' ? '' : 'peers/'+id+'/');
    const get = name => JSON.parse(files.get(prefix+name));
    return {manifest:get('agent-manifest.json'),network:get(id+'.network.json'),links:get('links.json')};
  };
  return {school:site('school'), peers:{mill:site('mill'),studio:site('studio')}};
}

// Never contact a host. Every loader invocation gets an explicit transport.
function transport(transform) {
  const calls = [];
  async function fetcher(url, options) {
    calls.push({url,options});
    options.signal.throwIfAborted();
    assert(files.has(url),'Unexpected request to ' + url);
    return transform?.(url,files.get(url),options) ?? new Response(files.get(url));
  }
  return {calls,fetcher};
}

test('subdirectory deployment loads only declared files, without credentials or referrals',async()=>{
  const network=transport();
  const school=await loadSite(base+'/','school',network);
  const mill=await loadPeer(school,'mill',base+'/peers/mill/mill',network);
  assert.equal(mill.network.metadata.stock.id,'mill');
  assert.deepEqual(network.calls.map(c=>c.url),[
    '/agent-manifest.json','/school.network.json','/links.json',
    '/peers/mill/agent-manifest.json','/peers/mill/mill.network.json'
  ].map(path=>base+path));
  for (const {options} of network.calls) {
    const {signal,...rest}=options;
    assert(signal instanceof AbortSignal);
    assert.equal(signal.aborted,false);
    assert.equal(rest.mode,'cors');
    assert.equal(rest.credentials,'omit');
    assert.equal(rest.redirect,'error');
    assert.equal(rest.referrerPolicy,'no-referrer');
    assert.equal(rest.cache,'no-store');
    assert(!rest.body && !rest.headers);
  }
});

test('approval binds to the exact network, workshop, origin and coordinator grant',async()=>{
  const network=transport();
  const {school}=fixtures();
  const url=school.links.networks.school.mill;
  for (const consent of [undefined,true,origin,base,url+'/',school.links.networks.school.studio])
    await assert.rejects(loadPeer(school,'mill',consent,network));
  for (const mutate of [
    s=>{s.manifest.allowed_peers=[]},
    s=>{s.links.networks.school.mill=base+'/other/mill'},
    s=>{s.links.networks.school.mill=s.links.networks.school.studio},
    s=>{s.network.tools[0].tools=s.network.tools[0].tools.filter(x=>x!==url)},
    s=>{s.links.networks.school.mill='https://other.invalid/mill'}
  ]) {
    const s=structuredClone(school);
    mutate(s);
    await assert.rejects(loadPeer(s,'mill',s.links.networks.school.mill,network));
  }
  assert.equal(network.calls.length,0);
});

test('a closed origin policy cannot be bypassed by a deny-listed or malformed grant',async()=>{
  for (const mutate of [
    s=>{s.manifest.peer_policy.deny_origins=[origin]},
    s=>{s.manifest.peer_policy.deny_origins=[origin+':443/']},
    s=>{s.manifest.peer_policy.deny_origins=''},
    s=>{s.manifest.peer_policy.mode='unrecognized'},
    s=>{s.manifest.allowed_peers=origin+'.other.invalid'}
  ]) {
    const {school}=fixtures(), network=transport();
    mutate(school);
    await assert.rejects(loadPeer(school,'mill',school.links.networks.school.mill,network));
    assert.equal(network.calls.length,0);
  }
});

test('unsafe origins and non-directory bases are rejected before the first read',async()=>{
  const network=transport();
  for (const root of ['http://test.invalid/','file:///tmp/','data:text/plain,hi',base,
    base+'/?revision=2',base+'/#fragment','https://name:pass@test.invalid/']) {
    await assert.rejects(loadSite(root,'school',network));
  }
  await assert.rejects(loadSite(base+'/','unknown',network));
  assert.equal(network.calls.length,0);
});

test('invalid, redirected, unavailable, oversized and non-JSON documents stop discovery',async()=>{
  for (const [response,expected] of [
    [()=>new Response('',{status:404}),/unavailable/],
    [()=>({ok:true,redirected:true,status:200}),/unavailable/],
    [()=>new Response('{}',{headers:{'Content-Length':'131073'}}),/128 KiB/],
    [()=>new Response(' '.repeat(131073)),/128 KiB/],
    [()=>new Response(new Uint8Array([0xff,0xff])),TypeError],
    [()=>new Response('{"broken":'),SyntaxError],
    [()=>new Response('{"networks":[]}'),/network/i],
    [()=>{throw new TypeError('offline')},/offline/]
  ]) {
    const network=transport(response);
    await assert.rejects(loadSite(base+'/','school',network),expected);
    assert.equal(network.calls.length,1);
  }
});

test('a manifest cannot redirect the definition read or change workshop identity',async()=>{
  const {school}=fixtures();
  for (const change of [{hocon:'https://other.invalid/mill.network.json'},
    {hocon:'../studio/studio.network.json'},{hocon:'./mill.network.json?x=1'},{name:'studio'}]) {
    const network=transport((url,text)=>{
      const manifest=JSON.parse(text);
      Object.assign(manifest.networks[0],change);
      return Response.json(manifest);
    });
    await assert.rejects(loadPeer(school,'mill',resolve(school,'mill').href,network));
    assert.equal(network.calls.length,1);
  }
});

test('caller cancellation aborts an in-flight read and prevents subsequent discovery',async()=>{
  const controller=new AbortController();
  const network=transport((url,text,{signal})=>new Promise((done,fail)=>{
    signal.addEventListener('abort',()=>fail(signal.reason),{once:true});
  }));
  const loading=loadSite(base+'/','school',{...network,signal:controller.signal});
  controller.abort();
  await assert.rejects(loading,{name:'AbortError'});
  assert.equal(network.calls.length,1);
  assert(network.calls[0].options.signal.aborted);
  await assert.rejects(loadSite(base+'/','school',{...network,signal:controller.signal}),{name:'AbortError'});
  assert.equal(network.calls.length,1);
});

test('reject missing permissions, mismatched identities, invalid limits and unsupported definitions',()=>{
  for (const mutate of [
    m=>{m.manifest.networks[0].front_man='coordinator'},
    m=>{m.network.metadata.name='studio'},
    m=>{m.network.tools[0].args={}},
    m=>{m.network.max_steps=200},
    m=>{m.network.metadata.stock.id='studio'},
    m=>{m.network.metadata.stock.kerf=0},
    m=>{m.network.metadata.policy.cutBudget=2},
    m=>{m.network.metadata.policy.flexMm=51},
    m=>{m.network.tools[0].instructions=' '},
    m=>{m.network.tools.push(m.network.tools[0])},
    m=>{m.network.tools[0].class='external'},
    m=>{m.network.tools[0].tools=[]},
    m=>{m.network.tools[0].tools.push('unknown')},
    m=>{m.network.tools[1].toolbox='different_name'}
  ]) {
    const {peers}=fixtures();
    mutate(peers.mill);
    assert.throws(()=>validateSite(peers.mill,'mill'));
  }
  const {school}=fixtures();
  school.network.tools.find(t=>t.name==='verifier').tools=[];
  assert.throws(()=>validateSite(school,'school'));
});

test('request limits apply to the coordinator and each workshop before any planning',()=>{
  const {school,peers}=fixtures();
  for (const bad of [null,...[{qty:0},{qty:61},{qty:'12'},{qty:1.1},{w:NaN},{h:Infinity},
    {w:49},{h:1201},{w:150.5},{material:'Steel'},{thickness:8}].map(x=>({...request,...x}))]) {
    assert.throws(()=>plan(school,peers,bad));
    assert.throws(()=>offer(peers.mill,'mill',bad));
  }
  checkBrief({...request,w:50,h:1200,qty:60,thickness:12});
  checkBrief({...request,w:1200,h:50,qty:1,thickness:9});
});

test('accepted offers replay against the real geometry and reconcile all quantities',()=>{
  const {school,peers}=fixtures();
  const doc=plan(school,peers,request);
  assert.deepEqual([doc.result.total,doc.result.baseline,doc.result.missing],[12,6,0]);
  assert.equal(doc.alternative,null);
  assert.deepEqual(doc.blocked,[]);
  assert.deepEqual(doc.offers.map(o=>o.stock.id),['mill','studio']);
  assert(doc.events.some(e=>e.agent==='Verifier' && /replay/i.test(e.action)));
  assert.deepEqual(recheck(JSON.parse(JSON.stringify(doc)),peers),doc.result);
  for (const {stock,plans} of doc.offers)
    for (const p of plans) assert(globalThis.CutMath.verify(stock,request,p).ok);
});

test('local fixtures and alternate replay also work without a model adapter',()=>{
  const adapter=globalThis.CutModel;
  try {
    delete globalThis.CutModel;
    const {school,peers}=fixtures();
    for(const site of Object.values(peers))site.network.metadata.stock.kerf=4;
    const doc=plan(school,peers,request);
    assert.equal(doc.alternative.total,12);
    assert.deepEqual(recheck(doc,peers),doc.result);
  } finally {
    globalThis.CutModel=adapter;
  }
});

test('one invalid workshop is excluded, two missing workshops contribute zero, wrong stock never substitutes',()=>{
  const {school,peers}=fixtures();
  peers.mill.network.metadata.stock.version=0;
  const partial=plan(school,peers,request);
  assert.deepEqual(partial.blocked.map(b=>b.id),['mill']);
  assert.deepEqual(partial.offers.map(o=>o.stock.id),['studio']);
  assert.deepEqual([partial.result.total,partial.result.missing],[6,6]);
  const none=plan(school,{},request);
  assert.deepEqual([none.blocked.length,none.result.total,none.result.missing,none.alternative],[2,0,12,null]);
  const mismatch=plan(school,fixtures().peers,{...request,thickness:9});
  assert.equal(mismatch.result.total,0);
  assert.equal(mismatch.offers.length,2);
  assert(mismatch.offers.every(o=>!o.plans.length));
});

test('cut budgets truncate only at complete cuts and a locked workshop keeps both jobs fixed',()=>{
  const {school,peers}=fixtures();
  const meta=peers.mill.network.metadata;
  meta.stock.rotate=false;
  assert.equal(plan(school,peers,request).result.total,9);
  meta.stock.rotate=true;
  for (let n=3;n<=10;n++) {
    meta.policy.cutBudget=n;
    const doc=plan(school,peers,request);
    const mill=doc.offers.find(o=>o.stock.id==='mill');
    for (const p of mill.plans) {
      assert(p.cuts<=n);
      assert.equal(p.cuts,p.sequence.length);
      assert(globalThis.CutMath.verify(mill.stock,request,p).ok);
    }
    assert.deepEqual(recheck(doc,peers),doc.result);
    if(n===3)assert.equal(doc.result.total,6);
  }
});

test('counteroffers do not revise the request and respect each workshop’s own flexibility',()=>{
  const {school,peers}=fixtures();
  for (const site of Object.values(peers)) site.network.metadata.stock.kerf=4;
  const doc=plan(school,peers,request);
  assert.deepEqual([doc.result.total,doc.result.baseline,doc.result.missing],[8,4,4]);
  assert.deepEqual(doc.request,request);
  assert.deepEqual(doc.alternative.request,{...request,h:190});
  assert.equal(doc.alternative.total,12);
  assert.equal(doc.alternative.delta,10);
  assert.deepEqual(doc.alternative.participants,['mill','studio']);
  const accepted=plan(school,peers,doc.alternative.request);
  assert.equal(accepted.result.total,12);
  assert.deepEqual(recheck(doc,peers),doc.result);
  for (const mutate of [
    a=>a.total++,a=>a.delta++,a=>a.request.w--,a=>a.participants.pop()
  ]) {
    const changed=structuredClone(doc);
    mutate(changed.alternative);
    assert.throws(()=>recheck(changed,peers),/proposed/);
  }
  const noProposal=plan(school,peers,request,{findAlt:false});
  assert.deepEqual(recheck(noProposal,peers),doc.result);
  for (const site of Object.values(peers)) site.network.metadata.policy.flexMm=0;
  assert.equal(plan(school,peers,request).alternative,null);
  assert.throws(()=>offer(peers.mill,'mill',doc.alternative.request,10));
  assert.throws(()=>offer(peers.mill,'mill',doc.alternative.request,-1));
});

test('a workshop that rejects size changes contributes nothing to the counteroffer',()=>{
  const {school,peers}=fixtures();
  peers.mill.network.metadata.policy.flexMm=0;
  const doc=plan(school,peers,{...request,w:205,h:210});
  assert.equal(doc.result.total,0);
  assert(doc.alternative.total>0);
  assert.deepEqual(doc.alternative.participants,['studio']);
  assert.deepEqual(recheck(doc,peers),doc.result);
});

test('rechecking detects edited exports, duplicate offers, missing sources and silent stock revisions',()=>{
  const {school,peers}=fixtures();
  const doc=plan(school,peers,request);
  for (const mutate of [
    d=>{d.format='unknown'},
    d=>{d.request.w++},
    d=>{d.offers[0].plans[0].panels[0].x++},
    d=>{d.offers[0].policy.cutBudget++},
    d=>{d.offers[1]=d.offers[0]},
    d=>{d.blocked.push({id:'mill'})},
    d=>{d.result.total++},
    d=>{d.result.allocations[0].count++}
  ]) {
    const changed=JSON.parse(JSON.stringify(doc));
    mutate(changed);
    assert.throws(()=>recheck(changed,peers));
  }
  assert.throws(()=>recheck(doc,{studio:peers.studio}));
  const stock=peers.mill.network.metadata.stock;
  stock.version++;
  assert.throws(()=>recheck(doc,peers));
  stock.version--;
  stock.w--;
  assert.throws(()=>recheck(doc,peers));
});

test('local explanations, constraints and hypothetical sizes never mutate the brief or live stock',()=>{
  const {school,peers}=fixtures();
  const doc=plan(school,peers,request), snapshot=structuredClone({school,peers,doc});
  const ask=text=>reply(text,doc,peers,school);
  assert.match(ask('How many panels fit?'),/12 of 12/);
  assert.match(ask('What if we need 18 panels?'),/12 of 18/);
  assert.match(ask('What about 150 × 190?'),/150 × 190/);
  assert.match(ask('Try 150 x 190 panels'),/12 of 12 panels fit at 150 × 190/);
  assert.match(ask('What changes if I reduce each panel by 5 mm?'),/145 × 195/);
  assert.match(ask('What if I lock the mill?'),/9 of 12/);
  assert.match(ask('Use a 4 mm blade'),/8 of 12/);
  assert.match(ask('Please book 12 panels'),/no orders/i);
  assert.match(ask('x'.repeat(601)),/600/);
  assert.deepEqual({school,peers,doc},snapshot);
});

test('invalid numbers are never reinterpreted as a valid smaller what-if request',()=>{
  const {school,peers}=fixtures();
  const doc=plan(school,peers,request);
  for(const query of ['1002 panels','-4 panels','1.5 panels','1,002 panels','14 mm blade',
    '3.5 mm kerf','150 x 20000','11500 x 200','-150 x 190','reduce each panel by 110 mm']) {
    const response=reply(query,doc,peers,school);
    assert.doesNotMatch(response,/panels fit|what-if/i,query);
    assert.match(response,/whole|from 1 to|from 50 to/i,query);
  }
});
