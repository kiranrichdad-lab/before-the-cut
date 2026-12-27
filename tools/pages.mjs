// Regenerate the known static Pages build. No network or GitHub operations.
import {copyFileSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
const root=new URL('../',import.meta.url);
const base='https://kiranrichdad-lab.github.io/before-the-cut';
process.env.SITE_URL=base;
process.env.MILL_URL='https://raw.githubusercontent.com/kiranrichdad-lab/before-the-cut/main/site';
process.env.STUDIO_URL=base+'/site';
await import('./build.mjs');
for (const id of ['mill','studio']) for (const name of ['agent-manifest.json','links.json',id+'.network.json']) {
 const peer='peers/'+id+'/'+name;
 const data=dir=>JSON.parse(readFileSync(new URL(dir+'/'+peer,root),'utf8'));
 if (!isDeepStrictEqual(data('site'),data('dist'))) throw Error('Publish resolved peer files first.');
}
for(const name of readdirSync(new URL('dist/',root))){
 if(!/\.(?:css|js|json|html)$/.test(name))continue;
 copyFileSync(new URL('dist/'+name,root),new URL(name,root));
}
// The Pages CDN can refresh HTML before cached scripts and styles. Keep each
// public asset URL bound to the bytes shipped with this HTML revision.
const index=new URL('index.html',root);
const html=readFileSync(index,'utf8').replace(/(src|href)="([a-z]+\.(?:js|css))"/g,(_,attr,file)=>{
 const stamp=createHash('sha256').update(readFileSync(new URL(file,root))).digest('hex').slice(0,12);
 return attr+'="'+file+'?v='+stamp+'"';
});
writeFileSync(index,html);
console.log('Refreshed the root Pages assets. Review changes before publishing.');
