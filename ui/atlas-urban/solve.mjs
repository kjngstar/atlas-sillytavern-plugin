import {landscape} from './landscape.mjs';
import {formPlan,fillLots} from './forms.mjs';
import {terrain,subdivide,dist,byId} from './terrain.mjs';
import {placeAnchors} from './anchors.mjs';

const key=(x,y)=>x+','+y;
function network(t,lines,anchors,polygonal){
  const nodes=new Map(),edges=[];
  function add(x,y){
    const id=key(x,y);
    if(!nodes.has(id))nodes.set(id,{id,u:x,v:y,...t.point(x,y)});
    return id;
  }
  for(const {a,b,c,d} of lines){add(a,b);add(c,d);}
  for(const s of anchors){
    if(s.role==='water')continue;
    if(s.crossing){
      const a=add(...s.ends[0]),b=add(...s.ends[1]);
      edges.push({a,b,kind:s.role,via:s.id,width:13});
      s.door=a;
    }else if(s.face)s.door=add(s.u,s.v);
    else {
      s.door=add(...s.doorAt);
      const [x,y]=s.doorAt;
      const k=polygonal?Math.min(.65,10/Math.hypot(x-s.u,y-s.v)):0;
      s.entry=polygonal?t.point(s.u+(x-s.u)*k,s.v+(y-s.v)*k):t.point(s.u+Math.sign(x-s.u)*17,s.v+Math.sign(y-s.v)*14);
    }
  }
  // Every junction and every entrance splits the actual parent road.
  const index=[new Map(),new Map()];
  for(const n of nodes.values()){
    for(const [axis,val] of [[0,n.u],[1,n.v]]){
      if(!index[axis].has(val))index[axis].set(val,[]);
      index[axis].get(val).push(n);
    }
  }
  // Hash vertices into tiles to split shared oblique roads and T junctions.
  const tiles=new Map();
  const tile=n=>Math.floor(n/96);
  if(polygonal)for(const p of nodes.values()){
    const id=key(tile(p.u),tile(p.v));
    if(!tiles.has(id))tiles.set(id,[]);
    tiles.get(id).push(p);
  }
  function segment(a,b,c,d){
    const candidates=[],dx=c-a,dy=d-b,len=Math.hypot(dx,dy);
    const epsilon=2e-5;
    for(let x=tile(Math.min(a,c)-epsilon);x<=tile(Math.max(a,c)+epsilon);x++)
      for(let y=tile(Math.min(b,d)-epsilon);y<=tile(Math.max(b,d)+epsilon);y++)
        for(const p of tiles.get(key(x,y))??[]){
          const u=p.u-a,v=p.v-b,dot=u*dx+v*dy;
          if(dot>=-epsilon*len&&dot<=len*(len+epsilon)&&Math.abs(u*dy-v*dx)<=epsilon*len)candidates.push(p);
        }
    return candidates.sort((p,q)=>(p.u-q.u)*dx+(p.v-q.v)*dy);
  }
  const seen=new Set();
  if(polygonal)lines.sort((a,b)=>b.width-a.width);
  for(const {a,b,c,d,width} of lines){
    const fixed=a===c;
    const list=polygonal?segment(a,b,c,d):index[fixed?0:1].get(fixed?a:b)
      .filter(p=>p.u>=a&&p.v>=b&&p.u<=c&&p.v<=d)
      .sort((p,q)=>p.u-q.u||p.v-q.v);
    for(let i=1;i<list.length;i++){
      const a=list[i-1].id,b=list[i].id,id=a<b?a+'>'+b:b+'>'+a;
      if(seen.has(id))continue;
      seen.add(id);edges.push({a,b,width,kind:'street'});
    }
  }
  for(const e of edges){
    e.id=e.a+'>'+e.b;
    const a=nodes.get(e.a),b=nodes.get(e.b);
    e.points=[a];
    const count=Math.ceil(dist(a,b)/24);
    for(let i=1;i<count;i++)e.points.push(t.point(a.u+(b.u-a.u)*i/count,a.v+(b.v-a.v)*i/count));
    e.points.push(b);
    e.length=e.points.slice(1).reduce((sum,p,i)=>sum+dist(p,e.points[i]),0);
    if(!e.via && e.points.some(p=>t.wet(p)))throw Error('ROAD_IN_WATER');
  }
  return {nodes:[...nodes.values()],edges};
}

