import {solveCity,previewPath} from './solve.mjs';

export function storyView(input){
  const city=solveCity(input);
  if(!city.ok)return city;
  const cast=input.cast??[];
  const castHere=cast.filter(c=>city.anchors.some(p=>p.id===c.at));
  const actor=castHere.find(c=>c.hero);
  const intent=input.cues.find(c=>c.kind==='intent'&&c.actor_ref===actor?.id);
  const via=input.cues.find(c=>c.kind==='via'&&c.actor_ref===actor?.id&&c.to_ref===actor?.at);
  const target=intent?.to_ref!==actor?.at?intent?.to_ref:null;
  const path=target?previewPath(city,actor.at,target):via?previewPath(city,via.from_ref,actor.at,via.via_ref):null;
  return {city,ok:true,cast:castHere,path,target,via:via?.via_ref};
}

const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const p=s=>s.x.toFixed(1)+','+s.y.toFixed(1);
const line=pts=>'M'+pts.map(p).join('L');
const ring=pts=>line(pts)+'Z';
const strokes=(d,color,w,extra='')=>d?`<path d="${d}" stroke="${color}" stroke-width="${w}" fill="none" ${extra}/>`:'';
const fill=(d,color)=>d?`<path d="${d}" fill="${color}"/>`:'';
const circle=(x,y,r,color,extra='')=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" ${extra}/>`;
function label(x,y,str,color,size){
  return `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" text-anchor="middle" font-weight="600">${esc(str)}</text>`;
}
function drawRelief(c){
  const {base,bands,trees,rocks,waves}=c.art;
  let art='<rect width="100%" height="100%" fill="'+base+'"/>';
  for(const {d,color,stroke,weight} of bands)
    art+='<path d="'+d+'" fill-rule="evenodd" fill="'+color+'" stroke="'+stroke+'" stroke-width="'+weight+'"/>';
  for(const {x,y} of waves){
    art+='<path d="M'+x+','+y+'q4,3 8,0t8,0" fill="none" stroke="#eaffff70" stroke-width="1.3"/>';
  }
  for(const {x,y,r} of rocks)art+=circle(x,y,r+1,'#fff6d4')+circle(x,y,r,'#827e71');
  for(const {x,y,r} of trees){
    if(c.form==='mountain'){
      art+='<path d="M'+x+','+(y-r*1.45)+'l'+(-r)+','+(r*2)+'h'+(2*r)+'Z" fill="#56876fc4" stroke="#edeec966" stroke-width=".65"/>';
    }else art+=circle(x,y,r,'#4b896e94')+circle(x-1,y-1,r*.7,'#86b884');
  }
  for(const a of c.anchors){
    if(a.role==='summit'){
      art+='<path d="M'+(a.x-18)+','+(a.y+9)+'l18,-30 18,30Z" fill="#8c8377" stroke="#fff" stroke-width="2"/>';
    }
  }
  for(const e of c.edges){
    const shut=c.closed.includes(e.a)||c.closed.includes(e.b);
    const d=line(e.points);
    if(c.form==='ocean')art+=strokes(d,shut?'#a84d4d':'#266d8a',2.9,'stroke-dasharray="6 7"');
    else art+=strokes(d,'#996f48',5.2)+strokes(d,shut?'#b9584f':'#fff6d8',3.5);
  }
  return art;
}

