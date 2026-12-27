// Regenerate the known static Pages build. No network or GitHub operations.
import {copyFileSync,readFileSync,readdirSync} from 'node:fs';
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
console.log('Refreshed the root Pages assets. Review changes before publishing.');
