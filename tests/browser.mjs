// Test only the packaged HTML, browser behavior and exported evidence.
// No imports from the planner, the coordinator or the build scripts.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile, realpath} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

assert(Number(process.versions.node.split('.')[0]) >= 22, 'Use Node 22 or later');
const require = createRequire(import.meta.url);
const {chromium} = require('playwright');
const host = '127.0.0.1', port = 8787, origin = 'http://' + host + ':' + port;
const root = await realpath(fileURLToPath(new URL('../dist/', import.meta.url)));
assert(existsSync(join(root, 'index.html')), 'Build dist first');
const executablePath = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
  '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).map(dir => join(dir, 'Google/Chrome/Application/chrome.exe')),
  chromium.executablePath()
].find(file => existsSync(file));
assert(executablePath && existsSync(executablePath), 'Set CHROME to a local Chrome/Chromium executable');

const types = {'.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript',
  '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png',
  '.webp':'image/webp', '.ico':'image/x-icon', '.woff2':'font/woff2'};
const server = createServer(async (req, res) => {
  if (req.headers.host !== host + ':' + port || !['GET','HEAD'].includes(req.method))
    return res.writeHead(403).end();
  try {
    const url = new URL(req.url, origin);
    const path = decodeURIComponent(url.pathname);
    const file = await realpath(resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path)));
    if (url.origin !== origin || !file.startsWith(root + sep)) return res.writeHead(403).end();
    const body = await readFile(file);
    res.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream',
      'Cache-Control':'no-store', 'Access-Control-Allow-Origin':'*'});
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
});

function verifyExport(data, {w=150, h=200, qty=12, total=12, baseline, kerf=3, locked=false}) {
  const {format, request, result, offers} = data;
  assert.equal(format, 'before-the-cut/1');
  assert.deepEqual([request.w,request.h,request.qty,request.material,request.thickness],
    [w,h,qty,'Birch ply',6]);
  assert.deepEqual([result.total,result.missing], [total,qty-total]);
  if (baseline !== undefined) assert.equal(result.baseline, baseline);
  assert.deepEqual(offers.map(o=>o.stock.id).sort(), ['mill','studio']);
  assert.deepEqual(result.allocations.map(a=>a.stock.id).sort(), ['mill','studio']);
  let accepted = 0;
  for (const {stock,plan,count} of result.allocations) {
    const offer = offers.find(o=>o.stock.id===stock.id);
    assert.deepEqual(stock, offer.stock);
    assert.deepEqual(plan, offer.plans.find(p=>p.id===plan.id), 'Allocation was never offered');
    assert.deepEqual([stock.w,stock.h,stock.jobW,stock.jobH],
      stock.id==='mill' ? [1000,600,397,480] : [940,570,367,460]);
    assert.deepEqual([stock.material,stock.thickness,stock.kerf,stock.rotate],
      [request.material,request.thickness,kerf,!(locked && stock.id==='mill')]);
    assert.deepEqual([plan.stockId,plan.version,plan.kerf], [stock.id,stock.version,kerf]);
    assert(!plan.rotated || stock.rotate, 'Rotation was forbidden');
    assert.equal(plan.jobs.length, 2);
    assert.equal(plan.panels.length, plan.capacity);
    assert(Number.isInteger(count) && count >= 0 && count <= plan.capacity);
    accepted += count;
    const pieces = [...plan.jobs,...plan.panels.slice(0,count)];
    for (const [i,p] of pieces.entries()) {
      const job = plan.rotated ? [stock.jobH,stock.jobW] : [stock.jobW,stock.jobH];
      if (i < 2) assert.deepEqual([p.w,p.h], job);
      else assert((p.w===w && p.h===h) || (p.h===w && p.w===h), 'Wrong panel dimensions');
      assert(Number.isInteger(p.x) && Number.isInteger(p.y) && p.x>=0 && p.y>=0 &&
        p.x+p.w<=stock.w && p.y+p.h<=stock.h, 'Piece outside the sheet');
      for (const q of pieces.slice(0,i)) {
        assert(p.x+p.w+kerf<=q.x || q.x+q.w+kerf<=p.x ||
          p.y+p.h+kerf<=q.y || q.y+q.h+kerf<=p.y, 'Insufficient blade clearance');
      }
    }
  }
  assert.equal(accepted, total);
}

async function checkDownload(page, expected) {
  await page.click('#download');
  await page.locator('#handoff[open]').waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#json')]);
  try {
    assert.match(download.suggestedFilename(), /\.json$/i);
    const stream = await download.createReadStream();
    let bytes = 0;
    const parts = [];
    for await (const chunk of stream) {
      bytes += chunk.length;
      assert(bytes < 2_000_000, 'Unexpectedly large export');
      parts.push(chunk);
    }
    verifyExport(JSON.parse(Buffer.concat(parts).toString('utf8')), expected);
  } finally {
    await download.delete();
  }
  if (await page.locator('#handoff').isVisible()) await page.keyboard.press('Escape');
  await page.locator('#handoff').waitFor({state:'hidden'});
}

