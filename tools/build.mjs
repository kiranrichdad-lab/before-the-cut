// Static publisher. No network, package install or credentials.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {workshopHTML} from './workshop.mjs';
import '../site/model.js';
import '../site/geometry.js';
import '../site/engine.js';
const repo=fileURLToPath(new URL('..',import.meta.url));
const source=path=>readFileSync(resolve(repo,'site',path),'utf8');
const out=(name,content)=>{
 const path=resolve(repo,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,content);
};
const clean=raw=>{
 const u=new URL(raw);
 if((u.protocol!=='https:'&&!(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)))||
    u.username||u.password||u.search||u.hash||!/^\/[a-zA-Z0-9_./-]*$/.test(u.pathname))
   throw new Error('Provide a clean HTTPS project URL or loopback test URL.');
 return u.href.replace(/\/+$/,'');
};
const base=clean(process.env.SITE_URL||'http://127.0.0.1:8787');
const hosts={mill:clean(process.env.MILL_URL||base),studio:clean(process.env.STUDIO_URL||base)};
const origins=[...new Set(Object.values(hosts).map(x=>new URL(x).origin))];
const scriptNames=['geometry','mcp','model','engine','actions','drawing','app'];
function read(path){
 const data=source(path).replaceAll('__BASE__/peers/mill',hosts.mill+'/peers/mill')
   .replaceAll('__BASE__/peers/studio',hosts.studio+'/peers/studio').replaceAll('__BASE__',base)
   .replace('"__ORIGIN__"',origins.map(o=>JSON.stringify(o)).join(', '));
 const value=JSON.parse(data);
 out('dist/'+path,JSON.stringify(value,null,2)+'\n');return value;
}
const sample={};
for(const id of ['school','mill','studio']){
 const path=id==='school'?'':'peers/'+id+'/';
 const s=sample[id]={manifest:read(path+'agent-manifest.json'),links:read(path+'links.json'),network:read(path+id+'.network.json')};
 CutEngine.validateSite(s,id);
 CutModel.validate(s.network,s.manifest.networks[0].front_man);
}
for(const id of CutEngine.ids)CutEngine.resolve(sample.school,id);
const routers=Array.from(new Set(CutModel.routers.map(x=>new URL(x).origin)));
const css=source('style.css');
const scripts=scriptNames.map(name=>{
 const file=name+'.js',body=source(file);out('dist/'+file,body);return {file,body};
});
const content=source('index.html');
function html(portable){
 const csp="default-src 'none'; script-src "+(portable?"'unsafe-inline'":"'self'")+"; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src "+[...routers,...(portable?[]:["'self'",...origins])].join(' ')+"; base-uri 'none'; form-action 'none'; object-src 'none'";
 return content.replaceAll('<!--EXCHANGE-->',portable?'':'<a class="exchangeLink" href="./Workshop-Exchange.html" target="_blank" rel="noopener noreferrer">Open Workshop Exchange <span aria-hidden="true">↗</span></a>').replace('<!--POLICY-->',()=>'<meta http-equiv="Content-Security-Policy" content="'+csp+'">')
 .replace('<!--STYLES-->',()=>portable?'<style>'+css+'</style>':'<link rel="stylesheet" href="style.css">')
 .replace('<!--DATA-->',()=>'<script id="sample" type="application/json">'+JSON.stringify({portable,sample}).replaceAll('<','\\u003c')+'</script>')
 .replace('<!--SCRIPTS-->',()=>scripts.map(({file,body})=>portable?'<script>\n'+body.replace(/<\/script/gi,'<\\/script')+'\n</script>':'<script src="'+file+'"></script>').join('\n'));
}
const operator=workshopHTML();
out('dist/Workshop-Exchange.html',operator);
out('preview/Workshop-Exchange.html',operator);
out('dist/index.html',html(false));
out('dist/style.css',css);
out('dist/.nojekyll','');
out('dist/_headers','/*\n  Access-Control-Allow-Origin: *\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Cache-Control: no-cache\n');
out('preview/Before-the-Cut.html',html(true));
console.log('Built dist/ for '+base+' and preview/Before-the-Cut.html. No deployment.');

