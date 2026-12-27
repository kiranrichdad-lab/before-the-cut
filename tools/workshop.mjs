// Package the existing rules and drawings into one offline workshop editor.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
export function workshopHTML() {
  const roles = {};
  for (const id of ['mill','studio']) {
    const json = name => JSON.parse(read('../site/peers/'+id+'/'+name+'.json'));
    roles[id] = {manifest:json('agent-manifest'), network:json(id+'.network'), links:json('links')};
  }
  const libs = ['geometry','engine','drawing'].map(name=>read('../site/'+name+'.js')).join('\n');
  const html = read('workshop-template.html')
    .replace('<!--ROLES-->',()=>JSON.stringify(roles).replaceAll('<','\\u003c'))
    .replace('/*LIBRARIES*/',()=>libs.replace(/<\/script/gi,'<\\/script'));
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (scripts.length!==1 || /<!--ROLES-->|\/\*LIBRARIES\*\//.test(html)) throw Error('Unexpected workshop template');
  const digest=createHash('sha256').update(scripts[0][1]).digest('base64');
  return html.replace('WORKSHOP_SCRIPT',"'sha256-"+digest+"'");
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const destination=new URL('../preview/',import.meta.url);
  mkdirSync(destination,{recursive:true});
  writeFileSync(new URL('Workshop-Exchange.html',destination),workshopHTML());
  console.log('Created preview/Workshop-Exchange.html for offline use.');
}
