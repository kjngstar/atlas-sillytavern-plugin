import {random,dist,byId} from './terrain.mjs';
import {surface} from './relief.mjs';

const axes={north:['y',-1],south:['y',1],east:['x',1],west:['x',-1]};
const bound=(x,a,b)=>Math.max(a,Math.min(b,x));
const at=(x,y)=>({x,y});

// Solve relative directions on the unprojected region. The generator never
// reads place names, planned destinations, actor positions or road closures.
function position(anchors,cues,width,height,rand){
  const by=new Map(anchors.map(p=>[p.id,p]));
  const relations=cues.filter(c=>c.kind==='relative');
  for(const c of relations){
    const a=by.get(c.place_ref),b=by.get(c.other_ref);
    if(!a||!b||a===b)throw Error('UNKNOWN_RELATION_ENDPOINT');
    if(c.value==='on'){
      if(b.role!=='island'||!['pier','harbor','lighthouse','camp','ruins','venue'].includes(a.role))throw Error('INVALID_ISLAND');
      a.parent=b.id;
    }else if(!Object.hasOwn(axes,c.value)&&c.value!=='near')throw Error('REGION_RELATION');
  }
  const group=p=>by.get(p.parent)??p;
  const fixed=anchors.filter(p=>!p.parent);
  const pairs=relations.filter(c=>c.value!=='on').map(c=>({
    a:group(by.get(c.place_ref)),b:group(by.get(c.other_ref)),axis:axes[c.value]
  }));
  const limit=p=>{p.x=bound(p.x,97,width-97);p.y=bound(p.y,86,height-86);};
  const gap=Math.min(204,Math.sqrt(width*height/fixed.length)*.69);
  let best,score=Infinity;
  for(let trial=0;trial<8;trial++){
    fixed.forEach((p,i)=>{
      const k=trial+'|'+p.id;
      p.x=110+(width-220)*rand(k+'x');p.y=95+(height-190)*rand(k+'y');
    });
    for(let iter=0;iter<160;iter++){
      for(let i=0;i<fixed.length;i++){
        const a=fixed[i];
        for(let j=0;j<i;j++){
          const b=fixed[j],d=Math.max(.001,dist(a,b));
          if(d>=gap)continue;
          const factor=(gap-d)*.46/d;
          const dx=(a.x-b.x)*factor,dy=(a.y-b.y)*factor;
          a.x+=dx;a.y+=dy;b.x-=dx;b.y-=dy;
        }
      }
      for(const {a,b,axis} of pairs){
        if(!axis){
          if(dist(a,b)>gap*1.15)for(const k of ['x','y']){
            const x=(a[k]-b[k])*.09;a[k]-=x;b[k]+=x;
          }
          continue;
        }
        const [key,sign]=axis;
        // Prefer the named bearing. Cool this bias before the final separation pass.
        const other=key==='x'?'y':'x';
        const adjust=(a[other]-b[other])*.044*Math.max(0,1-iter/120);
        a[other]-=adjust;b[other]+=adjust;
        const push=Math.max(0,Math.min(154,gap*.8)-(a[key]-b[key])*sign)*.5*sign;
        a[key]+=push;b[key]-=push;
      }
      for(const p of fixed)limit(p);
    }
    if(pairs.every(({a,b,axis})=>!axis||(a[axis[0]]-b[axis[0]])*axis[1]>45)&&
      fixed.every((a,i)=>fixed.slice(0,i).every(b=>dist(a,b)>115))){
      // Evaluate the entire set of bearings, not just the first valid arrangement.
      let loss=0;
      for(const {a,b,axis} of pairs){
        if(!axis){loss+=Math.max(0,dist(a,b)-gap)**2;continue;}
        const k=axis[0]==='x'?'y':'x';
        loss+=(a[k]-b[k])**2;
      }
      if(loss<score){
        score=loss;
        best=fixed.map(a=>at(a.x,a.y));
      }
      if(loss<=pairs.length*16**2||fixed.length>32)break;
    }
  }
  if(!best)throw Error('REGION_CONFLICT');
  fixed.forEach((a,i)=>Object.assign(a,best[i]));
}

// Pick a reachable cell at a coastal stop, never steer a ship to an
// island centroid. Other island POIs share its shoreline, not a new island.
function accessPoints(points,field,width,height){
  const {sea,coord,cell,blocked,nx,ny,heightmap}=field;
  const by=new Map(points.map(p=>[p.id,p]));
  const used=[];
  for(const a of points){
    if(sea&&a.role==='reef'||!sea&&a.role==='lake')continue;
    const center=by.get(a.parent)??a;
    let best=-1,bestCost=Infinity;
    const n=cell(center);
    for(let j=-26;j<=26;j++)for(let i=-26;i<=26;i++){
      const k=n+i+j*nx;
      if(k<0||k>=nx*ny||blocked[k])continue;
      const p=coord(k);
      const d=dist(center,p);
      if(d>126||p.x<14||p.x>width-14||p.y<14||p.y>height-14)continue;
      const coast=sea&&(a.parent||['harbor','island','pier','lighthouse','cape'].includes(a.role));
      if(coast&&heightmap[k]<.29)continue;
      const score=d+(coast?dist(at(width/2,height/2),p)*.58:0)+
        (used.some(q=>dist(q,p)<47)?300:0);
      if(score<bestCost){bestCost=score;best=k;}
    }
    if(best<0){
      if(a.parent)throw Error('INVALID_ISLAND');
      continue;
    }
    const p=coord(best);
    if(a.parent||sea&&!['island','anchorage'].includes(a.role))Object.assign(a,p);
    a.door=a.id;a.access=p;used.push(p);
  }
}

