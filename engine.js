/* Before the Cut. A deliberately narrow policy interpreter for three portable
   networks. Tools are registered here, never constructed from remote code. */
(() => {
 'use strict';
 const requireIt = (ok,msg)=>{if(!ok) throw new Error(msg)};
 const copy=x=>JSON.parse(JSON.stringify(x));
 const ids=['mill','studio'];
 const label=id=>id==='mill'?'North Mill':'East Studio';
 function checkBrief(q){
   requireIt(q&&Number.isInteger(q.qty)&&q.qty>0&&q.qty<=60,'Enter a quantity from 1 to 60.');
   requireIt([q.w,q.h].every(x=>Number.isInteger(x)&&x>=50&&x<=1200),'Enter whole panel dimensions from 50 to 1,200 mm.');
   requireIt(q.material==='Birch ply'&&[6,9,12].includes(q.thickness),'Choose a supported plywood thickness.');
 }
 function pickAgent(graph,agent){
   requireIt(graph && Array.isArray(graph.tools) && graph.tools.length>0 && graph.tools.length<=32,'Cannot read this agent network.');
   const names=new Set();
   for(const t of graph.tools){
     requireIt(t&&typeof t.name==='string'&&!names.has(t.name)&&!t.class,'Duplicate or unsupported agent definition.');
     names.add(t.name);
   }
   const def=graph.tools.find(t=>t.name===agent);
   requireIt(def&&Array.isArray(def.tools)&&typeof def.instructions==='string'&&def.instructions.trim(),'Missing or invalid agent '+agent+'.');
   return def;
 }
 function authorize(graph,agent,tool){
   const node=pickAgent(graph,agent);
   requireIt(node.tools.includes(tool),'Action outside the '+agent+' policy.');
   if(tool.startsWith('website_'))requireIt(graph.tools.some(t=>t.name===tool&&t.toolbox),'Tool is missing from the graph.');
 }
 function validateSite(site,id){
   const m=site?.manifest, n=site?.network;
   requireIt(Array.isArray(m?.networks)&&m.networks.length===1,'Expected a single published network.');
   const a=m.networks[0];
   requireIt(a.name===id && a.front_man===(id==='school'?'coordinator':id+'_planner'),'Unexpected network or entry agent.');
   requireIt([id+'.network.json','./'+id+'.network.json'].includes(a.hocon),'Unrecognized definition path.');
   requireIt(n?.metadata?.name===id&&n.metadata.front_man===a.front_man,'Network metadata mismatch.');
   globalThis.CutModel?.validate?.(n,a.front_man);
   const front=pickAgent(n,a.front_man);
   if(id==='school'){
     authorize(n,front.name,'verifier');
     authorize(n,front.name,'website_read_request');
     authorize(n,front.name,'website_find_panels');
     authorize(n,'verifier','website_try_size');
     authorize(n,'verifier','website_read_plan');
   }else{
     requireIt(ids.includes(id)&&n.metadata?.stock?.id===id,'Workshop identity mismatch.');
     authorize(n,front.name,'website_offer');
     const p=n.metadata.policy;
     const stockKeys=['id','w','h','jobW','jobH','kerf','rotate','material','thickness','version'];
     requireIt(Object.keys(n.metadata.stock).every(k=>stockKeys.includes(k))&&p&&Object.keys(p).every(k=>['cutBudget','flexMm'].includes(k)),'Unknown workshop data.');
     requireIt(p&&Number.isInteger(p.cutBudget)&&p.cutBudget>=3&&p.cutBudget<=150&&Number.isInteger(p.flexMm)&&p.flexMm>=0&&p.flexMm<=50,'Invalid workshop limits.');
     CutMath.plans(n.metadata.stock,{qty:1,w:100,h:100,material:'Birch ply',thickness:6});
   }
   // Only a small declarative profile is accepted. Remote manifests never set
   // the caller's provider or register code. Other profiles need an adapter.
   for(const tool of n.tools){
     if(tool.toolbox){requireIt(tool.name===tool.toolbox&&tool.name.startsWith('website_'),'Unsupported toolbox.');continue}
     const known=id==='school'?['coordinator','verifier']:[front.name];
     requireIt(known.includes(tool.name),'Unsupported additional agent.');
     for(const ref of pickAgent(n,tool.name).tools){
       requireIt(typeof ref==='string' && (n.tools.some(x=>x.name===ref)||(id==='school'&&/^https?:\/\/.+\/(?:mill|studio)$/.test(ref))),'Unresolved capability.');
     }
   }
   return site;
 }
 function safeURL(raw){
   const u=new URL(raw);
   requireIt((u.protocol==='https:'|| (u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))&&!u.username&&!u.password&&!u.search&&!u.hash,'Only plain HTTPS network URLs or local development URLs are supported.');
   return u;
 }
 function resolve(site,id){
   validateSite(site,'school');
   const value=site.links?.networks?.school?.[id], u=safeURL(value);
   const policy=site.manifest.peer_policy;
   const origins=list=>{
     requireIt(Array.isArray(list),'Missing or invalid origin list.');
     return list.map(value=>{
       const entry=safeURL(value);
       requireIt(entry.pathname==='/','Expected an origin, not a path.');
       return entry.origin;
     });
   };
   requireIt(ids.includes(id)&&u.pathname.endsWith('/'+id)&&policy?.mode==='closed'&&
     origins(site.manifest.allowed_peers).includes(u.origin)&&!origins(policy.deny_origins).includes(u.origin),
     'Workshop not on the approved list.');
   authorize(site.network,'coordinator',u.href);
   return u;
 }
 async function readJSON(url,signal,fetcher){
   signal.throwIfAborted();
   const r=await fetcher(url.href,{signal,mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
   requireIt(r.ok&&!r.redirected,'Public file unavailable ('+r.status+').');
   requireIt(Number(r.headers.get('content-length'))<=131072,'File exceeds 128 KiB.');
   const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
   let size=0,str='';
   try{while(true){const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;
     size+=value.length;requireIt(size<=131072,'File exceeds 128 KiB.');str+=decoder.decode(value,{stream:true})}}
   finally{await reader.cancel().catch(()=>{})}
   return JSON.parse(str+decoder.decode());
 }
 async function loadSite(base,id,{fetcher=fetch,signal}={}){
   const root=safeURL(base);
   requireIt(root.pathname.endsWith('/')&&['school',...ids].includes(id),'Invalid site base.');
   const abort=new AbortController();
   const stop=()=>abort.abort(); if(signal?.aborted)stop();
   signal?.addEventListener('abort',stop,{once:true});
   const timer=setTimeout(stop,6000);
   try{
     const get=name=>readJSON(new URL(name,root),abort.signal,fetcher);
     const manifest=await get('agent-manifest.json');
     const nets=manifest?.networks;
     requireIt(nets?.length===1&&nets[0].name===id&&[id+'.network.json','./'+id+'.network.json'].includes(nets[0].hocon),'Wrong network name or definition path.');
     const network=await get(nets[0].hocon), links=id==='school'?await get('links.json'):undefined;
     return validateSite({manifest,network,links},id);
   }finally{clearTimeout(timer);signal?.removeEventListener('abort',stop)}
 }
 async function loadPeer(school,id,consent,options){
   const u=resolve(school,id);
   requireIt(consent===u.href,'No approval for this exact network.');
   return loadSite(new URL('.',u).href,id,options);
 }
 // Each shop runs its own tool. Bound the offer by its own policy, even
 // when capacity exists. A shorter witness includes only complete cuts.
 function cap(plan,budget){
   const n=plan.endCuts.filter(end=>end<=budget).length;
   if(n===plan.capacity)return plan;
   const cuts=n?plan.endCuts[n-1]:plan.jobCuts;
   return {...plan,capacity:n,panels:plan.panels.slice(0,n),endCuts:plan.endCuts.slice(0,n),cuts,sequence:plan.sequence.slice(0,cuts)};
 }
 function readRevision(current,network){
   const id=current.network.metadata.name;
   validateSite(current,id);
   requireIt(ids.includes(id),'Only workshop revisions are supported.');
   // Import stock and limits alone. No file prompts, routers, links or scripts.
   const draft=copy(current);
   requireIt(network?.metadata?.name===id,'Choose the matching workshop.');
   const {stock,policy}=network.metadata;
   requireIt(stock?.version>current.network.metadata.stock.version,'The file must contain a newer stock revision.');
   requireIt(stock.material==='Birch ply'&&[6,9,12].includes(stock.thickness),'Unsupported material or thickness.');
   draft.network.metadata.stock=copy(stock);
   requireIt(policy&&stock.id===id,'Invalid workshop data.');
   draft.network.metadata.policy=copy(policy);
   validateSite(draft,id);
   requireIt(CutMath.plans(stock,{w:100,h:100,qty:1,material:stock.material,thickness:stock.thickness}).length,'Existing pieces do not fit.');
   return draft;
 }
 function offer(site,id,request,delta=0){
   checkBrief(request);validateSite(site,id);
   const {stock,policy}=site.network.metadata;
   requireIt(Number.isInteger(delta)&&delta>=0&&delta<=policy.flexMm,'This shop cannot revise by that much.');
   const raw=CutMath.plans(stock,request);
   const plans=raw.map(p=>cap(p,policy.cutBudget));
   const count=plans.length?Math.max(...plans.map(x=>x.capacity)):0;
   const reason=stock.thickness!==request.thickness||stock.material!==request.material?'Material mismatch':
     !plans.length?'Existing pieces do not fit':!stock.rotate?'Grain direction locked':
     raw.some((p,i)=>p.capacity>plans[i].capacity)?'Cut limit applied':
     plans.length===1?'No room to turn jobs':!count?'No panel fits':'Rotation allowed';
   return {stock:copy(stock),plans,policy:copy(policy),reason};
 }
 // A flush edge can fit when trimming a slightly shorter panel cannot.
 // Check every allowed millimetre in order, never assuming monotonic yield.
 function smallerProposal(q,offers,total){
   let best=null;
   for(let d=1;d<=50;d++){
     // Reuse only previously admitted snapshots. Material compatibility and
     // room for the commissioned jobs do not depend on the new panel size.
     const eligible=offers.filter(o=>o.plans.length&&o.policy.flexMm>=d);
     if(!eligible.length)break;
     for(const axis of ['h','w']){
       if(q[axis]-d<50)continue;
       const other={...q,[axis]:q[axis]-d};
       const revised=eligible.map(({stock,policy})=>({
         stock,plans:CutMath.plans(stock,other).map(p=>cap(p,policy.cutBudget))
       }));
       // Only replay layouts that could improve coverage or break a tie.
       const upper=revised.reduce((sum,o)=>sum+Math.max(0,...o.plans.map(p=>p.capacity)),0);
       const target=best?.total??total;
       if(upper<target||(upper===target&&best?.delta!==d))continue;
       const trial=CutMath.allocate(revised,other);
       if(trial.total>(best?.total??total)||
          (best?.delta===d&&trial.total===best.total&&trial.cuts<best.cuts)){
         best={request:other,total:trial.total,delta:d,cuts:trial.cuts,
           participants:trial.allocations.filter(x=>x.count).map(x=>x.stock.id)};
       }
     }
     if(best?.total===q.qty)break;
   }
   return best;
 }
 function plan(school,peers,q,{findAlt=true,delta=0}={}){
   checkBrief(q);validateSite(school,'school');
   const events=[],offers=[],blocked=[];
   const emit=(agent,action,detail)=>events.push({agent,action,detail});
   emit('Coordinator','Read request',q.qty+' × '+q.w+' × '+q.h+' mm · '+q.thickness+' mm birch');
   for(const id of ids){
     try{
       resolve(school,id);
       requireIt(peers[id], 'Unavailable or not selected.');
       const o=offer(peers[id],id,q,delta);
       const n=Math.max(0,...o.plans.map(x=>x.capacity));
       emit(label(id),'Evaluate sheet',o.reason+' · up to '+n+' panels · revision '+o.stock.version);
       offers.push(o);
     }catch(e){blocked.push({id,reason:e.message});emit(label(id),'Excluded',e.message)}
   }
   const result=CutMath.allocate(offers,q);
   emit('Verifier','Replay cuts',offers.reduce((n,o)=>n+o.plans.length,0)+' layouts checked · '+result.cuts+' cuts in selected plan');
   emit('Coordinator','Combine offers',result.total+' of '+q.qty+' panels · '+result.changes+' sheets rearranged');
   let alternative=null;
   if(findAlt&&result.missing&&offers.length){
     alternative=smallerProposal(q,offers,result.total);
     emit('Verifier','Check smaller panels',alternative?'Separate proposal · '+alternative.total+' at '+alternative.request.w+' × '+alternative.request.h+' mm · '+alternative.cuts+' cuts. Reduce '+(alternative.request.h!==q.h?'height':'width')+' by '+alternative.delta+' mm. Approval required.':'No better offer within the workshops’ size limits.');
   }
   return {format:'before-the-cut/1',request:copy(q),offers,result,blocked,events,alternative};
 }
 function recheck(doc,sites){
   requireIt(doc?.format==='before-the-cut/1'&&Array.isArray(doc.offers)&&doc.offers.length<=2,'Unrecognized plan.');
   checkBrief(doc.request);
   if(doc.blocked!==undefined){
     const missing=ids.filter(id=>!doc.offers.some(o=>o.stock.id===id));
     requireIt(Array.isArray(doc.blocked)&&doc.blocked.length===missing.length&&
       missing.every(id=>doc.blocked.some(entry=>entry?.id===id)),'Workshop exclusions changed.');
   }
   for(const o of doc.offers){
     const id=o.stock.id; requireIt(ids.includes(id),'Unexpected workshop.');
     const site=sites[id];requireIt(site,'Cannot check an unavailable workshop.');
     const fresh=offer(site,id,doc.request);
     requireIt(JSON.stringify(fresh)===JSON.stringify(o),'Changed or stale offer from '+label(id)+'. Request a fresh plan.');
   }
   const result=CutMath.allocate(doc.offers,doc.request);
   requireIt(JSON.stringify(result)===JSON.stringify(doc.result),'Totals or layouts changed.');
   if(doc.alternative!=null){
     const expected=smallerProposal(doc.request,doc.offers,result.total);
     requireIt(JSON.stringify(expected)===JSON.stringify(doc.alternative),'The proposed size or participating workshops changed.');
   }
   return result;
 }
 // Local question router. Intent matching never invokes a remote model or modifies a job.
 function reply(text,doc,sites,school){
   const t=text.trim().toLowerCase(),r=doc.result,q=doc.request;
   if(t.length>600) return 'Use a question under 600 characters.';
   if(/\b(book|send|purchase|buy|order|pay|change|save|delete|publish)\b/.test(t))return 'I can compare plans. Only you can change the brief or export a proposal. No orders are placed.';
   const clarify='Please specify one comparison. Try “Will 18 panels fit?”, “East Studio alone” or “Try 150 × 199 mm”.';
   // Consume each supported measurement once. Never reuse a dimension as
   // a count or silently ignore extra numbers, unsupported units or ranges.
   let rest=t;
   const take=pattern=>{
     const match=rest.match(pattern);
     if(match)rest=rest.replace(match[0],' ');
     return match;
   };
   const sizes=take(/([+-]?[\d.,]*\d)\s*(?:mm)?\s*(?:[x×]|\bby\b)\s*([+-]?[\d.,]*\d)\s*(?:mm)?/);
   const kerf=take(/([+-]?[\d.,]*\d)\s*mm\s*(?:wide\s*)?(?:kerf|cut|blade)\b/);
   const thickness=take(/([+-]?[\d.,]*\d)\s*mm\s*(?:thick(?:ness)?|(?:birch\s+)?ply(?:wood)?|stock)\b/);
   const reduce=take(/\breduce (?:each panel|both dimensions) by\s*([+-]?[\d.,]*\d)\s*mm\b/);
   const amount=take(/([+-]?[\d.,]*\d)\s+(?:panels?|pieces?|cards?|fit)\b/)||
     take(/\b(?:fit|supply|make|need|want|request for)\s+([+-]?[\d.,]*\d)(?=\s*[?!.]?\s*$)/);
   if(/\d|\b(?:cm|inch|inches|feet|metres?|meters?|mm)\b/.test(rest)||
      /\b(?:versus|vs|either|or|each workshop|each shop|per workshop|per shop)\b/.test(t))return clarify;

   const named=ids.filter(id=>new RegExp('\\b'+id+'\\b').test(t));
   const lock=/\block\b/.test(t);
   const only=/\b(?:alone|only|solely|by itself|on its own)\b/.test(t);
   const exclude=/\b(?:without (?:the )?(?:north |east )?(?:mill|studio)|exclude|excluding|offline|unavailable|declines?)\b/.test(t);
   if((named.length!==1&&(only||exclude))||(exclude&&(only||lock||kerf))||
      (!named.length&&/\b(?:this|that|one|single) (?:workshop|shop|supplier)\b/.test(t))||
      /\b(?:not|except|neither|unlock|don't|do not)\b/.test(t))return clarify;
   // A grain lock or blade change at one shop modifies its offer while
   // retaining the other. "Studio alone" scopes the entire comparison.
   const scope=named.length===1&&(only||(!lock&&!kerf))?
     (exclude?ids.find(id=>id!==named[0]):named[0]):null;
   if(sizes||amount||kerf||thickness||reduce||lock||scope){
     const values=[sizes,amount,kerf,thickness,reduce].flatMap(m=>m?m.slice(1):[]);
     if(values.some(value=>!/^\d+$/.test(value)||+value<1||!Number.isSafeInteger(+value)))
       return 'Use positive whole numbers for measurements and quantities.';
     if(kerf&&+kerf[1]>8)return 'Use a blade width from 1 to 8 mm.';
     if(reduce&&sizes)return 'Choose either a panel size or a reduction.';
     const next={...q},copySites={};
     if(sizes){next.w=+sizes[1];next.h=+sizes[2]}
     if(reduce){next.w-=+reduce[1];next.h-=+reduce[1]}
     if(amount)next.qty=+amount[1];
     if(thickness)next.thickness=+thickness[1];
     try{checkBrief(next)}catch(e){return e.message}
     // Snapshot permissions are the upper bound, even if extra site objects
     // are passed by a caller. No question grants access or performs I/O.
     for(const {stock:{id}} of doc.offers){
       if((scope&&scope!==id)||!sites[id])continue;
       copySites[id]=copy(sites[id]);
       if(named.length&&!named.includes(id))continue;
       const st=copySites[id].network.metadata.stock;
       if(kerf)st.kerf=+kerf[1];
       if(lock)st.rotate=false;
     }
     const trial=plan(school,copySites,next,{findAlt:false});
     const active=trial.offers.map(o=>o.stock.id);
     const missing=(scope?[scope]:named).find(id=>!active.includes(id));
     if(missing)return label(missing)+' is unavailable or not selected. No comparison was made.';
     if(!active.length)return 'No workshop is available. Select a workshop or reset the sample.';
     const b=trial.result,subject=active.map(label).join(' and ')+(active.length===1?' alone':'');
     const changes=[];
     if(reduce)changes.push('Reducing both dimensions by '+reduce[1]+' mm.');
     if(kerf||lock){
       const target=(named.length?named:active).map(label).join(' and ');
       if(kerf)changes.push(target+' with a '+kerf[1]+' mm blade.');
       if(lock)changes.push('Grain locked at '+target+'.');
     }
     if(thickness)changes.push(next.thickness+' mm birch ply.');
     return 'What-if only. '+(changes.length?changes.join(' ')+' ':'')+'With '+subject+', '+b.total+' of '+next.qty+' panels fit at '+next.w+' × '+next.h+' mm, with '+b.missing+' missing. '+b.cuts+' cuts. The current plan is unchanged.';
   }
   if(/smaller|counter|alternative|short|missing/.test(t)&&r.missing){
     const a=doc.alternative;
     return r.missing+' short. '+(a?'The workshops can offer '+a.total+' if you accept '+a.request.w+' × '+a.request.h+' mm. Use the size proposal to change the brief.':'No smaller proposal improved the result within policy. Try another size or check workshop constraints.');
   }
   if(/why|how|more|fit|plan|count|many|check|stock|grain|mill|studio|cuts|offer|panel|result|sheet|kerf|hello|help/.test(t)){
     const findings=r.allocations.map(a=>label(a.stock.id)+' supplies '+a.count+' using '+a.usedCuts+' cuts. '+(a.plan.rotated?'Both existing pieces turn 90°.':a.stock.rotate?'Existing orientation is kept.':'The grain lock prevents rotation.'));
     return r.total+' of '+q.qty+' panels fit, compared with '+r.baseline+' on unchanged layouts. '+findings.join(' ')+(r.missing?' '+r.missing+' still needed.':'')+(doc.blocked.length?' '+doc.blocked.map(b=>label(b.id)+' was excluded.').join(' '):'');
   }
   return 'I can check panel counts, explain cuts or compare a new size. Try “What if we need 18 panels?” or “What about 150 × 190?”';
 }
 globalThis.CutEngine=Object.freeze({ids,label,checkBrief,validateSite,resolve,loadSite,loadPeer,readRevision,offer,plan,recheck,reply,copy});
})();