function frontage(t,cells,anchors){
  const buildings=[],greens=[],trees=[];
  const named=new Map(anchors.map(p=>[p.slot,p]));
  const quad=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(([a,b])=>t.point(a,b));
  for(const {id,a,b,c,d} of cells){
    const s=named.get(id), rand=k=>t.rand(id+'|'+k);
    if(s){
      const w=['warehouse','station','academy','stage'].includes(s.role)?48:34;
      buildings.push({id:s.id,pts:quad(s.u-w/2,s.v-14,w,28)});
    }
    const green=s?.role==='park'||(!s&&rand('green')<.18);
    if(green)greens.push(quad(a+12,b+12,c-a-24,d-b-24));
    // Keep the entry strip and the whole assigned footprint clear.
    const nx=Math.max(1,Math.floor((c-a-24)/26)),ny=Math.max(1,Math.floor((d-b-24)/22));
    for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){
      const dx=(c-a-26)/nx,dy=(d-b-26)/ny;
      const x=a+13+i*dx,y=b+13+j*dy,tag=i+'/'+j;
      if(s&&(x<s.u+26&&x+dx>s.u-26||s.doorAt[0]!==s.u&&y<s.v+15&&y+dy>s.v-15))continue;
      if(green||rand(tag)<.17){
        for(let k=0;k<(green?3:1);k++)trees.push({...t.point(x+5+rand(tag+'x'+k)*(dx-10),y+5+rand(tag+'y'+k)*(dy-10)),r:3+rand(tag+k)*4});
      }else if(t.local?rand('infill'+tag)<.16:i===0||j===0||i===nx-1||j===ny-1||rand('inside'+tag)>.47){
        buildings.push({pts:quad(x+2,y+2,dx-4,dy-4),tone:rand('tone'+tag)});
      }
    }
  }
  return {buildings,greens,trees};
}

function boundary(t,anchors){
  if(!t.enclosed)return [];
  const m=t.margin-12,wall=[];
  for(const [side,from,to] of [['west',m,t.v-m],['east',m,t.v-m],['north',m,t.u-m],['south',m,t.u-m]]){
    const vertical=['west','east'].includes(side);
    const at=n=>vertical?t.point(side==='west'?m:t.u-m,n):t.point(n,side==='north'?m:t.v-m);
    let last=[];
    for(let i=from;i<=to;i++){
      const p=at(i);
      if(t.wet(p)||anchors.some(a=>a.face&&dist(p,a)<19)){if(last.length>1)wall.push(last);last=[];}
      else if(i%6===0||i===to)last.push(p);
    }
    if(last.length>1)wall.push(last);
  }
  return wall;
}