// Exercise the real handoff across two isolated browser contexts. No mocked
// file results, shared local storage or public workshop destinations.
async function exchange(browser,viewport) {
  const contexts=[],issues=[],traffic=[];
  const folder=async name=>{
    const c=await browser.newContext({viewport,acceptDownloads:true,serviceWorkers:'block',reducedMotion:'reduce'});
    contexts.push(c);
    await c.routeWebSocket('**/*', ws=>{issues.push('Unexpected WebSocket');return ws.close()});
    await c.route('**/*', route=>{
      const u=new URL(route.request().url());
      if(['data:','blob:'].includes(u.protocol))return route.continue();
      if(u.origin!==origin||route.request().method()!=='GET'){
        issues.push('Unexpected request');return route.abort();
      }
      traffic.push([name,u.pathname]);
      return route.continue();
    });
    const p=await c.newPage();
    p.setDefaultTimeout(7000);
    p.on('pageerror',e=>issues.push(e.message));
    return p;
  };
  const getFile=async(p,id)=>{
    const [dl]=await Promise.all([p.waitForEvent('download'),p.click(id)]);
    const buffer=await readFile(await dl.path());
    const name=dl.suggestedFilename();
    await dl.delete();
    assert(buffer.length>100&&buffer.length<1048576);
    return {name,mimeType:'application/json',buffer};
  };
  const fits=async p=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Exchange overflow: '+viewport.width);
  try{
    const work=await folder('workshop'),school=await folder('school');
    await school.goto(origin+'/');
    const destination=await school.locator('#networkCard .exchangeLink').getAttribute('href');
    assert.equal(new URL(destination,origin+'/').href,origin+'/Workshop-Exchange.html');
    await work.goto(new URL(destination,origin+'/').href);
    await work.locator('#total').filter({hasText:/^6$/}).waitFor();
    await fits(work);
    await work.uncheck('#rotate');
    await work.locator('#total').filter({hasText:/^3$/}).waitFor();
    const file=await getFile(work,'#save');
    assert.equal(file.name,'mill.network.json');
    assert.equal(JSON.parse(file.buffer).metadata.stock.rotate,false);
    await school.click('#workshops');
    await school.click('#editor details.import > summary');
    await school.setInputFiles('#policyFile',file);
    await school.locator('#comparePolicy').filter({hasText:'12 → 9 of 12 panels'}).waitFor();
    assert.equal(await school.textContent('#total'),'12');
    assert(await school.isDisabled('#rotate'));
    await fits(school);
    await school.click('#applyRevision');
    await school.locator('#total').filter({hasText:/^9$/}).waitFor();
    await school.click('#download');
    const returned=await getFile(school,'#json');
    const actual=JSON.parse(returned.buffer);
    verifyExport(actual,{total:9,locked:true});
    assert.deepEqual(actual.importedRoles,['mill']);
    assert.equal(actual.result.cuts,15);
    await work.setInputFiles('#check',returned);
    await work.locator('#checkState').filter({hasText:'Revision 2 matches. 3 panels assigned'}).waitFor();
    await fits(work);
    await work.fill('#version','3');
    assert.equal(await work.textContent('#checkState'),'');
    await work.setInputFiles('#check',returned);
    await work.locator('#checkState').filter({hasText:/Review failed.*stale/i}).waitFor();
    await fits(work);
    assert(!traffic.some(([,p])=>p.startsWith('/peers/')));
    assert.deepEqual(traffic.filter(([name,p])=>name==='workshop'&&p!=='/favicon.ico'),[['workshop','/Workshop-Exchange.html']]);
    assert.deepEqual(issues,[]);
    console.log('PASS Workshop Exchange',viewport.width,'two isolated contexts. Preview 12 to 9, accepted 9 in 15 cuts, mill 3. New revision rejects old plan.');
  }finally{
    for(const c of contexts)await c.close();
  }
}


