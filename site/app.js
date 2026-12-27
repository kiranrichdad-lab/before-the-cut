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
   $('connect').disabled=loading||changed||rootError;
   $('applyAlt').disabled=changed||loading;
   if(changed||loading)cancel();
   $('ask').disabled=changed||loading;
   $('send').disabled=changed||loading;
   $('millLock').disabled=changed||loading||!original.mill||!original.mill.network.metadata.stock.rotate||kind==='web';
   $('wideCut').disabled=changed||loading||!Object.keys(original).length||kind==='web';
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
     elem('b',label(id),cap);
     const count=a?(base?a.baseCount:a.count):0;
     elem('span',plural(count,'panel'),cap);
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
   $('total').closest('.readout').classList.toggle('short',n<q.qty);
   set('resultLabel',n===q.qty?'All panels fit':plural(q.qty-n,'panel')+' short');
   set('gain',base?'Unchanged layout · '+r.baseCuts+' cuts':d?d+' more than the original '+r.baseline:'Same yield as original');
   pressed('before',base);pressed('after',!base);pressed('flat',flat);set('flatLabel',flat?'Angled view':'Top view');
   drawBoards($('boards'),false,moving);describeOffers($('reasons'));
   const jobs=r.allocations.length*2;
   set('protected',jobs?plural(jobs,'existing piece')+' preserved'+(base||!r.changes?'':' · '+plural(r.changes,'sheet')+' rearranged'):'No compatible sheets');
   const extra=r.cuts-r.baseCuts;
   set('effort',jobs?base?r.baseCuts+' cuts in the original plan. Compare the proposed layout.':r.cuts+' cuts total'+(extra?' · '+Math.abs(extra)+(extra>0?' more':' fewer')+' than the original':'')+' · '+size(q):doc.blocked.length?'Check workshop permissions or reset the sample.':'Check the material and workshop dimensions.');
   $('replay').disabled=!jobs;
   hide('counter',!doc.alternative||base);
   if(doc.alternative){
     set('counterText',doc.alternative.total+' fit at a smaller size. Accept to recalculate a new request.');
     set('applyAlt','Use '+size(doc.alternative.request));
   }
   let msg=doc.blocked.map(b=>label(b.id)+' excluded. '+(reason[b.id]||'Workshop unavailable.')).join(' ');
   if(rootError)msg='Published school network could not be validated. Only the embedded local sample is available. '+msg;
   warning(msg);
   const local=kind==='sample';
   set('source',(local?(custom?'Custom sample':'Sample workshops'):kind==='web'?'Published networks':'Embedded networks')+' · Simulated stock');
   set('networkNote',local?(web?'Embedded definitions. Load public copies to compare current offers.':'Offline sample. Choose which embedded networks to include.'):
     Object.keys(sites).length+' of 2 workshops selected and available. '+(kind==='web'?'Reload to get fresh offers.':'No network requests.'));
   set('connect',local?(web?'Connect workshops':'Choose workshops'):(web?'Reload workshops':'Choose workshops'));
   set('constraintNote',kind==='web'?'Reset to edit the sample. Published policies are read-only.':'Changes only affect this simulation.');
   dirty();
 }
 function compute(q=request()){if(loading)return;
   try{
     CutEngine.checkBrief(q);
     const next=selected(),result=plan(school,next,q);
     cancel();revision++;sites=next;doc=result;base=false;calls=[];
     $('conversation').replaceChildren();
     render();
   }catch(e){warning('Cannot plan. '+e.message);$('download').disabled=true}
 }
 function reset(){
   disconnect();revision++;loading=false;
   fill(defaults);custom=false;kind='sample';reason={};sources=[];base=false;flat=false;expired=0;
   $('millLock').checked=$('wideCut').checked=false;
   original={mill:copy(sample.mill),studio:copy(sample.studio)};
   $('ask').value='';compute();
 }
 on('brief','input',dirty);
 on('brief','submit',e=>{e.preventDefault();compute()});
 for(const [id,step] of [['less',-1],['more',1]])click(id,()=>{
   $('quantity').value=Math.max(1,Math.min(60,(+$('quantity').value||1)+step));dirty();
 });
 click('reset',reset);
 for(const id of ['millLock','wideCut'])on(id,'change',()=>compute());
 click('applyAlt',()=>{
   if(!doc.alternative||dirty())return;
   const q=doc.alternative.request;fill(q);compute(q);
   doc.events.unshift({agent:'School',action:'Accepted new dimensions',detail:size(q)+' · new brief'});
 });
 click('flat',()=>{flat=!flat;render()});
 for(const id of ['before','after'])click(id,()=>{const next=id==='before';if(next!==base){base=next;render(true)}});
 for(const button of document.querySelectorAll('dialog .close'))button.addEventListener('click',()=>button.closest('dialog').close());
 click('about',()=>$('guide').showModal());
 function audit(){
   $('events').replaceChildren();
   describeOffers($('auditData'));
   set('auditInfo','The layout uses local rules and verified geometry. '+(kind==='web'?'Workshop files were loaded with permission.':'The workshop definitions are bundled.')+' Model activity appears only after a model question.');
   for(const ev of [...sources,...doc.events,...calls]){
     const li=elem('li','',$('events'));elem('b',ev.agent+' · '+ev.action,li);elem('small',ev.detail,li);
   }
   $('audit').showModal();
 }
 click('activity',audit);click('trace',audit);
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
 click('connect',async()=>{await ready;if(!rootError)choose()});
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
   loading=false;kind=web?'web':'embedded';sources=[];reason={};original={};
   for(const {id,site,reason:why} of results){
     if(site)original[id]=site;else reason[id]=why;
     sources.push({agent:label(id),action:site?(web?'Definition read':'Embedded definition'):'No offer',detail:why||(web?CutEngine.resolve(school,id).href:'Local file · no web request')});
   }
   expired=web?Date.now()+snapMs:0;custom=false;
   $('millLock').checked=$('wideCut').checked=false;
   compute(doc.request);
 }
 click('allow',()=>connect(true));click('deny',()=>connect(false));

 // Explicit, local edits. Public definitions cannot be overwritten here.
 const fields=[
   ['w','Sheet width',250,2400],['h','Sheet height',250,2400],['jobW','Piece width',50,2400],['jobH','Piece height',50,2400],
   ['thickness','Thickness',6,12],['kerf','Blade width',1,8],['cutBudget','Maximum cuts',3,150],['flexMm','Size flexibility',0,50]
 ];
 let draftVersion=0,importTicket=0;
 function loadFields(source=null){
   const id=$('shop').value,stock=original[id].network.metadata.stock;
   const meta=(source||original[id]).network.metadata;
   importTicket++;
   draftVersion=source?meta.stock.version:stock.version+1;
   $('policyFile').value='';
   set('policyNote',(source?'Review imported limits. ':'')+'Revision '+stock.version+' → '+draftVersion+'. No changes until you apply.');
   $('shopFields').replaceChildren();
   for(const [key,title,min,max] of fields){
     const line=elem('label',title+(key==='cutBudget'?'':' (mm)'),$('shopFields'));
     const input=elem('input','',line);
     Object.assign(input,{id:'edit'+key,type:'number',min,max,step:key==='thickness'?3:1,required:true,value:meta.stock[key]??meta.policy[key]});
   }
   $('rotate').checked=meta.stock.rotate;set('editError','');
 }
 on('shop','change',()=>loadFields());
 on('editor','close',()=>{importTicket++});
 on('policyFile','change',async()=>{
   const file=$('policyFile').files?.[0];if(!file)return;
   const id=$('shop').value,ticket=++importTicket;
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
     original[id]=next;custom=true;kind='sample';
     $('millLock').checked=$('wideCut').checked=false;
     compute();
     try{CutEngine.recheck(old,sites)}
     catch{
       doc.events.unshift({agent:'Verifier',action:'Rejected stale plan',detail:label(id)+' now has revision '+next.network.metadata.stock.version+'.'});
       warning('Old plan rejected. '+label(id)+' changed its offer. Showing the recalculated plan with both test switches reset.');
     }
     $('editor').close();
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
     elem('p',label(s.id)+' · rev '+s.version+' · '+s.w+' × '+s.h+' mm · '+plural(a.count,'panel')+' · '+plural(a.usedCuts,'cut')+' · '+s.kerf+' mm blade · '+(a.plan.rotated?'turn both jobs 90°':'keep both jobs as placed'),target);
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
     download('before-the-cut-'+doc.request.w+'x'+doc.request.h+'.json',{...doc,simulation:true,source:kind,exportedAt:new Date().toISOString(),validUntil:expired?new Date(expired).toISOString():null});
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
   const item=elem('option',['OpenAI','OpenRouter','Otari','Otari EU'][i]+' · '+new URL(url).hostname,$('router'));item.value=url;
 });
 function modelStatus(){
   set('mode',config?'Model configured':'Model settings');
   set('chatNote',config?'Questions go to '+new URL(config.url).hostname+'. Provider charges may apply. Check answers against the drawing.':'Local rules · Ask about counts, size, blade width or grain. No model connected.');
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
 click('settings',()=>{
   draftRouter=config?.url||CutModel.routers[0];
   $('router').value=draftRouter;$('model').value=config?.model||'gpt-4.1-mini';
   set('configError','');$('key').value='';$('provider').open=true;
   syncProvider();$('key').focus();
 });
 on('provider','toggle',syncProvider);
 on('provider','keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();closeProvider();$('settings').focus()}
 });
 on('router','change',()=>{
   // Form fillers can dispatch a change when the chosen endpoint is unchanged.
   const next=$('router').value;
   if(next===draftRouter)return;
   $('key').value='';
   draftRouter=next;
   $('model').value=next===CutModel.routers[0]?'gpt-4.1-mini':next===CutModel.routers[1]?'openai/gpt-4.1-mini':'alibaba/qwen3.8-flash';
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
 async function ask(question){
   if(run){cancel();notice('Coordinator','Stopped.');return}
   if(!question||dirty()||loading)return;
   $('ask').value='';
   if((config&&question.includes(config.key))||/(?:sk-|otk_)[a-z0-9_-]{8,}/i.test(question)){
     notice('Privacy check','Keep credentials out of questions.');return;
   }
   if(expired&&Date.now()>expired){notice('Verifier','Reload the workshop definitions to refresh this plan.');return}
   notice('You',question);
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
   const pending=notice('Model · advisory','Reading the request…');
   $('ask').disabled=true;$('send').setAttribute('aria-label','Stop');set('send','■');
   try{
     await ready;
     if(rootError)throw Error('Published network unavailable. Use local mode.');
     if(ctl.signal.aborted)return;
     const answer=await CutModel.run({...CutActions.create({school,sites,doc}),request:question,config,signal:ctl.signal,onEvent:e=>{
       calls.push({agent:e.agent,action:e.tool||e.type,detail:e.status});
       if(e.status==='start')pending.textContent=e.agent+' · '+(e.tool||'thinking')+'…';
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

