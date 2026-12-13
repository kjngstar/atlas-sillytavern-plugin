// Land subdivision lives in the same unwarped coordinate system as water.
// Vertices are shared by parcel geometry and the street graph.
const round=n=>Math.round(n*1e5)/1e5;
const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const mix=(a,b,r)=>a.map((v,i)=>v+(b[i]-v)*r);
const rectangle=({a,b,c,d})=>[[a,b],[c,b],[c,d],[a,d]];
function sides(poly){
  return poly.map((p,i)=>[p,poly[(i+1)%poly.length]]);
}
function clearance([u,v],edges){
  return Math.min(...edges.map(([a,b])=>((b[0]-a[0])*(v-a[1])-(b[1]-a[1])*(u-a[0]))/length(a,b)));
}

// Clip by perpendicular bisectors of nearby sites. The resulting shared
// boundaries give an old town three-way junctions instead of a warped grid.
function oldTown(box,rand,emit){
  const {a,b,c,d}=box;
  const nx=Math.max(1,Math.round((c-a)/101)),ny=Math.max(1,Math.round((d-b)/97));
  const sites=[];
  for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){
    const k=i+'-'+j;
    sites.push([a+(i+.21+.58*rand(k+'x'))*(c-a)/nx,b+(j+.21+.58*rand(k+'y'))*(d-b)/ny]);
  }
  for(const p of sites){
    let poly=rectangle(box);
    for(const q of sites){
      if(p===q||length(p,q)>3*Math.hypot((c-a)/nx,(d-b)/ny))continue;
      const m=mix(p,q,.5),signed=s=>(s[0]-m[0])*(q[0]-p[0])+(s[1]-m[1])*(q[1]-p[1]);
      const next=[];
      for(const [x,y] of sides(poly)){
        const f=signed(x),g=signed(y);
        if(f<=0)next.push(x);
        if((f>0)!==(g>0))next.push(mix(x,y,f/(f-g)));
      }
      poly=next;
    }
    emit(poly,([x,y])=>length(x,y)>90?11:7);
  }
}

// Pick rays on the actual perimeter, including the four corners. Interpolate
// between the central plaza and the boundary so no sector enters the river.
function rings(box,rand,emit){
  const {a,b,c,d}=box,w=c-a,h=d-b;
  const center=[a+w*(.44+.12*rand('cx')),b+h*(.44+.12*rand('cy'))];
  const rays=[];
  for(const [p,q] of sides(rectangle(box))){
    const n=Math.max(1,Math.round(length(p,q)/(167+rand('step'+p)*52)));
    for(let i=0;i<n;i++)rays.push(mix(p,q,(i?i+.34*(rand('ray'+p+i)-.5):0)/n));
  }
  const radius=Math.min(78,Math.min(w,h)*.15);
  const plaza=rays.map(p=>mix(center,p,radius/length(center,p)));
  emit(plaza,()=>16,true);
  const count=Math.max(1,Math.round((Math.min(w,h)/2-radius)/92));
  let inner=plaza;
  for(let k=1;k<=count;k++){
    const f=k===count?1:(k+.16*(rand('ring'+k)-.5))/count;
    const outer=rays.map((p,i)=>mix(plaza[i],p,f));
    for(let i=0;i<rays.length;i++){
      const j=(i+1)%rays.length;
      emit([inner[i],outer[i],outer[j],inner[j]],(_,edge)=>edge%2?12:i%2?10:14);
    }
    inner=outer;
  }
}

