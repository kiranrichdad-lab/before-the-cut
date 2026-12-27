import test from 'node:test';
import assert from 'node:assert/strict';
import '../site/geometry.js';
const {plans, verify, allocate} = globalThis.CutMath;

const mill = Object.freeze({
  id:'mill', w:1000, h:600, jobW:397, jobH:480, kerf:3, rotate:true,
  material:'Birch ply', thickness:6, version:1
});
const studio = Object.freeze({...mill, id:'studio', w:940, h:570, jobW:367, jobH:460});
const art = Object.freeze({w:150, h:200, qty:12, material:'Birch ply', thickness:6});
const offer = (stock, q = art) => ({stock, plans:plans(stock,q)});
const both = (q = art, a = mill, b = studio) => allocate([offer(a,q),offer(b,q)],q);

test('same four commissioned jobs, six current panels, twelve with approved rotation', () => {
  const result = both();
  assert.deepEqual([result.baseline,result.total,result.missing,result.changes],[6,12,0,2]);
  assert.deepEqual([result.cuts,result.baseCuts],[18,12]);
  for (const {stock,base,plan,count,baseCount,usedCuts} of result.allocations) {
    assert.equal(base.id,'original');
    assert.equal(plan.id,'rotated');
    assert.equal(plan.cuts,usedCuts);
    assert.deepEqual([baseCount,count],[3,6]);
    assert.deepEqual(base.strip,{x:stock.w-200,y:0,w:200,h:stock.h});
    assert.deepEqual(plan.strip,{x:0,y:stock.h-200,w:stock.w,h:200});
    assert.deepEqual(plan.jobs.map(r=>[r.w,r.h]),[[stock.jobH,stock.jobW],[stock.jobH,stock.jobW]]);
    assert.deepEqual(plan.panels.map(r=>r.x),[0,153,306,459,612,765]);
    assert.deepEqual(base.panels.map(r=>r.y),[0,153,306]);
    assert.equal(verify(stock,art,JSON.parse(JSON.stringify(plan))).ok,true);
  }
});

test('local policies independently restrict what a workshop will offer', () => {
  const lockedA = {...mill, rotate:false}, lockedB = {...studio,rotate:false};
  assert.equal(plans(lockedA,art).length,1);
  assert.equal(both(art,lockedA).total,9);
  assert.equal(both(art,mill,lockedB).total,9);
  assert.equal(both(art,lockedA,lockedB).total,6);
  assert.equal(allocate([offer(mill)],art).total,6);
  assert.equal(allocate([],art).missing,12);
  // Even if the workshop could rotate, it may voluntarily offer only its current layout.
  assert.equal(allocate([{stock:mill,plans:[plans(mill,art)[0]]},offer(studio)],art).total,9);
});

test('4 mm kerf, 1 mm unusable edge and smaller explicit counteroffer', () => {
  const wider = both(art,{...mill,kerf:4},{...studio,kerf:4});
  assert.deepEqual([wider.baseline,wider.total,wider.missing],[4,8,4]);
  const a = {...mill,w:999,h:599}, b = {...studio,w:939,h:569};
  assert.deepEqual([both(art,a,b).total,both({...art,h:190},a,b).total],[8,12]);
  assert.equal(both({...art,w:200,h:150}).total,12);
});

test('partial acceptance cuts only the selected prefix, with no needless changes', () => {
  for (const qty of [1,2,3,4,5,6,7,8,9,10,11,12,13,60]) {
    const q = {...art,qty}, result = both(q);
    assert.equal(result.total,Math.min(qty,12));
    assert.equal(result.baseline,Math.min(qty,6));
    assert.equal(result.changes,qty<=6?0:qty<=9?1:2);
    assert.equal(result.missing,Math.max(qty-12,0));
    assert.equal(result.cuts,result.allocations.reduce((n,a)=>n+a.usedCuts,0));
    assert.equal(result.baseCuts,result.allocations.reduce((n,a)=>n+a.baseCuts,0));
    assert.equal(result.allocations.reduce((n,a)=>n+a.count,0),result.total);
    for (const a of result.allocations) {
      for (const [p,n,cuts] of [[a.plan,a.count,a.usedCuts],[a.base,a.baseCount,a.baseCuts]]) {
        assert.ok(n<=p.capacity && p.capacity<=qty);
        const subset = {...p,panels:p.panels.slice(0,n),endCuts:p.endCuts.slice(0,n),
          sequence:p.sequence.slice(0,cuts),cuts,capacity:n};
        assert.deepEqual(verify(a.stock,q,subset),{ok:true,errors:[]});
      }
    }
  }
});

