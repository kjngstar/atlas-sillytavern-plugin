// Subdivide land in a single coordinate system shared with streets and buildings.
const axisNames=[['west','east'],['north','south']];
const dir=c=>c.value.replace(/_bank$/,'');
const cmp=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
function partition(waters,axis,length,margin,relations,rand){
  const [lo,hi]=axisNames[axis];
  const deps=new Map(waters.map(w=>[w.id,new Set()]));
  function before(a,b){if(deps.has(a)&&deps.has(b)&&a!==b)deps.get(b).add(a);}
  const groups=new Map();
  for(const r of relations){
    const d=dir(r),a=r.place_ref,b=r.other_ref;
    if(d!==lo&&d!==hi)continue;
    if(d===lo)before(a,b);else before(b,a);
    if(!r.value.endsWith('_bank'))continue;
    const g=groups.get(a)??[[],[]];
    g[Number(d===hi)].push(b);groups.set(a,g);
  }
  // A place on opposite banks determines the order of the rivers.
  for(const [right,left] of groups.values())for(const a of left)for(const b of right)before(a,b);
  const rivers=[];
  while(waters.length){
    const i=waters.findIndex(w=>!deps.get(w.id).size);
    if(i<0)throw Error('WATER_ORDER_CONFLICT');
    const [w]=waters.splice(i,1);
    for(const set of deps.values())set.delete(w.id);
    rivers.push(w);
  }
  let min=margin,max=length-margin;
  const buffer=19;
  for(const w of rivers.filter(w=>w.coast)){
    if(w.low){
      if(min!==margin)throw Error('DUPLICATE_COAST');
      w.lo=0;w.hi=Math.round(length*.19);min=w.hi+buffer;
    }else{
      if(max!==length-margin)throw Error('DUPLICATE_COAST');
      w.lo=Math.round(length*.81);w.hi=length;max=w.lo-buffer;
    }
    w.mid=(w.hi+w.lo)/2;
  }
  const inner=rivers.filter(w=>!w.coast);
  const dry=max-min-inner.reduce((n,w)=>n+2*(w.half+buffer),0);
  const weights=Array.from({length:inner.length+1},(_,i)=>.86+rand((axis?'y':'x')+'band'+i)*.28);
  const total=weights.reduce((x,y)=>x+y);
  const spans=[];
  for(const [i,w] of inner.entries()){
    const end=min+Math.round(dry*weights[i]/total);
    spans.push([min,end]);w.lo=end+buffer;w.hi=w.lo+2*w.half;w.mid=w.lo+w.half;min=w.hi+buffer;
  }
  spans.push([min,max]);
  if(spans.some(([a,b])=>b-a<82))throw Error('CITY_CAPACITY');
  return spans;
}

function lakeEdge(w,a){return 1+.07*Math.cos(3*a+w.phase)+.035*Math.sin(5*a-w.phase);}
function reserveLake(box,w,rand){
  const {a,b,c,d,side}=box;
  const gap=(n,k)=>Math.round(86+Math.max(0,n-306)*(.18+.16*rand(w.id+k)));
  const xs=[a,a+gap(c-a,'w'),c-gap(c-a,'e'),c],ys=[b,b+gap(d-b,'n'),d-gap(d-b,'s'),d];
  Object.assign(w,{left:xs[1],right:xs[2],top:ys[1],bottom:ys[2],cx:(xs[1]+xs[2])/2,cy:(ys[1]+ys[2])/2,
    rx:(xs[2]-xs[1])*.42-9,ry:(ys[2]-ys[1])*.42-9,phase:rand('shape'+w.id)*Math.PI*2});
  const sectors=[];
  for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(i!==1||j!==1)
    sectors.push({a:xs[i],b:ys[j],c:xs[i+1],d:ys[j+1],side:side+'L'+i+j});
  return sectors;
}