// Contour streets with staggered, oblique climbs. Every strip shares its
// contour with the next one but has independently placed access lanes.
function terraces(box,rand,emit,t,contours){
  const {a,b,c,d}=box;
  const rows=Math.max(1,Math.round((d-b)/91));
  const phase=rand('slope')*Math.PI*2;
  const level=(x,y)=>y+Math.min(31,(d-b)*.06)*Math.sin(Math.PI*(y-b)/(d-b))*
    Math.sin(Math.PI*(x-a)/(c-a))*Math.sin(phase+6*(x-a)/(c-a));
  const samples=Math.ceil((c-a)/12);
  for(let y=b+12;y<d;y+=18){
    contours.push(Array.from({length:samples+1},(_,i)=>{
      const x=a+(c-a)*i/samples;
      return t.point(x,level(x,y));
    }));
  }
  // Consistent breakpoints on both sides of a contour prevent cracks.
  const n=Math.max(1,Math.round((c-a)/(137+rand('gap')*49)));
  const vertex=(i,j,y)=>{
    const x=i===0?a:i===n?c:a+(c-a)*(i+.27*(rand('j'+j+','+i)-.5)+.13*(j%2?-1:1))/n;
    return [x,level(x,y)];
  };
  let top=b;
  for(let j=0;j<rows;j++){
    const end=j===rows-1?d:b+(d-b)*(j+1+.22*(rand('h'+j)-.5))/rows;
    for(let i=1;i<=n;i++){
      emit([vertex(i-1,j,top),vertex(i,j,top),vertex(i,j+1,end),vertex(i-1,j+1,end)],(_,side)=>side%2?6:j%3===1?13:9);
    }
    top=end;
  }
}

export function formPlan(t,cues,form){
  const cells=[],lines=[],plazas=[],contours=[];
  const banks=cues.filter(c=>c.kind==='relative'&&c.place_ref===form.place_ref&&c.value.endsWith('_bank'));
  const area=s=>(s.c-s.a)*(s.d-s.b);
  const hub=form.value==='radial'?t.sides.filter(s=>banks.every(c=>
    t.sideOf({u:(s.a+s.c)/2,v:(s.b+s.d)/2},c.other_ref).includes(c.value.slice(0,-5))))
    .sort((a,b)=>area(b)-area(a))[0]:null;
  if(form.value==='radial'&&!hub)throw Error('NO_FEASIBLE_PLACEMENT');
  for(const box of t.sides){
    let index=0;
    const rand=k=>t.rand('form|'+box.side+'|'+k);
    function emit(raw,width,plaza=false){
      const pts=raw.map(p=>p.map(round));
      const poly=pts.filter((p,i)=>length(p,pts[(i+1)%pts.length])>1e-6);
      if(poly.length<3)return;
      const edges=sides(poly);
      const doors=[],gates=[],shores=[];
      for(const [i,edge] of edges.entries()){
        const [[a,b],[c,d]]=edge;
        lines.push({a,b,c,d,width:width(edge,i)});
        const [x,y]=mix(...edge,.5).map(round);
        if(length(...edge)<16)continue;
        const perimeter=a===c&&(a===box.a||a===box.c)||b===d&&(b===box.b||b===box.d);
        doors.push({pos:[x,y],size:length(...edge),perimeter});
        if(a===c||b===d){
          shores.push(...t.shore({a:x,b:y,c:x,d:y}));
          const face=x===t.margin?'west':x===t.u-t.margin?'east':y===t.margin?'north':y===t.v-t.margin?'south':null;
          if(face)gates.push([x,y,face]);
        }
      }
      const center=[0,1].map(i=>poly.reduce((s,p)=>s+p[i],0)/poly.length);
      const radius=clearance(center,edges);
      const id=form.value+'|'+box.side+'|'+index++;
      if(plaza)plazas.push(poly.map(p=>t.point(...p)));
      if(!doors.length||radius<13||plaza&&!form.place_ref)return;
      const [u,v]=center;
      // These are polygon frontages, never the bounding box of a polygon.
      // Prefer local streets over the city edge. Avoid routing an entire
      // journey around a block just to reach its outermost frontage.
      const doorCost=d=>length(center,d.pos)+.17*length(d.pos,[t.width/2,t.height/2])+
        (d.perimeter?90:0)-.08*Math.min(d.size,110);
      cells.push({id,poly,edges,u,v,radius,plaza,side:box.side,shores,gates,
        doorAt:doors.sort((a,b)=>doorCost(a)-doorCost(b))[0].pos});
    }
    if(box===hub){
      const coast=cues.find(c=>c.kind==='water'&&c.value==='coast')?.wet_side;
      const vertical=['west','east'].includes(coast);
      const [lo,hi,start,end]=vertical?['a','c','b','d']:['b','d','a','c'];
      const span=box[hi]-box[lo];
      // A waterfront has its own frontage. Connect the plaza's avenues to
      // the quay via shared junctions, without running rays to every pier.
      if(coast&&span>470&&box[end]-box[start]>300){
        const low=['west','north'].includes(coast);
        const depth=Math.round(span*(.26+.057*rand('quay')));
        const split=low?box[lo]+depth:box[hi]-depth;
        rings({...box,[low?lo:hi]:split},rand,emit);
        const rows=Math.round((box[end]-box[start])/122);
        for(let i=0;i<rows;i++){
          const boundary=j=>Math.round(box[start]+(box[end]-box[start])*j/rows);
          const begin=low?box[lo]:split;
          const middle=begin+Math.round(depth*.51);
          for(const [x,y] of [[begin,middle],[middle,begin+depth]]){
            emit(rectangle({[lo]:x,[hi]:y,[start]:boundary(i),[end]:boundary(i+1)}),()=>9);
          }
        }
      }else rings(box,rand,emit);
    }else if(form.value==='hillside')terraces(box,rand,emit,t,contours);
    else oldTown(box,rand,emit);
  }
  if(hub&&form.place_ref&&!cells.some(c=>c.plaza))throw Error('CITY_CAPACITY');
  return {cells,lines,plazas,contours};
}

