// Three synthetic publishers. Node fetch checks actual HTTP behavior here,
// not browser CORS enforcement or the identity of any real organization.
// Require the socket test locally with CUT_REQUIRE_HTTP=1 node --test tests/interop.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import '../site/model.js';
import '../site/geometry.js';
import '../site/engine.js';
import '../site/actions.js';

const {loadSite,loadPeer,resolve,plan,recheck} = globalThis.CutEngine;
const dims = Object.freeze({w:150,h:200,qty:12});
const brief = Object.freeze({...dims,material:'Birch ply',thickness:6});
const read = name => JSON.parse(readFileSync(new URL('../site/'+name,import.meta.url),'utf8'));
const workshop = id => ({
  manifest:read('peers/'+id+'/agent-manifest.json'),
  network:read('peers/'+id+'/'+id+'.network.json')
});

function schoolFor(mill,studio) {
  const manifest=read('agent-manifest.json'),network=read('school.network.json'),links=read('links.json');
  manifest.allowed_peers=[mill,studio];
  const front=network.tools.find(t=>t.name==='coordinator');
  for (const [id,origin] of Object.entries({mill,studio})) {
    const url=origin+'/peers/'+id+'/'+id;
    const pos=front.tools.indexOf(links.networks.school[id]);
    assert(pos>=0,'Each declared link must have a matching coordinator capability');
    links.networks.school[id]=front.tools[pos]=url;
  }
  return {manifest,network,links};
}

// The operator changes only their own descriptor and revision. A school
// cannot keep using the old turn's grants once it accepts a fresh snapshot.
async function checkRevisions(school,sites,refresh) {
  const original=plan(school,sites,brief);
  assert.deepEqual([original.result.baseline,original.result.total,original.result.cuts],[6,12,18]);
  const turn=CutActions.create({school,sites,doc:original});
  const held=turn.peers.studio(dims).actions.website_offer;
  assert.equal(held.execute(dims).total,6);

  sites.studio=await refresh({rotate:false});
  assert.equal(held.execute(dims).ok,false);
  assert.throws(()=>recheck(original,sites),/stale offer from East Studio/);
  const locked=plan(school,sites,brief);
  assert.deepEqual(locked.result.allocations.map(a=>[a.stock.id,a.count,a.plan.rotated]),
    [['mill',6,true],['studio',3,false]]);
  assert.deepEqual([locked.result.total,locked.result.cuts],[9,15]);
  const current=CutActions.create({school,sites,doc:locked});
  assert.equal(current.peers.studio(dims).actions.website_offer.execute(dims).total,3);
  assert.equal(current.actions.website_find_panels.execute().total,9);

  // A revision alone must invalidate the old result, even with identical geometry.
  sites.studio=await refresh({});
  assert.throws(()=>recheck(locked,sites),/stale offer from East Studio/);
  sites.studio=await refresh({rotate:true},{cutBudget:3,flexMm:0});
  const limited=plan(school,sites,brief);
  assert.equal(limited.result.total,6);
  const studio=limited.result.allocations.find(a=>a.stock.id==='studio');
  assert.deepEqual([studio.count,studio.usedCuts],[0,3]);

  // Restore cutting capacity but retain the refusal to resize. Only the mill
  // should be counted in the offer and when approving the five mm change.
  sites.studio=await refresh({},{cutBudget:18});
  const other=plan(school,sites,{...brief,w:205,h:210});
  assert.equal(other.result.total,0);
  const alt=other.alternative;
  assert.deepEqual([alt.delta,alt.request.w,alt.total,alt.cuts,alt.participants],[5,200,4,7,['mill']]);
  const accepted=plan(school,sites,alt.request,{delta:alt.delta,findAlt:false});
  assert.deepEqual([accepted.result.total,accepted.result.cuts],[4,7]);
  assert.deepEqual(accepted.blocked.map(x=>x.id),['studio']);
  assert.deepEqual(recheck(accepted,sites),accepted.result);
}

function revise(site,stock,policy) {
  const metadata=site.network.metadata;
  Object.assign(metadata.stock,stock);
  metadata.stock.version++;
  Object.assign(metadata.policy,policy);
}

test('local documents: workshop revision revokes a held grant, enforces grain, cuts and size limits',async()=>{
  const school=schoolFor('https://mill.example','https://studio.example');
  const sites={mill:workshop('mill'),studio:workshop('studio')};
  await checkRevisions(school,sites,(stock,policy)=>{
    const next=structuredClone(sites.studio);
    revise(next,stock,policy);
    return next;
  });
});

