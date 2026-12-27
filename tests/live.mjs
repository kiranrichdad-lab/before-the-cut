// End-to-end browser test with a real local llama.cpp endpoint and a public
// workshop. No fixture, request rewriting, model credentials or hosted inference.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const {chromium} = createRequire(import.meta.url)('playwright');
const root = 'http://127.0.0.1:8787';
const endpoint = root+'/v1/chat/completions';
const peers = JSON.parse(readFileSync('dist/links.json','utf8')).networks.school;
const allowed = new Set(['agent-manifest.json','mill.network.json'].map(f=>new URL(f,peers.mill).href));
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',headless:true});
const ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
const page=await ctx.newPage();
const requests=[],responses=[],errors=[],reads=[],texts=[];
let approved=false;
page.on('pageerror',e=>errors.push(e.message));
page.on('request',req=>{
 const url=new URL(req.url());
 if(['data:','blob:'].includes(url.protocol))return;
 if(req.headers().authorization||req.headers().cookie)errors.push('Unexpected credential');
 if(req.method()==='POST'){
   if(req.url()!==endpoint)errors.push('Unexpected POST destination');
   const body=req.postDataJSON();
   requests.push(body);
   console.log('Inference request',requests.length,body.model,body.tool_choice?.function?.name||'model chooses',body.messages.map(m=>m.role).join('/'));
 }else if(url.pathname.includes('/peers/')||url.origin!==root){
   if(!approved||!allowed.has(req.url()))errors.push('Unexpected peer access');
   reads.push(req.url());
 }
});
page.on('response',r=>{
 if(r.url()===endpoint){
   responses.push(r.status());
   console.log('Inference HTTP',r.status(),r.headers()['content-type']);
   if(!r.ok())texts.push(r.text().then(s=>console.log('Local inference error',s.slice(0,380))).catch(()=>{}));
 }
});
page.setDefaultTimeout(14000);
const get=id=>page.locator('#'+id), text=id=>get(id).innerText();
try{
 await page.goto(root+'/index.html');
 await get('total').filter({hasText:'12'}).waitFor();
 await get('sourceButton').click();
 await get('permitstudio').uncheck();
 assert(await get('permitmill').isChecked());
 assert.equal(reads.length,0);
 approved=true;
 await get('allow').click();
 await get('networkNote').filter({hasText:'1 of 2'}).waitFor();
 assert.equal(await text('total'),'6');
 assert.deepEqual(new Set(reads),allowed);
 console.log('Approved North Mill, excluded East Studio. Network read from',new URL(peers.mill).origin);
 await get('settings').click();
 await get('router').selectOption(root+'/v1');
 assert(await get('key').isDisabled());
 assert.equal(await get('model').inputValue(),'qwen3-1.7b');
 await page.click('#setProvider button[type=submit]');
 assert.equal(requests.length,0);
 await get('reviewmill').click();
 assert.match(await text('offerTitle'),/up to 6/);
 assert.match(await text('consult'),/Ask North Mill/);
 const start=Date.now();
 await get('consult').click();
 await page.locator('#send[aria-label="Send"]').waitFor({timeout:105000});
 const summary=await text('conversation');
 console.log('Displayed answer:',summary.slice(-1400));
 await Promise.all(texts);
 assert.deepEqual(errors,[]);
 assert.deepEqual(responses,[200,200,200,200]);
 assert.equal(requests.length,4);
 assert(requests.every(r=>r.model==='qwen3-1.7b'&&r.stream===true));
 const [coordinator,shop,shopFinish,finish]=requests;
 const tool=r=>r.messages.find(m=>m.role==='tool');
 const readCall=r=>r.messages.find(m=>m.role==='assistant').tool_calls[0].function;
 const dims={w:150,h:200,qty:12};
 assert.equal(coordinator.tool_choice.function.name,'mill');
 assert.equal(shop.tool_choice.function.name,'website_offer');
 assert.deepEqual(JSON.parse(shop.messages[1].content),dims);
 assert.equal(readCall(shopFinish).name,'website_offer');
 assert.deepEqual(JSON.parse(readCall(shopFinish).arguments),dims);
 assert.equal(readCall(finish).name,'mill');
 assert.deepEqual(JSON.parse(readCall(finish).arguments),dims);
 const report=JSON.parse(tool(shopFinish).content);
 const delivered=JSON.parse(tool(finish).content);
 assert.deepEqual(delivered.offer,report);
 assert(delivered.explanation.trim());
 assert.equal(report.workshop.id,'mill');
 assert.deepEqual([report.baseline,report.total,report.missing],[3,6,6]);
 assert.equal(await text('total'),'6');
 assert.equal(await get('quantity').inputValue(),'12');
 assert.equal(reads.length,2);
 assert(await get('proofCard').isVisible());
 assert.match(await text('proofValue'),/3 originally → 6 of 12/);
 const reply=(await page.locator('#conversation p:last-child span').innerText()).trim();
 assert(reply && !/unavailable|timed out|incomplete|failed|stopped|unable to/i.test(reply));
 console.log('Checked tool evidence:',await text('proofValue'));
 assert.match(reply,/Simulation only. No stock reserved/);
 assert.doesNotMatch(summary+' '+delivered.explanation,/ready to proceed|supports the requested dimensions and quantity/i);
 console.log('Workshop recommendation rendered from checked facts:',delivered.explanation.slice(0,650));
 await get('inspectProof').click();
 console.log('Model focus trace:',(await get('events').locator('li').allInnerTexts()).filter(x=>x.includes('Model focus')).join(' / '));
 await page.keyboard.press('Escape');
 console.log('PASS: directed workshop delegation with real model inference, four HTTP responses, two verified tool calls, unchanged request, no credentials.',Date.now()-start,'ms');
 console.log('The visitor chose the workshop. Tool selection was constrained. Testing unforced routing next.');
 const again=Date.now();
 await get('ask').fill('Which workshops are selected for my request? Check the current permissions only. Do not calculate or propose a layout. Answer in one sentence.');
 await get('send').click();
 await page.locator('#send[aria-label="Send"]').waitFor({timeout:105000});
 const second=requests.slice(4);
 const choiceNames=second.flatMap(r=>r.messages.flatMap(m=>(m.tool_calls||[]).map(c=>c.function.name)));
 const freeReply=(await page.locator('#conversation p:last-child span').innerText()).trim();
 console.log('Unforced response:',freeReply.slice(0,500));
 console.log('Tools seen on follow-up turns:',[...new Set(choiceNames)].join(', '));
 assert(second.length>=2&&second.every(r=>!r.tool_choice));
 assert(choiceNames.includes('website_read_request'),'No read of current permissions.');
 assert.match(freeReply,/mill/i);
 assert.doesNotMatch(freeReply,/ready to proceed|timed out|failed|unavailable|stopped|incomplete/i);
 assert.equal(reads.length,2);
 assert.equal(await text('total'),'6');
 assert.deepEqual(errors,[]);
 console.log('PASS: model picked the request tool without a forced call.',Date.now()-again,'ms');
} finally {
 await browser.close();
}
