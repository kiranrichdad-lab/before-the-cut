(() => {
 'use strict';
 const $=id=>document.getElementById(id),on=(id,t,fn)=>$(id).addEventListener(t,fn),click=(id,fn)=>on(id,'click',fn);
 const set=(id,v)=>$(id).textContent=String(v),hide=(id,b)=>$(id).hidden=b,pressed=(id,b)=>$(id).setAttribute('aria-pressed',String(b));
 const elem=(tag,text='',parent)=>{const el=document.createElement(tag);el.textContent=text;parent?.append(el);return el};
 const {ids,label,plan,copy}=CutEngine;
 const {portable,sample}=JSON.parse($('sample').textContent);
 const web=!portable&&['http:','https:'].includes(location.protocol);
 let school=sample.school,original={},sites={},doc,base=false,flat=false,custom=false,kind='sample',reason={},sources=[],calls=[];
 let run=null,config=null,expired=0,rootError=false,revision=0,loading=false;
 const imported=new Set();
 const defaults={w:150,h:200,qty:12,material:'Birch ply',thickness:6};
 const request=()=>({w:$('width').valueAsNumber,h:$('height').valueAsNumber,qty:$('quantity').valueAsNumber,material:'Birch ply',thickness:+$('thickness').value});
 const size=q=>q.w+' × '+q.h+' mm',plural=(n,label)=>n+' '+label+(n===1?'':'s');
 const fill=q=>{for(const [field,name] of Object.entries({quantity:'qty',width:'w',height:'h',thickness:'thickness'}))$(field).value=q[name]};
 const allocation=id=>doc.result.allocations.find(a=>a.stock.id===id);
 const warning=text=>{set('status',text);hide('status',!text)};
 const snapMs=15*60*1000;
 function cancel(){
   if(run){run.abort();run=null}
   $('ask').disabled=false;$('send').setAttribute('aria-label','Send');
   $('send').innerHTML='<svg aria-hidden="true"><use href="#i-arrow"/></svg>';
 }
 function dirty(){
   const changed=!!doc&&JSON.stringify(request())!==JSON.stringify(doc.request);
   hide('dirty',!changed);
   $('download').disabled=changed||!doc?.result.total||loading;
   $('sourceButton').disabled=$('connect').disabled=loading||changed||rootError;
   $('checks').disabled=changed||loading;
   for(const id of ids){const b=$('review'+id);if(b)b.disabled=changed||loading||!allocation(id)}
   $('applyAlt').disabled=changed||loading;
   if(changed||loading)cancel();
   $('ask').disabled=changed||loading;
   $('send').disabled=changed||loading;
   $('millLock').disabled=changed||loading||imported.has('mill')||!original.mill||!original.mill.network.metadata.stock.rotate||kind==='web';
   $('wideCut').disabled=changed||loading||imported.size>0||!Object.keys(original).length||kind==='web';
   $('workshops').disabled=loading||changed||kind==='web'||Object.keys(original).length!==2;
   $('calculate').disabled=loading;
   for(const el of document.querySelectorAll('.prompts button'))el.disabled=changed||loading;
   return changed;
 }
 function selected(){
   const out=copy(original);
   for(const id of ids){
     if(!out[id])continue;
     const s=out[id].network.metadata.stock;
     if($('millLock').checked&&id==='mill')s.rotate=false;
     if($('wideCut').checked)s.kerf=4;
   }
   return out;
 }
 function drawBoards(target,print=false,moving=false){
   target.replaceChildren();let offset=0;
   for(const id of ids){
     const a=allocation(id),o=doc.offers.find(v=>v.stock.id===id);
     const fig=elem('figure','',target),cap=elem('figcaption','',fig);
     const name=elem('div','',cap);
     elem('b',label(id),name);
     if(a)elem('small',a.stock.w+' × '+a.stock.h+' mm',name);
     const count=a?(base?a.baseCount:a.count):0;
     const change=a&&!base&&a.count!==a.baseCount?a.baseCount+' → ':'';
     elem('span',change+plural(count,'panel'),cap);
     if(!a){
       const msg=elem('div',o?.reason||reason[id]||'No compatible offer',fig);msg.className='unavailable';
       continue;
     }
     const p=base?a.base:a.plan;
     const frame=elem('div','',fig);
     // Only checked integer geometry and fixed identifiers are passed to this renderer.
     frame.innerHTML=CutDrawing.sheet(a,{base,flat:flat||print,offset,moving,scope:print?'print':'main'});
     offset+=count;
     const why=p.rotated?'Jobs turn 90°':!a.stock.rotate?'Grain locked':'Jobs unchanged';
     elem('p',why+' · '+plural(base?a.baseCuts:a.usedCuts,'cut')+' · '+a.stock.kerf+' mm blade',fig);
     if(!print){
       const review=elem('button','Review offer',fig);review.id='review'+id;review.className='review';
       review.setAttribute('aria-label','Review offer from '+label(id));review.setAttribute('aria-controls','offerCard');
       review.addEventListener('click',()=>openOffer(id));
     }
   }
 }
 function describeOffers(parent){
   parent.replaceChildren();
   for(const id of ids){
     const o=doc.offers.find(v=>v.stock.id===id),a=allocation(id);
     const cell=elem('div','',parent);
     elem('b',label(id)+(o?' · revision '+o.stock.version:''),cell);
     if(!a){cell.append(o?.reason||reason[id]||'No compatible offer.');continue}
     const {stock:s,policy}=o;
     const turned=o.plans.find(p=>p.rotated),initial=a.base.capacity;
     cell.append('Original capacity '+initial+'. '+(turned?'Turned capacity '+turned.capacity+'. ':s.rotate?'Both pieces cannot turn together. ':'The workshop forbids rotation. '));
     const strip=a.plan.strip;
     if(strip&&a.count)cell.append('The main spare strip measures '+strip.w+' × '+strip.h+' mm. ');
     cell.append('The proposal assigns '+a.count+' panels and uses '+a.usedCuts+' of '+policy.cutBudget+' allowed cuts. ');
     if(o.reason==='Cut limit applied')cell.append('The cut limit rules out additional panels on at least one layout. ');
     cell.append('Size changes allowed up to '+policy.flexMm+' mm.');
   }
   const r=doc.result;
   elem('p',r.allocations.length?'Each workshop limits its own offer. The coordinator maximises the number supplied, then minimises changes to existing jobs, cuts and pickups, in that order. Capacities are capped at the requested quantity.':'Only approved workshops with compatible material can contribute.',parent);
 }
 function render(moving=false){
   const r=doc.result,q=doc.request,n=base?r.baseline:r.total,d=r.total-r.baseline;
   set('total',n);set('need','/ '+q.qty);
   set('beforeCount',r.baseline);set('afterCount',r.total);
   set('sourceState',kind==='sample'?(web?'Connect workshops':'Choose workshops'):
       Object.keys(sites).length+' of 2 '+(kind==='web'?'published':'selected')+' · Change');
   if(imported.size)set('sourceState',plural(imported.size,'workshop file')+' · Change');
   const checked=doc.offers.reduce((sum,x)=>sum+x.plans.length,0);
   set('checksState',checked?plural(checked,'layout')+' checked':'See exclusions');
   $('total').closest('.readout').classList.toggle('short',n<q.qty);
   set('resultLabel',n===q.qty?'All panels fit':plural(q.qty-n,'panel')+' short');
   set('gain',base?'Unchanged layout · '+r.baseCuts+' cuts':d?plural(d,'extra panel')+' from the same stock':'Same yield as original');
   pressed('before',base);pressed('after',!base);pressed('flat',flat);set('flatLabel',flat?'Angled view':'Top view');
   drawBoards($('boards'),false,moving);describeOffers($('reasons'));
   const jobs=r.allocations.length*2;
   set('protected',jobs?plural(jobs,'existing piece')+' preserved'+(base||!r.changes?'':' · '+plural(r.changes,'sheet')+' rearranged'):'No compatible sheets');
   const extra=r.cuts-r.baseCuts;
   set('effort',jobs?base?r.baseCuts+' cuts in the original plan. Compare the proposed layout.':r.cuts+' cuts total'+(extra?' · '+Math.abs(extra)+(extra>0?' more':' fewer')+' than the original':'')+' · '+size(q):doc.blocked.length?'Check workshop permissions or reset the sample.':'Check the material and workshop dimensions.');
   $('replay').disabled=!jobs;
   hide('counter',!doc.alternative||base);
   if(doc.alternative){
     const alt=doc.alternative,axis=alt.request.h!==q.h?'height':'width';
     set('counterText','Reduce '+axis+' by '+alt.delta+' mm for '+alt.total+' of '+q.qty+' panels in '+alt.cuts+' cuts. Your request stays unchanged until you accept.');
     set('applyAlt','Use '+size(doc.alternative.request));
   }
   let msg=doc.blocked.map(b=>label(b.id)+' excluded. '+(reason[b.id]||'Workshop unavailable.')).join(' ');
   if(rootError)msg='Published school network could not be validated. Only the embedded local sample is available. '+msg;
   warning(msg);
   const local=kind==='sample';
   set('source',(local?(imported.size?'Workshop file'+(imported.size>1?'s':''):custom?'Custom sample':'Sample workshops'):kind==='web'?'Published networks':'Embedded networks')+' · Simulated stock');
   set('networkNote',imported.size?Array.from(imported,id=>label(id)+' · file revision '+original[id].network.metadata.stock.version).join(' / ')+'. Connecting replaces local files.':local?(web?'Embedded definitions. Load public copies to compare current offers.':'Offline sample. Choose which embedded networks to include.'):
     Object.keys(sites).length+' of 2 workshops selected and available. '+(kind==='web'?'Reload to get fresh offers.':'No network requests.'));
   set('connect',local?(web?'Connect workshops':'Choose workshops'):(web?'Reload workshops':'Choose workshops'));
   set('constraintNote',imported.size?'Imported limits are fixed. Reset to restore samples.':kind==='web'?'Reset to edit the sample. Published policies are read-only.':'Changes only affect this simulation.');
   dirty();
 }
 function installPlan(next,result){
   cancel();revision++;sites=next;doc=result;base=false;calls=[];
   $('conversation').replaceChildren();hide('proofCard',true);
   render();
 }
 function compute(q=request()){if(loading)return;
   try{
     CutEngine.checkBrief(q);
     const next=selected(),result=plan(school,next,q);
     installPlan(next,result);
   }catch(e){warning('Cannot plan. '+e.message);$('download').disabled=true}
 }
 function reset(){
   disconnect();revision++;loading=false;
   fill(defaults);imported.clear();custom=false;kind='sample';reason={};sources=[];base=false;flat=false;expired=0;
   $('millLock').checked=$('wideCut').checked=false;
   original={mill:copy(sample.mill),studio:copy(sample.studio)};
   $('ask').value='';compute();
 }
 // Keep keyboard and visual order aligned when the results lead on phones.
 const narrow=window.matchMedia?.('(max-width:790px)');
 function align(){
   if(!narrow)return;
   const box=$('workspace'),first=narrow.matches?'stage':'requestCard';
   if(box.firstElementChild!==$(first))box.insertBefore($(first),box.firstElementChild);
   if(narrow.matches)box.insertBefore($('agentChat'),$('networkCard'));
   else box.insertBefore($('networkCard'),$('agentChat'));
 }
 function showStage(){if(narrow?.matches){$('stage').focus({preventScroll:true});$('stage').scrollIntoView({block:'start'})}}
 narrow?.addEventListener('change',align);align();
 click('editBrief',()=>{$('quantity').focus({preventScroll:true});$('requestCard').scrollIntoView({block:'start'})});
 on('brief','input',dirty);
 on('brief','submit',e=>{e.preventDefault();compute();if(!dirty())showStage()});
 for(const [id,step] of [['less',-1],['more',1]])click(id,()=>{
   $('quantity').value=Math.max(1,Math.min(60,(+$('quantity').value||1)+step));dirty();
 });
 click('reset',reset);
 for(const id of ['millLock','wideCut'])on(id,'change',()=>compute());
 click('applyAlt',()=>{
   if(!doc.alternative||dirty())return;
   // Replaying the quote as a fresh request (delta = 0) could silently
   // re-admit a shop that declined the size change. Validate before committing.
   try{
     if(loading||expired&&Date.now()>expired)throw Error('Reload the workshop definitions first.');
     CutEngine.recheck(doc,sites);
     const alt=doc.alternative,q=alt.request,next=selected();
     const excluded=ids.filter(id=>next[id]&&next[id].network.metadata.policy.flexMm<alt.delta);
     for(const id of excluded)delete next[id];
     const accepted=plan(school,next,q,{delta:alt.delta,findAlt:false});
     const assigned=accepted.result.allocations.filter(a=>a.count).map(a=>a.stock.id);
     if(accepted.result.total!==alt.total||accepted.result.cuts!==alt.cuts||
        JSON.stringify(assigned)!==JSON.stringify(alt.participants))throw Error('Workshop terms changed. Recalculate the request.');
     CutEngine.recheck(accepted,next);
     for(const id of excluded){
       delete original[id];imported.delete(id);
       reason[id]='The change exceeds this workshop’s size limit. Reset or reconnect to start over.';
       accepted.blocked.find(b=>b.id===id).reason=reason[id];
       accepted.events.find(e=>e.agent===label(id)&&e.action==='Excluded').detail=reason[id];
     }
     accepted.events.unshift({agent:'School',action:'Accepted new dimensions',detail:size(q)+' · '+assigned.map(label).join(' and ')});
     fill(q);installPlan(next,accepted);showStage();
   }catch(e){warning('Cannot accept this proposal. '+e.message)}

 });
 click('flat',()=>{flat=!flat;render()});
 for(const id of ['before','after'])click(id,()=>{const next=id==='before';if(next!==base){base=next;render(true)}});
 for(const button of document.querySelectorAll('dialog .close'))button.addEventListener('click',()=>button.closest('dialog').close());
 click('about',()=>$('guide').showModal());
 function audit(){
   $('events').replaceChildren();
   describeOffers($('auditData'));
   set('auditInfo','The layout uses local rules and verified geometry. '+(imported.size?'Imported limits apply to '+Array.from(imported,label).join(' and ')+'. Verify the sender separately.':kind==='web'?'Workshop files were loaded with permission.':'The workshop definitions are bundled.')+' Model activity appears only after a model question.');
   for(const ev of [...sources,...doc.events,...calls]){
     const li=elem('li','',$('events'));elem('b',ev.agent+' · '+ev.action,li);elem('small',ev.detail,li);
   }
   $('audit').showModal();
 }
 click('activity',audit);click('trace',audit);click('checks',audit);click('inspectProof',audit);
 let inspecting=null;
 function openOffer(id){
   if(dirty()||loading)return;
   try{
     const r=verified(),o=doc.offers.find(f=>f.stock.id===id),a=r.allocations.find(f=>f.stock.id===id);
     if(!a||!o)throw Error('No current offer from this workshop.');
     inspecting=id;
     const q=doc.request,capacity=Math.max(...o.plans.map(p=>p.capacity));
     set('offerSource',(imported.has(id)?'Workshop file':kind==='web'?'Published':'Local')+' · Revision '+o.stock.version+' · Simulated');
     set('offerTitle',label(id)+' can supply up to '+capacity);
     set('offerBrief',q.qty+' requested at '+size(q)+'. Only this workshop is included in the comparison.');
     const target=$('offerBars');target.replaceChildren();
     for(const p of o.plans){
       const row=elem('div','',target),name=p.rotated?'Jobs turned 90°':'Original position';
       elem('span',name,row);elem('b',plural(p.capacity,'panel'),row);
       const bar=elem('meter','',row);bar.min=0;bar.max=Math.max(q.qty,capacity);bar.value=p.capacity;
       bar.setAttribute('aria-label',name+' capacity');
     }
     set('offerRule',o.reason+'. '+o.stock.kerf+' mm blade · '+o.policy.cutBudget+' cuts allowed · up to '+o.policy.flexMm+' mm size flexibility.');
     set('offerAssigned','Proposed assignment · '+plural(a.count,'panel')+' in '+plural(a.usedCuts,'cut'));
     set('offerReview','The coordinator combines checked offers and avoids unnecessary changes. No stock is reserved.');
     const available=config&&!run&&!rootError;
     set('consult',available?'Ask '+label(id):'Model settings');
     set('consultNote',available?'The model chooses a focus. Figures come from the checked offer. Send this request through '+new URL(config.url).hostname+'. '+(config.url===CutModel.localRouter?'Local model.':'Provider charges may apply.'):'Local calculation. Connect a model to request a separate explanation.');
     $('consult').disabled=!!run||rootError;
     $('offerCard').showModal();
   }catch(e){warning(e.message)}
 }
 click('inspectOffer',()=>{$('offerCard').close();audit()});
 click('consult',()=>{
   $('offerCard').close();
   if(!config){openSettings();return}
   if(!sites[inspecting]||run||dirty())return;
   const q=doc.request;
   $('ask').focus();
   ask('Ask '+label(inspecting)+' alone about the current request of '+q.qty+' panels at '+size(q)+'. Compare original and revised capacities briefly. No other workshop.',inspecting);
 });
 // Only the school files are loaded at boot. A visitor must pick destinations
 // for every new read of published peer definitions. No credentials are used.
 let ready=Promise.resolve();
 function choose(){
   if(dirty()||loading)return;
   $('peerList').replaceChildren();
   set('connectionInfo',web?'Read the selected manifests and networks once. Each host sees a web request including your IP. No chat, dimensions or API key are sent to workshops.':'Choose from the definitions already in this file. This action stays offline.');
   set('payload','Evaluated in this browser · '+doc.request.qty+' panels at '+size(doc.request)+' · '+doc.request.thickness+' mm birch. You can compare new sizes locally.');
   for(const id of ids){
     const el=elem('label','',$('peerList')),box=elem('input','',el);
     box.type='checkbox';box.id='permit'+id;box.checked=true;
     el.append(' '+label(id));
     try{
       const network=CutEngine.resolve(school,id).href;
       box.value=network;elem('small',web?network:'Embedded · '+id+'.network.json',el);
     }catch{box.checked=false;box.disabled=true;elem('small','Blocked by site policy',el)}
   }
   $('consent').showModal();
 }
 for(const trigger of ['connect','sourceButton'])click(trigger,async()=>{await ready;if(!rootError)choose()});
 async function connect(allow){
   if(loading)return;
   const permits=ids.map(id=>{const box=$('permit'+id);return allow&&box.checked&&!box.disabled?box.value:null});
   $('consent').close();cancel();
   const ticket=++revision;loading=true;dirty();
   warning('Checking selected workshop definitions…');
   const results=await Promise.all(ids.map(async(id,i)=>{
     if(!permits[i])return {id,reason:'Permission declined.'};
     try{
       const site=web?await CutEngine.loadPeer(school,id,permits[i]):copy(sample[id]);
       CutModel.validate(site.network,id+'_planner');
       return {id,site};
     }catch{return {id,reason:'Could not load or validate this workshop.'}}
   }));
   if(ticket!==revision)return;
   loading=false;imported.clear();kind=web?'web':'embedded';sources=[];reason={};original={};
   for(const {id,site,reason:why} of results){
     if(site)original[id]=site;else reason[id]=why;
     sources.push({agent:label(id),action:site?(web?'Definition read':'Embedded definition'):'No offer',detail:why||(web?CutEngine.resolve(school,id).href:'Local file · no web request')});
   }
   expired=web?Date.now()+snapMs:0;custom=false;
   $('millLock').checked=$('wideCut').checked=false;
   compute(doc.request);showStage();
 }
 click('allow',()=>connect(true));click('deny',()=>connect(false));

 // Explicit, local edits. Public definitions cannot be overwritten here.
 const fields=[
   ['w','Sheet width',250,2400],['h','Sheet height',250,2400],['jobW','Piece width',50,2400],['jobH','Piece height',50,2400],
   ['thickness','Thickness',6,12],['kerf','Blade width',1,8],['cutBudget','Maximum cuts',3,150],['flexMm','Size flexibility',0,50]
 ];
 let draftVersion=0,importTicket=0,reviewing=null,readingPolicy=false;
 function importBusy(busy){
   readingPolicy=busy;$('applyRevision').disabled=busy;$('definition').disabled=busy;
 }
 function loadFields(source=null){
   const id=$('shop').value,stock=original[id].network.metadata.stock;
   const meta=(source||original[id]).network.metadata;
   importTicket++;importBusy(false);reviewing=source;
   const locked=!!source||imported.has(id);
   const requireNew=locked&&!source;
   $('applyRevision').disabled=$('definition').disabled=requireNew;
   $('rotate').disabled=locked;
   hide('comparePolicy',!source);
   draftVersion=source?meta.stock.version:stock.version+1;
   $('policyFile').value='';
   set('policyNote',requireNew?'File revision '+stock.version+' is active. Load a newer file for this role or reset the sample.':
     (source?'File preview · ':'')+'Revision '+stock.version+' → '+draftVersion+'. No changes until you apply.');
   if(source){
     const card=$('comparePolicy'),next={...original,[id]:source};
     const preview=plan(school,next,doc.request,{findAlt:false}).result;
     const a=preview.allocations.find(x=>x.stock.id===id);
     card.replaceChildren();
     elem('b',doc.result.total+' → '+preview.total+' of '+doc.request.qty+' panels · '+preview.cuts+' cuts',card);
     elem('div',label(id)+' would supply '+plural(a?.count||0,'panel')+'. '+(meta.stock.rotate?'Rotation permitted.':'Grain direction locked.')+' Both sample switches reset on approval.',card);
   }
   $('shopFields').replaceChildren();
   for(const [key,title,min,max] of fields){
     const line=elem('label',title+(key==='cutBudget'?'':' (mm)'),$('shopFields'));
     const input=elem('input','',line);
     Object.assign(input,{id:'edit'+key,type:'number',min,max,step:key==='thickness'?3:1,required:true,disabled:locked,value:meta.stock[key]??meta.policy[key]});
   }
   $('rotate').checked=meta.stock.rotate;set('editError','');
 }
 on('shop','change',()=>loadFields());
 on('editor','close',()=>{importTicket++});
 on('policyFile','change',async()=>{
   const file=$('policyFile').files?.[0];if(!file)return;
   const id=$('shop').value,ticket=++importTicket;
   importBusy(true);hide('comparePolicy',true);set('policyNote','Reading file locally…');
   try{
     if(!file.size||file.size>131072)throw Error('Choose a JSON file up to 128 KiB.');
     let data;
     try{data=JSON.parse(await file.text())}catch{throw Error('Could not read a valid JSON file.')}
     if(ticket!==importTicket)return;
     const next=CutEngine.readRevision(original[id],data);
     loadFields(next);
   }catch(e){if(ticket===importTicket){loadFields();set('editError',e.message)}}
 });
 click('workshops',()=>{loadFields();$('editor').showModal()});
 function revisionDraft(){
   if(readingPolicy)throw Error('Wait for the workshop file to finish loading.');
   if(reviewing){
     const id=$('shop').value;
     return {id,next:CutEngine.readRevision(original[id],reviewing.network)};
   }
   if(imported.has($('shop').value))throw Error('Load a newer workshop file or reset the sample.');
   const id=$('shop').value,next=copy(original[id]),m=next.network.metadata;
   for(const [key] of fields)(Object.hasOwn(m.stock,key)?m.stock:m.policy)[key]=$('edit'+key).valueAsNumber;
   m.stock.rotate=$('rotate').checked;m.stock.version=draftVersion;
   CutEngine.validateSite(next,id);
   if(!CutMath.plans(m.stock,{...defaults,thickness:m.stock.thickness}).length)throw Error('The two existing pieces need to fit side by side, including the blade width.');
   return {id,next};
 }
 on('editForm','submit',e=>{
   e.preventDefault();
   try{
     const {id,next}=revisionDraft(),old=doc;
     if(reviewing)imported.add(id);
     original[id]=next;custom=true;kind='sample';
     $('millLock').checked=$('wideCut').checked=false;
     compute();
     if(reviewing)doc.events.unshift({agent:label(id),action:'Workshop file applied',detail:'Revision '+next.network.metadata.stock.version+' · stock and limits only. File origin unverified.'});
     try{CutEngine.recheck(old,sites)}
     catch{
       doc.events.unshift({agent:'Verifier',action:'Rejected stale plan',detail:label(id)+' now has revision '+next.network.metadata.stock.version+'.'});
       warning('Old plan rejected. '+label(id)+' changed its offer. Showing the recalculated plan with both test switches reset.');
     }
     $('editor').close();showStage();
   }catch(e){set('editError',e.message)}
 });
 click('definition',()=>{
   if(!$('editForm').reportValidity())return;
   try{const {id,next}=revisionDraft();download(id+'.network.json',next.network)}
   catch(e){set('editError',e.message)}
 });
 function download(filename,data){
   const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}));
   const anchor=elem('a');anchor.href=url;anchor.download=filename;
   document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
 }
 function verified(){
   if(dirty()||loading)throw Error('Calculate a plan for this request first.');
   if(expired&&Date.now()>expired)throw Error('This snapshot has expired. Reload workshop definitions before exporting.');
   const checked=CutEngine.recheck(doc,sites);
   let replayed=0;
   for(const offer of doc.offers)for(const layout of offer.plans){
     const result=CutMCP.checkLayout(offer.stock,doc.request,layout);
     if(!result.ok)throw Error('Layout replay failed. '+result.errors.join(' '));
     replayed++;
   }
   set('localCheck',replayed+' layouts passed local MCP replay. No external service contacted.');
   return checked;
 }
 function summary(target){
   target.replaceChildren();
   const r=doc.result,q=doc.request;
   elem('b',r.total+' of '+q.qty+' panels · '+size(q)+' · '+q.thickness+' mm birch',target);
   elem('p',r.cuts+' cuts for '+r.total+' panels, compared with '+r.baseCuts+' cuts for '+r.baseline+' originally.',target);
   for(const a of r.allocations){
     const s=a.stock;
     elem('p',label(s.id)+(imported.has(s.id)?' · workshop file':'')+' · rev '+s.version+' · '+s.w+' × '+s.h+' mm · '+plural(a.count,'panel')+' · '+plural(a.usedCuts,'cut')+' · '+s.kerf+' mm blade · '+(a.plan.rotated?'turn both jobs 90°':'keep both jobs as placed'),target);
   }
   if(r.missing)elem('p',plural(r.missing,'panel')+' still needed.',target);
   if(expired)elem('p','Snapshot valid for export until '+new Date(expired).toLocaleTimeString()+'. No live stock guarantee.',target);
 }
 click('download',()=>{
   try{
     verified();base=false;render();summary($('saveDetails'));set('saveError','');
     $('handoff').showModal();
   }catch(e){warning(e.message)}
 });
 click('json',()=>{
   try{
     verified();
     download('before-the-cut-'+doc.request.w+'x'+doc.request.h+'.json',{...doc,simulation:true,source:imported.size?'workshop-files':kind,importedRoles:[...imported],exportedAt:new Date().toISOString(),validUntil:expired?new Date(expired).toISOString():null});
   }catch(e){set('saveError',e.message)}
 });
 click('print',()=>{
   try{
     verified();
     const print=$('printable');print.replaceChildren();
     elem('h1','School art panels · Before the Cut',print);
     const s=elem('div','',print);summary(s);
     const target=elem('div','',print);drawBoards(target,true);
     elem('p','Simulated stock. Workshop review required. For planning only. Illustrations are scaled individually.',print);
     $('handoff').close();window.print();
   }catch(e){set('saveError',e.message)}
 });
 // Replay the actual guillotine sequence, never intermediate geometry guesses.
 let timer=null,replayId='mill';
 function pause(){clearInterval(timer);timer=null;set('play','Play')}
 function frame(index){
   const a=allocation(replayId),p=base?a.base:a.plan,limit=base?a.baseCuts:a.usedCuts;
   index=Math.max(0,Math.min(index,limit));
   const cut=p.sequence[index-1];
   $('scrub').max=limit;$('scrub').value=index;
   $('frame').innerHTML=CutDrawing.sheet(a,{base,flat:true,scope:'player',step:index,offset:replayId==='studio'?(base?allocation('mill')?.baseCount:allocation('mill')?.count)||0:0});
   set('cutText',index?'Cut '+index+' of '+limit+' · '+(cut.axis==='x'?'vertical at x = '+cut.x:'horizontal at y = '+cut.y)+' mm · '+p.kerf+' mm blade':'Uncut sheet · '+limit+' planned cuts');
   $('previous').disabled=!index;$('next').disabled=index===limit;
   if(index===limit)pause();
 }
 function focusSheet(id){
   pause();replayId=id;
   for(const name of ids){
     const b=name==='mill'?'stepMill':'stepStudio';pressed(b,id===name);$(b).disabled=!allocation(name);
   }
   frame(0);
 }
 click('replay',()=>{
   set('replayType',(base?'Original':'Proposed')+' · '+size(doc.request));
   focusSheet(doc.result.allocations[0].stock.id);$('player').showModal();
 });
 on('player','close',pause);click('stepMill',()=>focusSheet('mill'));click('stepStudio',()=>focusSheet('studio'));
 on('scrub','input',()=>{pause();frame(+$('scrub').value)});
 click('next',()=>{pause();frame(+$('scrub').value+1)});
 click('previous',()=>{pause();frame(+$('scrub').value-1)});
 click('play',()=>{
   if(timer)return pause();
   if(+$('scrub').value===+$('scrub').max)frame(0);
   set('play','Pause');timer=setInterval(()=>frame(+$('scrub').value+1),780);
 });
 // Keys exist only in the router configuration in this closure. Questions
 // cannot change the plan, select a router or authorize a workshop fetch.
 CutModel.routers.forEach((url,i)=>{
   const item=elem('option',['OpenAI','OpenRouter','Otari','Otari EU','Local llama.cpp'][i]+' · '+new URL(url).hostname,$('router'));item.value=url;
 });
 function modelStatus(){
   $('settings').classList.toggle('configured',!!config);
   set('mode',config?(config.url===CutModel.localRouter?'Local model':'Model configured'):'Model settings');
   set('chatNote',config?.url&&config.url===CutModel.localRouter?'Local model · Questions go to the server on this computer. Check answers against the drawing.':config?'Questions go to '+new URL(config.url).hostname+'. Provider charges may apply. Check answers against the drawing.':'Local rules · Ask about counts, size, blade width or grain. No model connected.');
 }
 function syncProvider(){
   const open=!!$('provider').open;
   $('settings').setAttribute('aria-expanded',String(open));
   if(!open)$('key').value='';
   hide('clear',!config);
 }
 function closeProvider(){
   $('provider').open=false;syncProvider();
 }
 let draftRouter=CutModel.routers[0];
 const originalProviderCopy=$('providerInfo').textContent,originalLead=$('providerLead').textContent;
 function providerFields(){
   const local=draftRouter===CutModel.localRouter;
   $('key').disabled=local;$('key').required=!local;hide('keyLabel',local);
   set('providerLead',local?'Connect to the model server running this local site on your computer. No API key is needed.':originalLead);
   set('providerInfo',local?'The server receives your question, agent instructions and checked results. Only run a trusted server.':originalProviderCopy);
 }
 function openSettings(){
   draftRouter=config?.url||CutModel.routers[0];
   $('router').value=draftRouter;$('model').value=config?.model||'gpt-5.4-mini';
   set('configError','');$('key').value='';$('provider').open=true;
   syncProvider();providerFields();$(draftRouter===CutModel.localRouter?'router':'key').focus();
 }
 click('settings',openSettings);
 on('provider','toggle',syncProvider);
 on('provider','keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();closeProvider();$('settings').focus()}
 });
 on('router','change',()=>{
   // Form fillers can dispatch a change when the chosen endpoint is unchanged.
   const next=$('router').value;
   if(next===draftRouter)return;
   $('key').value='';
   draftRouter=next;providerFields();
   $('model').value=next===CutModel.localRouter?'qwen3-1.7b':next===CutModel.routers[0]?'gpt-5.4-mini':next===CutModel.routers[1]?'openai/gpt-5.4-mini':'alibaba/qwen3.8-flash';
 });
 on('setProvider','submit',e=>{
   e.preventDefault();
   try{
     if(rootError)throw Error('Reload the page to validate the published school network first.');
     const draft={url:$('router').value,model:$('model').value.trim(),key:$('key').value.trim()};
     CutModel.validateConfig(draft);
     cancel();config=draft;closeProvider();modelStatus();$('ask').focus();
   }catch(e){set('configError',e.message)}
 });
 function disconnect(){cancel();config=null;closeProvider();modelStatus()}
 click('clear',()=>{disconnect();$('ask').focus()});
 window.addEventListener('pagehide',()=>{disconnect();pause()});
 function notice(author,what){
   const box=$('conversation'),line=elem('p','',box);elem('b',author,line);const txt=elem('span',what,line);
   if(box.children.length>10)box.firstElementChild.remove();box.scrollTop=box.scrollHeight;return txt;
 }
 async function ask(question,consult){
   if(run){cancel();notice('Coordinator','Stopped.');return}
   if(!question||dirty()||loading)return;
   $('ask').value='';
   if((config?.key&&question.includes(config.key))||/(?:sk-|otk_)[a-z0-9_-]{8,}/i.test(question)){
     notice('Privacy check','Keep credentials out of questions.');return;
   }
   if(expired&&Date.now()>expired){notice('Verifier','Reload the workshop definitions to refresh this plan.');return}
   notice('You',question);hide('proofCard',true);
   calls=[];
   if(!config){
     try{
       CutEngine.recheck(doc,sites);
       const answer=CutEngine.reply(question,doc,sites,school);
       notice('Local coordinator',answer);
       calls.push({agent:'Local coordinator',action:'Read-only question',detail:answer});
     }catch(e){notice('Local coordinator',e.message)}
     return;
   }
   const ctl=run=new AbortController(),current=revision;
   const pending=notice(consult?'Workshop review · Checked facts':'Model · advisory','Reading the request…');
   $('ask').disabled=true;$('send').setAttribute('aria-label','Stop');set('send','■');
   try{
     await ready;
     if(rootError)throw Error('Published network unavailable. Use local mode.');
     if(ctl.signal.aborted)return;
     const answer=await CutModel.run({...CutActions.create({school,sites,doc}),request:question,config,consult,signal:ctl.signal,onEvent:e=>{
       if(revision!==current||ctl.signal.aborted)return;
       if(e.type==='delegate'&&e.status==='ok'&&e.evidence&&ids.includes(e.evidence.id)){
         const {id,baseline,total,qty,revision:rev}=e.evidence;
         set('proofTitle',label(id)+' · Checked offer · Revision '+rev);
         set('proofValue',baseline+' originally → '+total+' of '+qty+' possible from this shop alone. The plan is unchanged.');
         hide('proofCard',false);
       }
       calls.push({agent:e.agent,action:e.type==='focus'?'Model focus':e.tool||e.type,detail:e.type==='focus'?e.tool:e.status});
       if(e.type==='focus'&&e.agent==='coordinator'&&e.status==='ok'&&!$('proofCard').hidden){
         const focus={CUTS:'cut effort',COVERAGE:'coverage',LAYOUT:'layout'};
         set('proofValue',$('proofValue').textContent+' Model focus · '+focus[e.tool]+'.');
       }
       if(e.status==='start'){
         const step=ids.includes(e.tool)?'Asking '+label(e.tool):e.tool==='website_offer'?'Checking the workshop offer':
          e.tool==='website_read_plan'?'Replaying the layout':e.tool==='website_try_size'?'Checking a different size':e.tool==='website_read_request'?'Checking the request':e.tool==='website_find_panels'?'Comparing offers':
          e.agent==='coordinator'?'Coordinator is reviewing the request':'Reviewing workshop constraints';
         pending.textContent=step+'…';
       }
     }});
     if(revision===current&&!ctl.signal.aborted)pending.textContent=answer||'No text returned. Check agent activity.';
   }catch(e){pending.textContent=ctl.signal.aborted?'Stopped.':e.message}
   finally{if(ctl===run)cancel();$('conversation').scrollTop=$('conversation').scrollHeight}
 }
 on('question','submit',e=>{e.preventDefault();ask($('ask').value.trim())});
 for(const b of document.querySelectorAll('.prompts button'))b.addEventListener('click',()=>{
   if(config){$('ask').value=b.textContent;$('ask').focus()}else ask(b.textContent);
 });
 reset();
 if(web)ready=CutEngine.loadSite(new URL('.',location.href).href,'school').then(site=>{
   // Never let a new file silently swap a destination already approved by a user.
   for(const id of ids)CutEngine.resolve(site,id);
   school=site;if(!run)compute(doc.request);
 }).catch(()=>{rootError=true;disconnect();render()});
})();