export function hydrology({cues,scale=1,local=false},rand){
  const relations=cues.filter(c=>c.kind==='relative');
  const banks=relations.filter(c=>c.value.endsWith('_bank'));
  const waters=cues.filter(c=>c.kind==='water').map(c=>{
    const id=c.place_ref??'@unnamed',coast=c.value==='coast',lake=c.value==='lake';
    const refs=banks.filter(r=>r.other_ref===id);
    if(coast&&!axisNames.flat().includes(c.wet_side))throw Error('COAST_DIRECTION_UNKNOWN');
    const axis=coast?Number(axisNames[1].includes(c.wet_side)):
      c.axis==='north_south'||c.axis!=='east_west'&&refs.some(r=>axisNames[0].includes(dir(r)))?0:1;
    if(!lake&&refs.some(r=>!axisNames[axis].includes(dir(r))))throw Error('BANK_AXIS_CONFLICT');
    return {id,ref:c.place_ref,kind:c.value,coast,lake,axis,low:axisNames[axis][0]===c.wet_side,half:c.value==='canal'?21:33};
  }).sort(cmp);
  const index=new Map(waters.map(w=>[w.id,w]));
  if(index.size!==waters.length)throw Error('AMBIGUOUS_WATER');
  if(banks.some(c=>!index.has(c.other_ref)))throw Error('BANK_WITHOUT_WATER');
  const lakes=waters.filter(w=>w.lake),bands=waters.filter(w=>!w.lake);
  const enclosed=cues.some(c=>c.kind==='setting'&&c.value==='enclosed'),margin=enclosed?50:cues.some(c=>c.kind==='form'&&c.value==='hillside')?46:26;
  const lengths=(local?[490,330]:[940,608]).map((n,i)=>{
    const count=bands.filter(w=>w.axis===i).length;
    return Math.ceil(Math.max(n*scale,margin*2+132*count+(count+1)*(lakes.length?312:108)));
  });
  const [width,height]=lengths;
  const [xs,ys]=lengths.map((size,i)=>partition(bands.filter(w=>w.axis===i),i,size,margin,relations,rand));
  // Streets and buildings retain their local geometry. Only the hillside
  // subdivision follows a slope. Do not warp the entire coordinate system.
  const point=(u,v)=>({x:u,y:v});
  const inverse=p=>[p.x,p.y];
  const offset=(p,w=bands[0])=>w?inverse(p)[w.axis]-w.mid:0;
  function contains(w,x,y){
    if(!w.lake){const n=w.axis?y:x;return n>w.lo&&n<w.hi;}
    const a=(x-w.cx)/w.rx,b=(y-w.cy)/w.ry;
    return Math.hypot(a,b)<lakeEdge(w,Math.atan2(b,a));
  }
  const wet=p=>{const [x,y]=inverse(p);return waters.some(w=>contains(w,x,y));};
  function sideOf({u,v},id){
    const w=index.get(id);
    if(!w)return [];
    if(w.lake)return [u<=w.left&&'west',u>=w.right&&'east',v<=w.top&&'north',v>=w.bottom&&'south'].filter(Boolean);
    const n=w.axis?v:u;
    return n>w.lo&&n<w.hi?[]:[axisNames[w.axis][Number(n>w.lo)]];
  }
  let sides=xs.flatMap(([a,c],i)=>ys.map(([b,d],j)=>({a,b,c,d,side:'S'+i+'-'+j})));
  for(const l of lakes){
    const related=relations.filter(r=>r.place_ref===l.ref&&bands.includes(index.get(r.other_ref))&&axisNames.flat().includes(dir(r)));
    const options=sides.filter(s=>s.c-s.a>=290&&s.d-s.b>=290&&related.every(r=>
      sideOf({u:(s.a+s.c)/2,v:(s.b+s.d)/2},r.other_ref).includes(dir(r))));
    if(!options.length)throw Error('CITY_CAPACITY');
    const score=s=>(s.c-s.a)*(s.d-s.b)*(.8+.4*rand(s.side+'lake'+l.id));
    const box=options.sort((a,b)=>score(b)-score(a))[0];
    sides=sides.flatMap(s=>s===box?reserveLake(s,l,rand):[s]);
  }
  const crossings=[];
  const bodies=waters.map(w=>{
    let pts,u,v;
    if(w.lake){
      u=w.cx;v=w.cy;
      pts=Array.from({length:96},(_,i)=>{
        const a=i*Math.PI/48,r=lakeEdge(w,a);
        return point(u+w.rx*r*Math.cos(a),v+w.ry*r*Math.sin(a));
      });
    }else{
      const span=w.axis?width:height,intervals=w.axis?xs:ys;
      const at=(s,q)=>w.axis?[s,q]:[q,s];
      const strip=q=>Array.from({length:101},(_,i)=>point(...at((span+64)*i/100-32,q)));
      pts=[...strip(w.lo===0?-32:w.lo),...strip(w.hi===lengths[w.axis]?w.hi+32:w.hi).reverse()];
      const longest=[...intervals].sort((a,b)=>b[1]-b[0]-a[1]+a[0])[0];
      [u,v]=at((longest[0]+longest[1])/2,w.mid);
      // Only dry frontages at both ends qualify for a possible crossing.
      if(!w.coast&&w.ref)for(const [a,b] of intervals){
        const n=Math.max(1,Math.floor((b-a)/115));
        for(let i=0;i<n;i++){
          const s=Math.round(a+(b-a)*(i+.5)/n);
          const [x,y]=at(s,w.mid);
          crossings.push({...point(x,y),u:x,v:y,slot:'cross:'+w.id+':'+s,waterId:w.id,ends:[at(s,w.lo-19),at(s,w.hi+19)]});
        }
      }
    }
    return {id:w.ref,kind:w.kind,pts,anchor:{...point(u,v),u,v}};
  });
  function shore({a,b,c,d}){
    const edges=[],u=(a+c)/2,v=(b+d)/2;
    for(const w of waters){
      const push=(x,y,du,dv)=>{
        let s=0;
        while(s<Math.max(width,height)&&!contains(w,x+s*du,y+s*dv))s+=2;
        if(!contains(w,x+(s+11)*du,y+(s+11)*dv))return;
        edges.push({waterId:w.id,doorAt:[x,y],jetty:point(x+(s+11)*du,y+(s+11)*dv)});
      };
      if(w.lake){
        if(v>w.top&&v<w.bottom){if(c===w.left)push(c,v,1,0);if(a===w.right)push(a,v,-1,0);}
        if(u>w.left&&u<w.right){if(d===w.top)push(u,d,0,1);if(b===w.bottom)push(u,b,0,-1);}
      }else if(!w.axis){
        if(c===w.lo-19)push(c,v,1,0);
        if(a===w.hi+19)push(a,v,-1,0);
      }else{
        if(d===w.lo-19)push(u,d,0,1);
        if(b===w.hi+19)push(u,b,0,-1);
      }
    }
    return edges;
  }
  return {local,scale,width,height,u:width,v:height,point,margin,enclosed,rand,sides,bodies,shore,sideOf,crossings,wet,offset,
    half:bands[0]?.half??0,water:bodies[0]?.pts??[]};
}