export function solveCity(raw){
  const places=[...raw.places].sort(byId);
  const cues=raw.cues.filter(c=>!['intent','via','cancel'].includes(c.kind));
  const closed=[...new Set(cues.filter(r=>r.kind==='access'&&r.value==='closed').map(r=>r.place_ref))].sort();
  try{
    if(!places.length||new Set(places.map(p=>p.id)).size!==places.length)throw Error('INVALID_MEMBERS');
    const seed=String(raw.seed??raw.mapId);
    const local=places.length<=4&&!cues.some(c=>['water','form','crossing','setting','biome'].includes(c.kind));
    const input={...raw,seed,places,cues,local};
    const biomes=cues.filter(c=>c.kind==='biome');
    if(biomes.length){
      if(biomes.length!==1||cues.some(c=>c.kind==='form'))throw Error('FORM_CONFLICT');
      if(!['mountain','wilderness','ocean'].includes(biomes[0].value))throw Error('FORM_UNKNOWN');
      return landscape(input,biomes[0].value,closed);
    }
    const forms=cues.filter(c=>c.kind==='form');
    if(forms.length>1)throw Error('FORM_CONFLICT');
    const form=forms[0]??{value:'grid'};
    if(!['radial','grid','organic','hillside'].includes(form.value))throw Error('FORM_UNKNOWN');
    if(form.place_ref&&(form.value!=='radial'||!places.some(p=>p.id===form.place_ref)||
      cues.some(c=>c.place_ref===form.place_ref&&['crossing','water'].includes(c.kind))))throw Error('INVALID_HUB');
    const polygonal=form.value!=='grid';
    let t,cells,lines,anchors,plazas=[],contours=[],scale=1;
    // Grow only when the existing land really has no room.
    for(let attempt=0;;attempt++){
      try{
        t=terrain({...input,scale});
        if(polygonal)({cells,lines,plazas,contours}=formPlan(t,cues,form));
        else ({cells,lines}=subdivide(t));
        const special=new Set(cues.filter(c=>c.kind==='water'||c.kind==='crossing'||t.enclosed&&c.kind==='role'&&c.value==='gate').map(c=>c.place_ref));
        if(places.filter(p=>!special.has(p.id)).length>cells.length)throw Error('CITY_CAPACITY');
        anchors=placeAnchors(input,t,cells);
        break;
      }catch(err){
        if(err.message!=='CITY_CAPACITY'||attempt>=7)throw err;
        scale*=1.32;
      }
    }
    const graph=network(t,lines,anchors,polygonal);
    const parcels=polygonal?fillLots(t,cells,anchors,form):frontage(t,cells,anchors);
    if(parcels.buildings.some(b=>b.pts.some(p=>t.wet(p))))throw Error('BUILDING_IN_WATER');
    return {ok:true,version:3,form:local?'local':form.value,plazas,contours,seed,scale:t.scale,width:t.width,height:t.height,anchors,closed,
      water:t.water,waterBodies:t.bodies,wall:boundary(t,anchors),...graph,...parcels};
  }catch(err){
    return {ok:false,reason:err.message,unplaced:places.map(p=>p.id)};
  }
}

// Read-only estimated paths. Never use this to create a SQL route or move a character.
export function previewPath(city,from,to,via=null){
  const start=city.anchors.find(a=>a.id===from),end=city.anchors.find(a=>a.id===to);
  if(!start?.door||!end?.door||[from,to].some(id=>city.closed.includes(id)))return null;
  const links=new Map(city.nodes.map(p=>[p.id,[]]));
  for(const e of city.edges){
    if(e.via&&city.closed.includes(e.via)||city.regional&&(city.closed.includes(e.a)||city.closed.includes(e.b)))continue;
    links.get(e.a).push({next:e.b,e,reverse:false});
    links.get(e.b).push({next:e.a,e,reverse:true});
  }
  // Track the mandatory crossing independently of other passages.
  const initial=(via?'0':'1')+start.door,goal='1'+end.door;
  const cost=new Map([[initial,0]]),prev=new Map(),pending=new Set([initial]);
  while(pending.size){
    let id;
    for(const n of pending)if(id===undefined||cost.get(n)<cost.get(id))id=n;
    pending.delete(id);
    if(id===goal)break;
    for(const {next,e,reverse} of links.get(id.slice(1))){
      const through=city.regional?next===via:e.via===via;
      if(via&&through&&id[0]==='1')continue;
      const dest=(id[0]==='1'||through?'1':'0')+next;
      const c=cost.get(id)+e.length;
      if(c>=(cost.get(dest)??Infinity))continue;
      cost.set(dest,c);prev.set(dest,{id,e,reverse});pending.add(dest);
    }
  }
  if(!cost.has(goal))return null;
  const parts=[];
  for(let id=goal;id!==initial;){
    const step=prev.get(id);
    parts.unshift(step);id=step.id;
  }
  return {estimated:true,points:[start.access??start,...parts.flatMap(({e,reverse})=>reverse?[...e.points].reverse():e.points),end.access??end],
    passages:parts.map(p=>p.e.via).filter(Boolean),edges:parts.map(p=>p.e.id)};
}
