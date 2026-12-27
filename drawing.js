/* Rectangles and cut paths are in physical millimetres. The oblique view
   adds a decorative plywood edge. Top view uses equal x and y scales. */
(() => {
 'use strict';
 const num=n=>Number(n.toFixed(3)),pos=(x,y)=>num(x)+' '+num(y);
 function grain(seed){
   let z=seed;
   const rand=()=>((z=z*16807%2147483647)/2147483647);
   let out='';
   for(let i=-3;i<56;i++){
     const y=num(i*5+rand()*4),offset=10*rand(),a=rand()*12,b=rand()*14;
     out+='<path d="M-10 '+y+' Q'+pos(42,y+a)+' '+pos(103,y+offset)+' T'+pos(190,y-b)+' T'+pos(340,y+2)+'" stroke="'+(i%4?'#92501d':'#fffeec')+'" opacity="'+num(rand()*.21+.04)+'" stroke-width="'+num(rand()*1.4+.3)+'"/>';
   }
   for(let i=1;i<6;i++)out+='<ellipse cx="116" cy="143" rx="'+(i*11)+'" ry="'+(i*2.1)+'" stroke="#a95d23" opacity=".15" transform="rotate(-5 116 143)"/>';
   return out;
 }
 const textures={mill:grain(219),studio:grain(510)};
 function sheet(a,{base=false,flat=false,scope='main',step=null,offset=0,moving=false}={}){
   const s=a.stock,id=s.id;
   if(!['mill','studio'].includes(id)||!/^[a-z]+$/.test(scope))throw Error('Invalid drawing identifier.');
   const p=base?a.base:a.plan,n=base?a.baseCount:a.count,limit=base?a.baseCuts:a.usedCuts;
   const turning=moving&&a.plan.rotated&&step===null;
   const replay=step!==null,at=replay?Math.min(limit,Math.max(0,step)):limit;
   const prefix=scope+id,ref=x=>'url(#'+prefix+x+')';
   const sy=flat?1:.9,sx=flat?0:-.25,tilt=flat?0:-.092;
   const k=Math.min((flat?420:465)/(s.w-sx*s.h),235/(sy*s.h-tilt*s.w));
   const W=s.w*k,H=s.h*k,x=(520-W-sx*H)/2-9,y=(330-sy*H-tilt*W)/2+5;
   const pt=(i,j)=>pos(x+i+sx*j,y+tilt*i+sy*j);
   const transform='matrix('+[1,tilt,sx,sy,num(x),num(y)].join(' ')+')';
   const title=(id==='mill'?'North Mill':'East Studio')+' · '+s.w+' × '+s.h+' mm. '+(replay?'Cut '+at+' of '+limit+'. ':'')+n+' panels in this layout. '+(p.rotated?'Both existing pieces turn 90 degrees.':'Original position retained.');
   const rect=(r,attributes)=>'<rect x="'+num(r.x*k)+'" y="'+num(r.y*k)+'" width="'+num(r.w*k)+'" height="'+num(r.h*k)+'" '+attributes+'/>';
   const text=(x,y,str,size,color,weight=500,more='')=>'<text x="'+num(x)+'" y="'+num(y)+'" text-anchor="middle" fill="'+color+'" font-size="'+size+'" font-weight="'+weight+'" '+more+'>'+str+'</text>';
   const w=num(W),h=num(H);
   const dims=(x1,y1,x2,y2,label,angle,delta)=>{
     const len=Math.hypot(x2-x1,y2-y1),m=num(len/2),gap=label.length*4.5+6;
     if(len<gap*2+7)return '';
     return '<g transform="translate('+pos(x1,y1)+') rotate('+angle+')"><path d="M0 -4v8M0 0H'+(m-gap)+' M'+(m+gap)+' 0H'+num(len)+'m0 -4v8" fill="none" stroke="#829289" stroke-width="1"/>'+text(m,delta,label,13.5,'#50665b',500,'font-family="Menlo,Consolas,monospace"')+'</g>';
   };
   let svg='<svg xmlns="http://www.w3.org/2000/svg" class="board" viewBox="0 0 520 334" role="img" aria-label="'+title+'" font-family="Arial,sans-serif"><title>'+title+'</title><defs>'+
    '<linearGradient id="'+prefix+'wood" x2=".35" y2="1"><stop stop-color="#f8e0ba"/><stop offset=".42" stop-color="#ebc48e"/><stop offset=".78" stop-color="#f5d4a3"/><stop offset="1" stop-color="#eac28d"/></linearGradient>'+
    '<linearGradient id="'+prefix+'green" x2=".22" y2="1"><stop stop-color="#18a182"/><stop offset=".62" stop-color="#0e8064"/><stop offset="1" stop-color="#08644f"/></linearGradient>'+
    '<pattern id="'+prefix+'grain" width="300" height="252" patternUnits="userSpaceOnUse"><g fill="none">'+textures[id]+'</g></pattern>'+
    '<pattern id="'+prefix+'spare" patternUnits="userSpaceOnUse" width="8" height="8"><path d="M-1 1 1-1M0 8 8 0M7 9 9 7" stroke="#abbcaf" stroke-width="1.1"/></pattern>'+
    '<filter id="'+prefix+'shadow" x="-30%" y="-40%" width="160%" height="200%"><feGaussianBlur stdDeviation="8"/></filter></defs>';
   if(!flat){
     svg+='<g transform="translate(0 15)"><path d="M'+pt(0,0)+'L'+pt(W,0)+'L'+pt(W,H)+'L'+pt(0,H)+'Z" fill="#223528" opacity=".22" filter="'+ref('shadow')+'"/></g>';
     for(let j=4;j>=0;j--){
       svg+='<g transform="translate(0 '+(j*2.1)+')"><path d="M'+pt(0,H)+'L'+pt(W,H)+'L'+pt(W,0)+'" fill="none" stroke="'+(j%2?'#f5cb95':'#9b7043')+'" stroke-width="2.35" stroke-linejoin="round"/><path d="M'+pt(W,H)+'L'+pt(W,0)+'" opacity=".25" stroke="#493222" stroke-width="2.3"/></g>';
     }
   }
   svg+=dims(x,y-22,x+W,y+tilt*W-22,s.w+' mm',Math.atan(tilt)*180/Math.PI,4.6);
   svg+=dims(x+W+23,y+tilt*W,x+W+sx*H+23,y+tilt*W+sy*H,s.h+' mm',Math.atan2(sy,sx)*180/Math.PI,4.6);
   svg+='<g transform="'+transform+'"><rect width="'+w+'" height="'+h+'" fill="'+(replay?ref('wood'):'#ecf0e8')+'" stroke="#91866e"/><rect width="'+w+'" height="'+h+'" fill="'+ref(replay?'grain':'spare')+'"/>';
   if(!replay||at>=p.jobCuts)p.jobs.forEach((r,i)=>{
     const cx=(r.x+r.w/2)*k,cy=(r.y+r.h/2)*k,wide=r.w*k,high=r.h*k;
     if(turning){
       const prev=(base?a.plan:a.base).jobs[i];
       const dx=(prev.x+prev.w/2)*k-cx,dy=(prev.y+prev.h/2)*k-cy;
       svg+='<g transform="translate('+pos(cx,cy)+')"><g class="remap" style="--dx:'+num(dx)+'px;--dy:'+num(dy)+'px;--turn:'+(base?90:-90)+'deg"><g transform="translate('+pos(-cx,-cy)+')">';
     }
     svg+='<g><title>Existing piece '+(i+1)+' · '+r.w+' × '+r.h+' mm</title>'+rect(r,'fill="'+ref('wood')+'" stroke="#b48253" stroke-width=".85"')+rect(r,'fill="'+ref('grain')+'" opacity=".86"');
     if(wide>80&&high>50){
       svg+=text(cx,cy-3,'Job '+(id==='mill'?'A':'B')+(i+1),17,'#644523',600);
       if(wide>112&&high>58)svg+=text(cx,cy+18,r.w+' × '+r.h,14,'#74512c',500,'font-family="Menlo,monospace"');
       if(high>100)svg+='<g transform="translate('+pos(cx,cy-30)+') rotate('+(p.rotated?90:0)+')"><path d="M-10 0H10m-4 -4 4 4-4 4M-6 -4l-4 4 4 4" fill="none" stroke="#835f34" stroke-width="1.6" stroke-linecap="round"/></g>';
     }
     svg+='</g>';
     if(turning)svg+='</g></g></g>';
   });
   p.panels.slice(0,n).forEach((r,i)=>{
     if(at<p.endCuts[i])return;
     const size=Math.min(17,Math.floor(Math.min(r.w,r.h)*k*.35));
     svg+='<g '+(replay?'':'class="panel" style="--delay:'+((turning?380:0)+Math.min(i*38,360))+'ms"')+'><title>Panel '+(offset+i+1)+' · '+r.w+' × '+r.h+' mm</title>'+rect(r,'fill="'+ref('green')+'" stroke="#075a48" stroke-width=".85"')+rect(r,'fill="'+ref('grain')+'" opacity=".2"');
     if(size>=10)svg+=text((r.x+r.w/2)*k,(r.y+r.h/2)*k+size*.32,String(offset+i+1).padStart(2,'0'),size,'white',600,'font-family="Menlo,Consolas,monospace"');
     svg+='</g>';
   });
   p.sequence.slice(0,at).forEach((r,i)=>{
     svg+=rect(r,(turning?'class="seam" ':'')+'fill="'+(flat?'#f8faf7':'#fff9eb')+'"');
     if(replay&&i===at-1)svg+=rect(r,'stroke="#b73016" stroke-width="2.7" fill="#db432a"');
   });
   return svg+'</g></svg>';
 }
 globalThis.CutDrawing=Object.freeze({sheet});
})();
