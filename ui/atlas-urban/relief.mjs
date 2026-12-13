// A sampled scalar field in schematic units. Contours and exclusion masks
// share the same samples. No sampled height or depth is a measured fact.
const mix=(x,y,t)=>x+(y-x)*t;
const ease=t=>t*t*(3-2*t);
function noise(rand,k,period,width,height){
  const nx=Math.ceil(width/period)+2,ny=Math.ceil(height/period)+2;
  const z=Float32Array.from({length:nx*ny},(_,i)=>rand(k+'|'+i)*2-1);
  return (x,y)=>{
    x/=period;y/=period;
    const i=Math.floor(x),j=Math.floor(y),a=ease(x-i),b=ease(y-j),p=i+j*nx;
    return mix(mix(z[p],z[p+1],a),mix(z[p+nx],z[p+nx+1],a),b);
  };
}

// Marching squares. Keys are lattice edges, independent of floating point
// intersections. A dry one-cell border closes contours at the viewport.
function isoline(field,nx,ny,step,h){
  const links=new Map(),coords=new Map();
  const join=(a,b)=>{
    if(!links.has(a))links.set(a,[]);
    if(!links.has(b))links.set(b,[]);
    links.get(a).push(b);links.get(b).push(a);
  };
  for(let y=-1;y<ny;y++)for(let x=-1;x<nx;x++){
    const k=y*nx+x;
    const a=x<0||y<0?-2:field[k],b=x===nx-1||y<0?-2:field[k+1];
    const c=x===nx-1||y===ny-1?-2:field[k+nx+1],d=x<0||y===ny-1?-2:field[k+nx];
    const m=Number(a>=h)+2*Number(b>=h)+4*Number(c>=h)+8*Number(d>=h);
    if(m===0||m===15)continue;
    const ids=[];
    const edge=(i,j,v,p,q)=>{
      if((p<h)===(q<h))return;
      const id=((j+1)*(nx+2)+(i+1))*2+v;
      ids.push(id);
      if(coords.has(id))return;
      const f=(h-p)/(q-p);
      const u=i+(v?0:f),w=j+(v?f:0);
      coords.set(id,[(i<0?-1:i===nx-1?nx:u)*step,(j<0?-1:j===ny-1?ny:w)*step]);
    };
    edge(x,y,0,a,b);edge(x+1,y,1,b,c);edge(x,y+1,0,d,c);edge(x,y,1,a,d);
    if(ids.length===4){
      if((a>=h)===((a+b+c+d)/4>=h))join(ids[0],ids[1]),join(ids[2],ids[3]);
      else join(ids[0],ids[3]),join(ids[1],ids[2]);
    }else join(ids[0],ids[1]);
  }
  const paths=[];
  for(const start of links.keys()){
    let id=start;
    const pts=[];
    while(links.has(id)){
      const [a,b]=links.get(id);
      pts.push(coords.get(id));links.delete(id);
      id=links.has(a)?a:b;
    }
    if(pts.length<4)continue;
    paths.push('M'+pts.map(([x,y])=>+x.toFixed(1)+','+(+y.toFixed(1))).join('L')+'Z');
  }
  return paths.join('');
}