async function exercise(browser, viewport, offlineMill = false) {
  const context = await browser.newContext({viewport, reducedMotion:'reduce',
    acceptDownloads:true, serviceWorkers:'block'});
  const requests = [], responses = [], errors = [];
  let interrupted = false;
  await context.routeWebSocket('**/*', socket => {
    errors.push('Unexpected WebSocket attempt');
    return socket.close();
  });
  await context.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (['data:','blob:'].includes(url.protocol)) return route.continue();
    if (url.origin !== origin || !['GET','HEAD'].includes(req.method())) {
      errors.push('Unexpected request to ' + url.origin);
      return route.abort('blockedbyclient');
    }
    requests.push(url.pathname);
    if (offlineMill && url.pathname === '/peers/mill/agent-manifest.json') {
      interrupted = true;
      return route.abort('failed');
    }
    return route.continue();
  });
  context.on('response', r => {
    if (r.ok()) responses.push(new URL(r.url()).pathname);
    else errors.push('HTTP ' + r.status() + ' ' + new URL(r.url()).pathname);
  });
  context.on('page', p=>p.on('pageerror', e=>errors.push(e.message)));
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const total = n => page.waitForFunction(n=>document.querySelector('#total')?.textContent.trim()===String(n), n);
  const approve = async () => {
    const peers = page.locator('#consent input[type="checkbox"]');
    assert.equal(await peers.count(),2);
    for (const peer of await peers.all()) if (!await peer.isChecked()) await peer.check();
    await page.click('#allow');
    await page.locator('#consent').waitFor({state:'hidden'});
  };
  const ask = async (question,expected) => {
    const previous = await page.textContent('#conversation');
    await page.fill('#ask',question);
    await page.click('#send');
    await page.waitForFunction(({previous,expected})=>{
      const text = document.querySelector('#conversation').textContent;
      return text!==previous && (text.startsWith(previous) ? text.slice(previous.length) : text).includes(expected);
    }, {previous,expected});
  };
  const fits = async () => assert(await page.evaluate(async ()=>{
    await document.fonts.ready;
    return document.documentElement.scrollWidth <= window.innerWidth + 1;
  }), 'Horizontal overflow at ' + viewport.width + 'px');
  try {
    await page.goto(origin + '/');
    await page.getByRole('button',{name:'Find panels'}).click();
    await total(12);
    await fits();
    if (offlineMill) {
      await page.click('#connect');
      await page.locator('#consent[open]').waitFor();
      assert(!interrupted, 'Mill was contacted before consent');
      await approve();
      await total(6);
      await page.locator('#status').filter({hasText:'North Mill excluded'}).waitFor();
      assert(interrupted, 'Expected the Mill manifest request to fail');
      assert(responses.includes('/peers/studio/studio.network.json'));
      assert(!responses.includes('/peers/mill/mill.network.json'));
      await fits();
      assert.deepEqual(errors,[]);
      console.log('PASS Mill unavailable, Studio contributes six');
      return;
    }
    await checkDownload(page,{baseline:6});
    await page.check('#millLock');
    await total(9);
    await checkDownload(page,{total:9,locked:true});
    await page.click('#reset');
    await total(12);
    await page.check('#wideCut');
    await total(8);
    await checkDownload(page,{total:8,baseline:4,kerf:4});
    await page.click('#applyAlt');
    await total(12);
    await checkDownload(page,{h:199,kerf:4});
    await page.click('#reset');
    await page.fill('#width','140');
    await page.fill('#height','180');
    await page.fill('#quantity','7');
    await page.click('#calculate');
    await total(7);
    await checkDownload(page,{w:140,h:180,qty:7,total:7});
    await ask('How many panels fit?', '7 of 7');
    await ask('What if we need 2 panels?', '2 of 2');
    await total(7);
    await checkDownload(page,{w:140,h:180,qty:7,total:7});
    await fits();
    await page.click('#reset');
    await total(12);
    const start = requests.length;
    await page.click('#connect');
    await page.locator('#consent[open]').waitFor();
    await page.click('#deny');
    await page.locator('#consent').waitFor({state:'hidden'});
    await total(0);
    await page.click('#connect');
    await page.locator('#consent[open]').waitFor();
    assert.deepEqual(requests.slice(start).filter(path=>path.startsWith('/peers/')), [],
      'Peer traffic before approval');
    const allowed = responses.length;
    await approve();
    for (const id of ['mill','studio']) {
      const path = '/peers/' + id + '/agent-manifest.json';
      const manifest = JSON.parse(await readFile(join(root,path),'utf8'));
      const network = new URL(manifest.networks[0].hocon,origin+path);
      assert.equal(network.origin,origin);
      for (const asset of [path,network.pathname]) {
        if (!responses.slice(allowed).includes(asset))
          await page.waitForResponse(r=>r.ok() && new URL(r.url()).pathname===asset);
      }
    }
    await page.click('#calculate');
    await total(12);
    await checkDownload(page,{baseline:6});
    await page.click('#settings');
    await page.locator('[data-agent-check="key"]').waitFor();
    await fits();
    assert.deepEqual(errors,[]);
    console.log('PASS',viewport.width+'x'+viewport.height, requests.length,'local requests');
  } finally {
    await context.close();
    if (errors.length) console.error(errors);
  }
}

await new Promise((done,fail)=>server.once('error',fail).listen(port,host,done));
let browser;
try {
  browser = await chromium.launch({executablePath,headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  console.log('Browser',browser.version(),'Node',process.version,'Playwright',require('playwright/package.json').version);
  for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
    await exercise(browser,viewport);
    await exchange(browser,viewport);
  }
  await exercise(browser,{width:390,height:844},true);
} finally {
  server.close();
  server.closeAllConnections();
  await browser?.close();
}