async function publisher(t) {
  const documents=new Map(),requests=[];
  const server=createServer((req,res)=>{
    requests.push({path:req.url,method:req.method,headers:req.headers});
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Cache-Control','no-store');
    const item=documents.get(req.url);
    if (!item) return res.writeHead(404).end();
    if (item instanceof URL) return res.writeHead(302,{Location:item.href}).end();
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(item));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{
    server.close(resolve);
    server.closeAllConnections();
  }));
  return {origin:'http://127.0.0.1:'+server.address().port,documents,requests};
}

test('HTTP: school and two workshop origins enforce exact consent, reject redirects and honor provider revisions',
  {timeout:20000},async t=>{
    let schoolHost;
    try {schoolHost=await publisher(t)}
    catch (e) {
      if (e.syscall==='listen' && ['EACCES','EPERM'].includes(e.code) &&
          !process.env.CI && process.env.CUT_REQUIRE_HTTP!=='1') {
        return t.skip('Loopback HTTP listen denied. Run with CUT_REQUIRE_HTTP=1 on a host permitting local sockets.');
      }
      throw e;
    }
    const millHost=await publisher(t),studioHost=await publisher(t);
    const hosts=[schoolHost,millHost,studioHost];
    const allowed=new Set(hosts.map(h=>h.origin));
    assert.equal(allowed.size,3);
    const schoolData=schoolFor(millHost.origin,studioHost.origin);
    schoolHost.documents.set('/school/agent-manifest.json',schoolData.manifest);
    schoolHost.documents.set('/school/school.network.json',schoolData.network);
    schoolHost.documents.set('/school/links.json',schoolData.links);
    const operator=workshop('studio');
    for (const [host,id,site] of [[millHost,'mill',workshop('mill')],[studioHost,'studio',operator]]) {
      host.documents.set('/peers/'+id+'/agent-manifest.json',site.manifest);
      host.documents.set('/peers/'+id+'/'+id+'.network.json',site.network);
    }
    // A guard, never a response fixture. The actual bytes come from the three
    // bound sockets. No other URL may be contacted even if a test input changes.
    const attempts=[];
    const transport={fetcher:(url,options)=>{
      attempts.push(url);
      assert(allowed.has(new URL(url).origin));
      assert.equal(options.redirect,'error');
      assert.equal(options.credentials,'omit');
      assert.equal(options.referrerPolicy,'no-referrer');
      return fetch(url,options);
    }};
    const school=await loadSite(schoolHost.origin+'/school/','school',transport);
    const millURL=resolve(school,'mill').href,studioURL=resolve(school,'studio').href;
    const load=(id,approval,authority=school)=>loadPeer(authority,id,approval,transport);
    assert.equal(attempts.length,3);
    for (const consent of [null,millURL,studioHost.origin,studioURL+'/']) {
      await assert.rejects(load('studio',consent),/No approval/);
    }
    for (const change of [
      s=>{s.manifest.allowed_peers=[millHost.origin]},
      s=>{s.manifest.peer_policy.deny_origins=[studioHost.origin]},
      s=>{s.links.networks.school.studio=millHost.origin+'/peers/studio/studio'}
    ]) {
      const denied=structuredClone(school);
      change(denied);
      await assert.rejects(load('studio',denied.links.networks.school.studio,denied),/approved list|outside/);
    }
    assert.equal(attempts.length,3);
    assert.equal(millHost.requests.length+studioHost.requests.length,0);

    const mill=await load('mill',millURL);
    assert.equal(plan(school,{mill},brief).result.total,6);
    assert.equal(studioHost.requests.length,0);
    const path='/peers/studio/studio.network.json';
    const pair=['/peers/studio/agent-manifest.json',path];
    studioHost.documents.set(path,new URL('/unexpected',millHost.origin));
    await assert.rejects(load('studio',studioURL),TypeError);
    assert.deepEqual(studioHost.requests.map(r=>r.path),pair);
    assert.deepEqual(millHost.requests.map(r=>r.path),
      ['/peers/mill/agent-manifest.json','/peers/mill/mill.network.json']);

    studioHost.documents.set(path,operator.network);
    const sites={mill,studio:await load('studio',studioURL)};
    await checkRevisions(school,sites,async(stock,policy)=>{
      revise(operator,stock,policy);
      return load('studio',studioURL);
    });
    assert.deepEqual(studioHost.requests.map(r=>r.path),Array(6).fill(pair).flat());
    assert.equal(attempts.length,17);
    for (const host of hosts) for (const req of host.requests) {
      assert.equal(req.method,'GET');
      assert(host.documents.has(req.path));
      for (const h of ['authorization','cookie','referer','content-length','transfer-encoding'])
        assert.equal(req.headers[h],undefined);
    }
    t.diagnostic('Three loopback origins, 17 HTTP reads, zero denied reads. Approval produced 12 panels, a grain lock 9, and a three-cut ceiling 6. Only the mill offered a resize.');
  });