test('reject malformed numeric, schema and resource-limit values before planning', () => {
  for (const o of [{qty:0},{qty:61},{qty:2.1},{qty:'12'},{w:0},{w:1e15},{h:NaN},{h:49},
    {w:1201},{h:Infinity},{material:' '},{material:'p\nly'},{thickness:0},{thickness:101}]) {
    assert.throws(()=>plans(mill,{...art,...o}), RangeError);
    assert.throws(()=>allocate([],{...art,...o}), RangeError);
  }
  for (const o of [{w:249},{h:2401},{kerf:0},{kerf:9},{kerf:NaN},{jobH:0},{jobW:Infinity},
    {rotate:'true'},{version:0},{id:''},{id:'../shop'},{material:null}]) {
    assert.throws(()=>plans({...mill,...o},art), RangeError);
  }
  assert.throws(()=>allocate(Array(17).fill(offer(mill)),art),RangeError);
  assert.throws(()=>allocate([offer(mill),offer(mill)],art),/Duplicate/);
  assert.throws(()=>allocate([{stock:mill,plans:Array(2).fill(plans(mill,art)[0])}],art),/single/);
  assert.throws(()=>allocate([{stock:mill,plans:[plans(mill,art)[1]]}],art),/original/);
  assert.throws(()=>allocate([null],art), RangeError);
});

test('incompatible stock, impossible jobs and no spare stock do not manufacture a positive result', () => {
  for (const s of [{...mill,material:'Maple'},{...mill,thickness:5},{...mill,jobW:500},
    {...mill,jobH:700},{...mill,jobH:599}]) {
    assert.deepEqual(plans(s,art),[]);
    assert.equal(allocate([offer(s)],art).total,0);
  }
  const flush = {...mill,w:797,h:480};
  const [fixed] = plans(flush,art);
  assert.equal(fixed.cuts,1);
  assert.equal(fixed.capacity,0);
  assert.equal(fixed.strip,null);
  assert.equal(verify(flush,art,fixed).ok,true);
  const result = both({...art,w:1200,h:1200});
  assert.equal(result.total,0);
  assert.equal(result.changes,0);
});

test('edge flush, final kerf, tiny remainder and a panel exactly matching a whole offcut', () => {
  const stock = {...mill,rotate:false};
  const fullStrip = {...art,w:200,h:600};
  const [p] = plans(stock,fullStrip);
  assert.equal(p.capacity,1);
  assert.equal(p.cuts,p.jobCuts);
  assert.equal(verify(stock,fullStrip,p).ok,true);
  // 2*150 + 3 = 303 fits exactly, 304 would need a final trim with room for 3 mm.
  for (const [w,count] of [[302,1],[303,2],[304,1],[305,1],[306,2]]) {
    const s = {...stock,w:800+w};
    const q = {...art,w:150,h:600};
    const [plan] = plans(s,q);
    assert.equal(plan.capacity,count);
    assert.equal(verify(s,q,plan).ok,true);
  }
});

test('offer version, request, rotation, operation and dimensional claims are independently checked', () => {
  const plan = plans(mill,art)[1];
  for (const s of [{...mill,version:2},{...mill,rotate:false},{...mill,kerf:4},{...mill,w:999},
    {...mill,id:'studio'},{...mill,jobH:479}]) assert.equal(verify(s,art,plan).ok,false);
  for (const q of [{...art,h:190},{...art,qty:11},{...art,material:'MDF'},{...art,thickness:9}])
    assert.equal(verify(mill,q,plan).ok,false);
  for (const change of [
    p=>p.jobs.pop(), p=>p.jobs[0].w++, p=>p.jobs[1].x++, p=>p.panels[0].w--,
    p=>p.panels[0].y++, p=>p.panels[2]={...p.panels[0]}, p=>p.panels.push(p.jobs[0]),
    p=>p.capacity++, p=>p.cuts++, p=>p.sequence[0].y--, p=>p.sequence.pop(),
    p=>p.sequence.reverse(), p=>p.sequence[0].axis='z', p=>p.sequence[2].w=0,
    p=>p.sequence[3].h=Infinity, p=>p.spares.pop(), p=>p.strip.x++,
    p=>p.endCuts[0]=0, p=>p.endCuts[3]=NaN, p=>p.version++, p=>p.rotated=false,
    p=>p.id='extra', p=>p.stockId='other', p=>p.binding=null, p=>p.kerf=1
  ]) {
    const damaged=structuredClone(plan);
    change(damaged);
    const result=verify(mill,art,damaged);
    assert.equal(result.ok,false,String(change));
    assert.ok(result.errors[0].length>0);
    assert.throws(()=>allocate([{stock:mill,plans:[plans(mill,art)[0],damaged]}],art), RangeError);
  }
  for (const bad of [null,{},[],NaN,0,'yes']) assert.equal(verify(mill,art,bad).ok,false);
});