export function fillLots(t,cells,anchors,form){
  const buildings=[],greens=[],trees=[];
  const named=new Map(anchors.map(a=>[a.slot,a]));
  for(const cell of cells){
    const {id,poly,edges,u,v,radius,plaza}=cell;
    if(plaza)continue;
    const s=named.get(id),rand=k=>t.rand(id+'|'+k);
    const green=s?.role==='park'||!s&&rand('park')<(form.value==='hillside'?.28:.1);
    const longest=[...edges].sort((a,b)=>length(...b)-length(...a))[0];
    const [[x,y],[xx,yy]]=longest;
    const co=(xx-x)/length(...longest),si=(yy-y)/length(...longest);
    const at=(a,b)=>[u+co*a-si*b,v+si*a+co*b];
    const quad=(a,b,w,h)=>[[a-w,b-h],[a+w,b-h],[a+w,b+h],[a-w,b+h]].map(([i,j])=>at(i,j));
    if(green)greens.push(poly.map(p=>t.point(...mix(p,[u,v],Math.min(.78,11/radius)))));
    const size=Math.min(17,(radius-7)*.73);
    if(s&&!green)buildings.push({id:s.id,pts:quad(0,0,size,size*.74).map(p=>t.point(...p))});
    const distance=Math.max(...poly.map(p=>length(p,[u,v])));
    const count=Math.ceil(distance/20);
    for(let i=-count;i<=count;i++)for(let j=-count;j<=count;j++){
      const a=23*i,b=20*j,k=i+'/'+j;
      const pos=at(a,b);
      if(clearance(pos,edges)<15)continue;
      if(s){
        if(Math.abs(a)<size+12&&Math.abs(b)<size+11)continue;
        const [du,dv]=s.doorAt;
        const dot=((pos[0]-u)*(du-u)+(pos[1]-v)*(dv-v))/((du-u)**2+(dv-v)**2);
        if(dot>0&&length(pos,mix([u,v],s.doorAt,dot))<16)continue;
      }
      if(green||rand('tree'+k)<.15){
        const p=at(a+rand('a'+k)*6-3,b+rand('b'+k)*6-3);
        trees.push({...t.point(...p),r:3+rand('r'+k)*4});
      }else{
        const corners=quad(a,b,7+rand('w'+k)*3,6+rand('h'+k)*2);
        if(corners.every(p=>clearance(p,edges)>8))
          buildings.push({pts:corners.map(p=>t.point(...p)),tone:rand('tone'+k)});
      }
    }
  }
  return {buildings,greens,trees};
}
