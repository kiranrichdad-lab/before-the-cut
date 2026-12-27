// Produce the documentation figure from the real, unmodified network definitions.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import '../site/geometry.js';
import '../site/drawing.js';
import '../site/engine.js';
const html=readFileSync(new URL('../preview/Before-the-Cut.html',import.meta.url),'utf8');
const {sample}=JSON.parse(html.match(/<script id="sample" type="application\/json">([\s\S]+?)<\/script>/)[1]);
const result=CutEngine.plan(sample.school,sample,{w:150,h:200,qty:12,thickness:6,material:'Birch ply'}).result;
const board=result.allocations[0];
const block=(base,x,id)=>{
 const n=base?board.baseCount:board.count;
 const total=base?result.baseline:result.total;
 const svg=CutDrawing.sheet(board,{base,scope:id}).replace('viewBox=','width="516" height="332" viewBox=');
 return '<g transform="translate('+x+' 0)"><text x="28" y="144" font-size="20" font-weight="600">'+(base?'Original layout':'Proposed layout')+'</text><text x="485" y="144" font-size="20" text-anchor="end" fill="#08694f" font-weight="600">'+n+' panels</text><g transform="translate(0 145)">'+svg+'</g><text x="28" y="503" font-size="17" fill="#466056">'+(base?'Keep both jobs in place':'Turn both jobs 90°')+' · '+(base?board.baseCuts:board.usedCuts)+' cuts</text><text x="28" y="558" font-size="24" font-weight="600">'+total+' of 12 across both workshops</text></g>';
};
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="594" viewBox="0 0 1120 594"><rect width="1120" height="594" rx="23" fill="#f7f9f5"/><g font-family="Arial, sans-serif" fill="#143c33"><text x="51" y="51" font-size="30" font-weight="bold">Before the Cut</text><text x="51" y="81" font-size="18" fill="#4e665c">North Mill · 1,000 × 600 mm birch sheet · 150 × 200 mm school panels · 3 mm blade</text><path d="M50 104H1070M50 524H1070M560 124V503" stroke="#d4ded5" stroke-width="2"/>'+block(true,24,'old')+block(false,579,'new')+'</g></svg>';
mkdirSync(new URL('../docs/',import.meta.url),{recursive:true});
writeFileSync(new URL('../docs/Comparison.svg',import.meta.url),svg);