export function surface({width,height,form,anchors,rand}){
  const sea=form==='ocean',mount=form==='mountain';
  const step=Math.max(5,Math.ceil(Math.max(width,height)/300));
  const nx=Math.ceil(width/step)+1,ny=Math.ceil(height/step)+1;
  const coord=id=>({x:id%nx*step,y:Math.floor(id/nx)*step});
  const cell=({x,y})=>Math.round(y/step)*nx+Math.round(x/step);
  const layer=(name,r)=>noise(rand,name,r,nx*step,ny*step);
  const wide=layer('wide',176),mid=layer('mid',81),fine=layer('fine',31),grain=layer('grain',13);
  const forest=layer('forest',76);
  const shelf=layer('shelf',57),inlet=layer('inlet',34);
  const heightmap=new Float32Array(nx*ny),water=new Float32Array(nx*ny);
  const blocked=new Uint8Array(nx*ny),cost=new Float32Array(nx*ny),trees=[],rocks=[],waves=[];
  const features=anchors.filter(a=>!a.parent).map(a=>{
    const angle=rand(a.id+'rot')*Math.PI;
    const radius=sea?(a.role==='reef'?42:a.role==='island'?92:73):a.role==='lake'?62:113;
    return {...a,cs:Math.cos(angle),sn:Math.sin(angle),rx:radius*(.91+.28*rand(a.id+'size')),ry:radius*(.57+.33*rand(a.id+'ratio'))};
  });
  for(let i=0;i<heightmap.length;i++){
    const {x,y}=coord(i);
    const detail=mid(x,y)*.13+fine(x,y)*.07+grain(x,y)*.028;
    let z=sea?.075+wide(x,y)*.06+detail*.32:(mount?.39:.28)+wide(x,y)*(mount?.29:.18)+detail;
    let wet=0,woods=forest(x,y),crag=false;
    // Modulate only the coasts. The centre of a named island stays on land.
    const shore=sea?.35*shelf(x,y)+.18*inlet(x,y)+.08*grain(x,y):0;
    for(const a of features){
      const dx=x-a.x,dy=y-a.y;
      const r=((dx*a.cs+dy*a.sn)/a.rx)**2+((dy*a.cs-dx*a.sn)/a.ry)**2;
      if(r>10)continue;
      const bump=Math.exp(-r);
      if(sea){
        if(!['harbor','island','reef','pier','lighthouse','cape'].includes(a.role))continue;
        const reef=a.role==='reef',base=reef?.405:.92;
        const radius=reef?r:r*Math.max(.51,1+shore*1.36);
        const shoal=.04+base*Math.exp(-radius*.78)+detail*Math.exp(-r*.28);
        z=Math.max(z,reef?Math.min(.46,shoal):shoal);
        if(reef&&r<1.05){
          crag=true;
          if(rand('rock'+i)<.13)rocks.push({x,y,r:1+rand('rock-size'+i)*3});
        }
      }else if(a.role==='lake'){
        wet=Math.max(wet,1-r+detail*1.4+.22*inlet(x,y)+.16*shelf(x,y));
      }else if(a.role==='summit')z+=.73*bump;
      else if(a.role==='pass')z-=.26*bump;
      else if(a.role==='forest')woods+=1.15*bump;
      else if(['camp','inn','ruins'].includes(a.role))z-=.13*bump;
    }
    heightmap[i]=z;water[i]=wet;
    blocked[i]=Number(sea?crag||z>=.435:wet>.015);
    cost[i]=sea?1+Math.max(0,z-.22)*7:1+Math.max(0,z-.35)*2.6+Math.max(0,woods)*.2;
    if(sea&&z<.18&&rand('wave'+i)<.0045)waves.push({x,y});
    if((sea?z>.66:wet===0&&z<.64&&woods>.06)&&rand('tree'+i)<(sea?.074:.047)){
      trees.push({x:x+rand('tx'+i)*4-2,y:y+rand('ty'+i)*4-2,r:3+rand('tr'+i)*4});
    }
  }
  const palette=sea?[
    [.12,'#80c5d9'],[.2,'#9edce1'],[.29,'#b9e9e5'],[.38,'#d2f1e9'],[.48,'#fff0ca'],[.545,'#c5dfa8'],[.635,'#a4cf95'],[.74,'#83b98d'],[.86,'#6ca382']
  ]:mount?[
    [.12,'#c2dcc1'],[.21,'#b2d0ab'],[.30,'#a3c49b'],[.39,'#b6c99c'],[.48,'#cdd0a6'],[.57,'#ddd2af'],[.66,'#d5c4a8'],[.75,'#c8b59e'],[.84,'#b7aa9e'],[.93,'#dddad1'],[1.02,'#f8fbf9']
  ]:[
    [.07,'#deebc5'],[.16,'#cfe4b2'],[.25,'#bfdca7'],[.34,'#aed19c'],[.43,'#9fc38f'],[.52,'#b9c897'],[.61,'#d1cea5'],[.7,'#e0d2af']
  ];
  const bands=[];
  const add=(values,h,color,stroke,weight)=>{
    const d=isoline(values,nx,ny,step,h);
    if(d)bands.push({d,color,stroke,weight});
  };
  for(const [h,color] of palette){
    add(heightmap,h,color,sea?(h===.48?'#f9ffff':'#387b882e'):'#6d684d4a',h===.48&&sea?2.4:1);
    if(!sea)add(heightmap,h+.045,'none','#6d684d35',.7);
  }
  if(!sea){
    add(water,.025,'#99d5da','#f3f9ed',3);
    add(water,.32,'#76bdce','#5fa0af66',1);
    add(water,.65,'#5daac2','none',0);
  }
  return {nx,ny,step,coord,cell,blocked,cost,heightmap,sea,
    art:{base:sea?'#6ab2d0':mount?'#d1e6ce':'#edf0d3',bands,trees,rocks,waves}};
}