test('genuinely unfamiliar sheet and panel dimensions give a checked result from both offcuts', () => {
  const stock = {...studio,id:'newlab',w:1250,h:800,jobW:370,jobH:440,kerf:5,version:77};
  const q = {...art,w:90,h:120,qty:60};
  const p = plans(stock,q);
  for (const item of p) {
    assert.equal(verify(stock,q,item).ok,true);
    assert.ok(item.capacity>12);
    for (const spare of item.spares) {
      assert.ok(item.panels.some(b=>b.x>=spare.x && b.y>=spare.y &&
        b.x+b.w<=spare.x+spare.w && b.y+b.h<=spare.y+spare.h));
    }
  }
});

test('1,000 seeded layouts respect bounds, area, kerf and non-overlap', () => {
  let seed = 20261227, checked = 0;
  const rand = (low,high) => {
    seed = (Math.imul(1664525,seed)+1013904223)>>>0;
    return low + (seed % (high-low+1));
  };
  for (let i=0; i<1000; i++) {
    const w = rand(250,2400), h = rand(250,2400), k = rand(1,8);
    const s = {...mill,w,h,jobW:rand(50,Math.floor((w-2*k)/2)),jobH:rand(50,h-k),
      rotate:!!rand(0,1),kerf:k};
    const q = {...art,w:rand(50,400),h:rand(50,400),qty:rand(1,60)};
    const options = plans(s,q);
    assert.ok(options.length>=1);
    for (const p of options) {
      checked++;
      assert.deepEqual(verify(s,q,p),{ok:true,errors:[]});
      const pieces = [...p.jobs,...p.panels];
      assert.ok(pieces.every(b=>b.x>=0 && b.y>=0 && b.x+b.w<=w && b.y+b.h<=h));
      const area = [...pieces,...p.sequence].reduce((total,b)=>total+b.w*b.h,0);
      assert.ok(area<=w*h);
      for (let m=0;m<pieces.length;m++) for (let n=m+1;n<pieces.length;n++) {
        const a=pieces[m],b=pieces[n];
        assert.ok(a.x+a.w+k<=b.x || b.x+b.w+k<=a.x || a.y+a.h+k<=b.y || b.y+b.h+k<=a.y);
      }
    }
  }
  assert.ok(checked>=1000);
});

test('allocation matches exhaustive quantity, change, cut and pickup priorities', () => {
  // Enumerate all whole-panel acceptances independently of the DP.
  const compare = (a,b) => {
    for (let i=0; i<a.length; i++) if (a[i]!==b[i]) return a[i]-b[i];
    return 0;
  };
  const rows = options => options.flatMap(p =>
    Array.from({length:p.capacity+1},(_,n)=>[
      -n || 0,Number(p.rotated),n ? p.endCuts[n-1] : p.jobCuts,Number(n>0)
    ]));
  for (let i=1; i<=100; i++) {
    const q = {...art,w:70+(i*5)%155,h:80+(i*17)%195,qty:i%20+1};
    const a=offer({...mill,kerf:1+i%5,rotate:i%4!==0},q);
    const b=offer({...studio,kerf:1+(i+2)%6,rotate:i%7!==0},q);
    const selected=allocate([a,b],q);
    const all=rows(a.plans).flatMap(x=>rows(b.plans).map(y=>x.map((v,n)=>v+y[n])));
    const optimum=all.filter(row=>row[0]>=-q.qty).sort(compare)[0];
    assert.deepEqual([-selected.total || 0,selected.changes,selected.cuts,
      selected.allocations.filter(r=>r.count).length],optimum);
  }
});

test('a smaller shop cut budget supports partial acceptance without using extra cuts', () => {
  for (const stock of [mill,studio]) {
    const budget=7;
    const options=plans(stock,art).map(p=>{
      const capacity=p.endCuts.filter(n=>n<=budget).length;
      const cuts=capacity ? p.endCuts[capacity-1] : p.jobCuts;
      return {...p,capacity,cuts,panels:p.panels.slice(0,capacity),
        endCuts:p.endCuts.slice(0,capacity),sequence:p.sequence.slice(0,cuts)};
    });
    const result=allocate([{stock,plans:options}],art);
    assert.equal(result.total,4);
    assert.equal(result.cuts,7);
    assert.equal(result.baseline,3);
  }
});