// A* on the same samples used by contour rendering. Diagonals cannot
// squeeze through blocked corners. A link is evidence, not a straight line.
export function trace(field,from,to){
  const {nx,ny,coord,cell,blocked,cost,heightmap,sea}=field;
  const start=cell(from),end=cell(to);
  if(blocked[start]||blocked[end])return null;
  const g=new Float64Array(nx*ny).fill(Infinity),parent=new Int32Array(nx*ny).fill(-1);
  const heap=[];
  function push(id,value){
    let i=heap.length;
    while(i>0){
      const j=(i-1)>>1;
      if(heap[j].value<=value)break;
      heap[i]=heap[j];i=j;
    }
    heap[i]={id,value};
  }
  function pop(){
    const top=heap[0],tail=heap.pop();
    if(heap.length){
      let i=0;
      while(2*i+1<heap.length){
        let j=i*2+1;
        if(j+1<heap.length&&heap[j+1].value<heap[j].value)j++;
        if(heap[j].value>=tail.value)break;
        heap[i]=heap[j];i=j;
      }
      heap[i]=tail;
    }
    return top.id;
  }
  const visited=new Uint8Array(nx*ny);
  g[start]=0;push(start,0);
  while(heap.length){
    const u=pop();
    if(visited[u])continue;
    if(u===end)break;
    visited[u]=1;
    const x=u%nx,y=Math.floor(u/nx);
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      if(x+i<1||x+i>=nx-1||y+j<1||y+j>=ny-1)continue;
      const v=u+i+j*nx;
      if(visited[v]||blocked[v]||i&&j&&(blocked[u+i]||blocked[u+j*nx]))continue;
      const slope=sea?0:Math.abs(heightmap[v]-heightmap[u])*24;
      const loss=g[u]+Math.hypot(i,j)*(cost[v]+slope);
      if(loss>=g[v])continue;
      parent[v]=u;g[v]=loss;
      push(v,loss+Math.hypot(v%nx-end%nx,Math.floor(v/nx)-Math.floor(end/nx)));
    }
  }
  if(!Number.isFinite(g[end]))return null;
  const path=[];
  for(let v=end;v>=0;v=parent[v])path.push(coord(v));
  path.reverse();
  // Traverse every touched cell. Point sampling can miss a sliver of reef
  // at a grid corner, even at four samples per step.
  function clear(a,b){
    let u=cell(a);
    const v=cell(b);
    const dx=v%nx-u%nx,dy=Math.floor(v/nx)-Math.floor(u/nx);
    const sx=Math.sign(dx),sy=Math.sign(dy)*nx;
    const limit=sea?.43:Math.max(heightmap[u],heightmap[v])+.06;
    const bad=k=>blocked[k]||k!==v&&heightmap[k]>limit;
    for(let ix=1,iy=1;u!==v;){
      const test=ix*Math.abs(dy)-iy*Math.abs(dx);
      if(test===0&&(bad(u+sx)||bad(u+sy)))return false;
      if(test<=0){u+=sx;ix+=2;}
      if(test>=0){u+=sy;iy+=2;}
      if(bad(u))return false;
    }
    return true;
  }
  const result=[path[0]];
  for(let i=0;i<path.length-1;){
    let j=Math.min(i+(sea?36:6),path.length-1);
    while(j>i+1&&!clear(path[i],path[j]))j--;
    result.push(path[j]);i=j;
  }
  return result;
}

export function landscape(input,form,closed){
  const {seed,places,cues}=input;
  const rand=k=>random(seed+'|'+form+'|'+k);
  const scale=Math.max(1,Math.sqrt(places.length/11));
  const width=10*Math.ceil(96*scale),height=10*Math.ceil(60*scale);
  const roles=new Map(cues.filter(c=>c.kind==='role').map(c=>[c.place_ref,c.value]));
  for(const c of cues.filter(c=>c.kind==='water')){
    if(c.value!=='lake'||!c.place_ref||form==='ocean')throw Error('REGION_WATER');
    roles.set(c.place_ref,'lake');
  }
  if(form!=='ocean'&&cues.some(c=>c.kind==='relative'&&c.value==='on'))throw Error('INVALID_ISLAND');
  const anchors=places.map(p=>({id:p.id,name:p.name,role:roles.get(p.id)??'venue'})).sort(byId);
  position(anchors,cues,width,height,rand);
  for(const a of anchors)if(!a.parent)a.origin=at(a.x,a.y);
  const field=surface({width,height,form,anchors,rand});
  accessPoints(anchors,field,width,height);
  const nodes=anchors.filter(a=>a.door).map(a=>({id:a.id,...a.access}));
  const edges=[],pending=[],by=new Map(anchors.map(a=>[a.id,a]));
  const links=new Map();
  for(const c of cues.filter(c=>c.kind==='link'))links.set(JSON.stringify([c.from_ref,c.to_ref].sort()),c);
  for(const c of links.values()){
    const a=by.get(c.from_ref),b=by.get(c.to_ref);
    if(!a||!b||a===b)throw Error('UNKNOWN_RELATION_ENDPOINT');
    if(c.value==='blocked')continue;
    if(c.value!==(field.sea?'sea_lane':'trail')||!a.access||!b.access){pending.push(c);continue;}
    const points=trace(field,a.access,b.access);
    if(!points||points.length<2){pending.push(c);continue;}
    edges.push({a:a.id,b:b.id,kind:c.value,id:JSON.stringify([a.id,b.id]),points,
      length:points.slice(1).reduce((s,p,i)=>s+dist(p,points[i]),0)});
  }
  return {ok:true,version:4,regional:true,form,width,height,scale,seed,anchors,nodes,closed,edges,pending,art:field.art,
    waterBodies:[],water:[],wall:[],buildings:[],greens:[],trees:[],contours:[],plazas:[]};
}