export function citySvg(view){
  const {city:c,cast,target,path}=view;
  const {width:w,height:h}=c;
  let out=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;display:block;font-family:system-ui,'Microsoft YaHei',sans-serif" stroke-linecap="round" stroke-linejoin="round">
  <rect width="100%" height="100%" fill="#e9eff2"/>`;
  if(c.regional)out+=drawRelief(c);
  for(const pts of c.contours??[])out+=strokes(line(pts),'#bfcfc2',1.2);
  for(const pts of c.plazas??[]){
    out+=fill(ring(pts),'#faf0d9');
    const x=pts.reduce((s,p)=>s+p.x,0)/pts.length,y=pts.reduce((s,p)=>s+p.y,0)/pts.length;
    const radius=Math.min(...pts.map(p=>Math.hypot(p.x-x,p.y-y)));
    for(const ratio of [.45,.73])out+=circle(x,y,radius*ratio,'none','stroke="#e2cfaa" stroke-width="1.8"');
  }
  const waters=c.waterBodies.map(w=>ring(w.pts));
  for(const d of waters)out+=strokes(d,'#d0e3e9',14)+strokes(d,'#fff',9);
  for(const d of waters)out+=fill(d,'#8dd3e7');
  for(const e of c.greens)out+=fill(ring(e),'#b9dfc9');
  for(const b of c.buildings){
    const d=ring(b.pts);
    out+=strokes(d,b.id?'#8eacba':'#d1dde4',b.id?3:1)+fill(d,b.id?'#f9f6ed':b.tone>.56?'#dce6eb':'#e1e9ee');
    if(!b.id)out+=strokes(line(b.pts.slice(0,2)),'#f6fafb',1.8);
  }
  for(const {x,y,r} of c.trees){
    out+=circle(x+1,y+2,r+1,'#90bda8')+circle(x,y,r,'#81bf9f')+circle(x-1.3,y-1.5,r*.7,'#a5d4af');
  }
  const land=c.regional?[]:c.edges.filter(e=>!e.via);
  for(const edge of [true,false])for(const e of land)out+=strokes(line(e.points),edge?'#c6d5dd':'#fff',e.width+(edge?2:0));
  for(const e of land.filter(e=>e.width>=10))out+=strokes(line(e.points),'#d5e0e7',1,'stroke-dasharray="5 6"');
  for(const wall of c.wall)out+=strokes(line(wall),'#687f87',11)+strokes(line(wall),'#a8b7b7',7,'stroke-dasharray="6 4"');
  for(const a of c.anchors){
    if(a.entry){
      const door=c.nodes.find(n=>n.id===a.door);
      out+=strokes(line([a.entry,door]),'#fff',5);
      if(a.jetty)out+=strokes(line([door,a.jetty]),'#859fa9',13)+strokes(line([door,a.jetty]),'#fff7e7',10);
    }
  }
  for(const e of c.edges.filter(e=>e.via)){
    const d=line(e.points);
    if(e.kind==='bridge')out+=strokes(d,'#8fa6b4',19)+strokes(d,'#fff',15);
    else out+=strokes(d,'#5089a4',4,'stroke-dasharray="5 6"');
    if(c.closed.includes(e.via))out+=strokes(d,'#b85850',5,'stroke-dasharray="3 7"');
  }
  if(path){
    const d=line(path.points);
    out+=strokes(d,'#fff',7)+strokes(d,target?'#e69534':'#3f89cb',4.3,target?'stroke-dasharray="10 7"':'stroke-dasharray="2 7"');
  }
  const rects=[];
  // Sample segment interiors as well as bends so long sea legs remain readable.
  const routeSamples=[];
  function sample(points){
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      const n=Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/9);
      for(let j=0;j<n;j++)routeSamples.push({x:a.x+(b.x-a.x)*j/n,y:a.y+(b.y-a.y)*j/n});
    }
  }
  if(path)sample(path.points);
  if(c.regional)for(const e of c.edges)sample(e.points);
  const anchors=c.anchors.slice().sort((a,b)=>Number(b.id===cast.find(x=>x.hero)?.at)-Number(a.id===cast.find(x=>x.hero)?.at));
  for(const a of anchors){
    const {x,y}=a,people=cast.filter(s=>s.at===a.id),hero=people.some(p=>p.hero);
    const water=a.role==='water',closed=c.closed.includes(a.id);
    const col=closed?'#be4c46':hero?'#0870d0':target===a.id?'#dc8326':people.length?'#008573':'#416780';
    const full=String(a.name||'')+(closed?' · 封闭':'');
    const name=full.length>17?full.slice(0,16)+'…':full;
    const who=people.map(s=>s.name).join(' · ').slice(0,16);
    const bw=22+Math.max(name.length*16,who.length*13),bh=who?49:29;
    const opts=[[16,-bh-5],[-bw-16,-bh-5],[16,6],[-bw-16,6],[-bw/2,17],[-bw/2,-bh-18]];
    const candidates=opts.map(([dx,dy])=>[Math.max(5,Math.min(w-bw-5,x+dx)),Math.max(5,Math.min(h-bh-5,y+dy))]);
    // Prefer labels which leave the estimated route visible.
    const covered=([l,t])=>routeSamples.reduce((n,p)=>n+Number(p.x>l-3&&p.x<l+bw+3&&p.y>t-3&&p.y<t+bh+3),0);
    candidates.sort((a,b)=>covered(a)-covered(b));
    const [l,t]=candidates.find(([l,t])=>!rects.some(([a,b,r,d])=>l<r+4&&l+bw>a-4&&t<d+4&&t+bh>b-4)&&
      !anchors.some(q=>q.x>=l-10&&q.x<=l+bw+10&&q.y>=t-10&&q.y<=t+bh+10))??candidates[0];
    rects.push([l,t,l+bw,t+bh]);
    out+=`<g role="button" tabindex="0" data-place="${esc(a.id)}" aria-label="${esc(full)}" style="cursor:pointer"><title>${esc(full)}</title>`;
    if(!water){
      out+=circle(x,y,17,'transparent');
      if(hero)out+=circle(x,y,19,'#2483ff25','stroke="#1881ce" stroke-width="1.5" stroke-dasharray="4 4"');
      out+=circle(x,y,9,'white',`stroke="${col}" stroke-width="2.5"`)+circle(x,y,4.5,col);
    }
    out+=`<rect x="${l}" y="${t+2}" width="${bw}" height="${bh}" rx="7" fill="#4e79962b"/><rect x="${l}" y="${t}" width="${bw}" height="${bh}" rx="7" fill="#ffffff" fill-opacity=".95"/>`;
    out+=label(l+bw/2,t+20,name,water?'#287e9c':closed?col:'#1d3b4f',16);
    if(who)out+=label(l+bw/2,t+39,who,col,13);
    out+='</g>';
  }
  return out+'</svg>';
}
const issues={
  INVALID_ISLAND:'岛上地点缺少有效的岛屿或岸线。',
  REGION_RELATION:'区域方位需用东、西、南、北、附近或岛上关系。',
  REGION_CONFLICT:'当前区域的方向或可用空间相互冲突，保留地点清单。',
  UNKNOWN_RELATION_ENDPOINT:'连接的地点不在这张图中。',
  INVALID_HUB:'中心地点缺失或与水体、通道冲突。',
  FORM_CONFLICT:'同一范围出现了多种路网形态。',
  FORM_UNKNOWN:'未识别的路网形态。',
  BANK_AXIS_CONFLICT:'岸别与河流走向矛盾，请核对东西岸或南北岸。',
  WATER_ORDER_CONFLICT:'各水系的相对方位相互矛盾。',
  BANK_WITHOUT_WATER:'岸别缺少可见的水体记录。',
  AMBIGUOUS_WATER:'水体标识重复，请为每条水系分配独立地点。',
  COAST_DIRECTION_UNKNOWN:'尚未确认海岸哪一侧是水域。',
  INVALID_CROSSING:'跨越关系缺少对应的河流或运河。',
  DIRECTION_CONFLICT:'多个地点的方向关系相互矛盾。',
  LAYOUT_SEARCH_PENDING:'未能在本轮找到满足方位条件的空地。',
  REGION_WATER:'此区域暂只支持独立湖泊，水系尚待补全。',
  CITY_CAPACITY:'当前地形无法容纳所有地块。',
  NO_FEASIBLE_PLACEMENT:'现有岸别或方向不能同时满足。',
  LOCK_CONFLICT:'多个地点锁定了同一地块。'
};
export function caption(v){
  if(!v?.ok)return '暂时无法排图 · '+(issues[v?.reason?.split(':')[0]]??'请检查地点及空间线索。');
  if(v.city.regional){
    const sea=v.city.form==='ocean';
    const kind=sea?'航线':v.city.form==='mountain'?'山径':'小径';
    const note=sea?'海域示意，不可用于航海':'地形推定，无实测高程';
    const warning=v.city.pending.length?' · '+v.city.pending.length+' 条连接待核实':'';
    if(v.target)return (v.path?'橙线为计划'+kind+'，尚未到达':'已标记目标，'+kind+'未知或不通')+' · '+note+warning;
    if(v.via)return (v.path?'蓝线为已知途经点之间的推测路线':'经过记录不足以还原路径')+' · '+note+warning;
    return note+' · 仅绘制有依据的'+kind+warning;
  }
  const pass=v.path?.passages.map(id=>v.city.anchors.find(p=>p.id===id)?.name).filter(Boolean);
  const route=pass?.length?' · '+pass.join(' → '):'';
  if(v.target)return v.path?'橙色虚线为计划路线，尚未到达'+route:'已标记目标，通路未知或已封闭';
  if(v.via)return v.path?'蓝色点线为估计走法'+route:'已记录途经地点，当前无法复原路径';
  return '地点来自剧情，未确认的街道仅供示意';
}
