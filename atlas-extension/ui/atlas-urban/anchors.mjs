import {byId,dist} from './terrain.mjs';

function satisfies(c,a,b,t){
  if(c.value.endsWith('_bank'))return t.sideOf(a,c.other_ref).includes(c.value.slice(0,-5));
  if(!b)return true;
  switch(c.value){
    case 'east':return a.x>b.x+40;
    case 'west':return a.x<b.x-40;
    case 'north':return a.y<b.y-40;
    case 'south':return a.y>b.y+40;
    default:return true;
  }
}
const word=(v)=>({west:'east',east:'west',north:'south',south:'north'})[v];

// Check capacity per bank before positional backtracking.
function hasCapacity(options){
  const owner=new Map();
  function allocate(option,seen){
    for(const {slot} of option.candidates){
      if(seen.has(slot))continue;
      seen.add(slot);
      if(!owner.has(slot)||allocate(owner.get(slot),seen)){
        owner.set(slot,option);return true;
      }
    }
    return false;
  }
  return options.every(o=>allocate(o,new Set()));
}

export function placeAnchors(input,t,cells){
  const {places,cues,previous}=input;
  const roles=new Map(cues.filter(c=>c.kind==='role').map(c=>[c.place_ref,c.value]));
  const crossings=cues.filter(c=>c.kind==='crossing').sort((a,b)=>byId({id:a.place_ref},{id:b.place_ref}));
  const occupied=new Map();
  for(const w of t.bodies){
    if(!w.id)continue;
    const place=places.find(p=>p.id===w.id);
    if(!place)throw Error('UNKNOWN_WATER');
    occupied.set(w.id,{...w.anchor,id:w.id,name:place.name,role:'water'});
  }
  const waterIds=new Set(occupied.keys());
  const relations=cues.filter(c=>c.kind==='relative');
  const ids=new Set(places.map(p=>p.id));
  if(relations.some(c=>!ids.has(c.place_ref)||!ids.has(c.other_ref)||c.place_ref===c.other_ref))throw Error('UNKNOWN_RELATION_ENDPOINT');
  if(crossings.some(c=>!ids.has(c.place_ref)||waterIds.has(c.place_ref)||!t.crossings.some(s=>s.waterId===c.other_ref)))throw Error('INVALID_CROSSING');
  for(const r of relations){
    const a=occupied.get(r.place_ref),b=occupied.get(r.other_ref);
    if(a&&b&&!satisfies(r,a,b,t))throw Error('WATER_ORDER_CONFLICT');
  }
  const old=new Map((previous?.anchors??[]).map(a=>[a.id,a.slot]));
  const taken=new Set();
  const hub=cues.find(c=>c.kind==='form'&&c.value==='radial')?.place_ref;
  const slots=cells.map(({a,b,c,d,side,id,poly,u:x,v:y,doorAt,shores,plaza})=>{
    if(poly)return {...t.point(x,y),slot:id,u:x,v:y,side,shores,doorAt,plaza};
    const u=(a+c)/2,v=(b+d)/2;
    return {...t.point(u,v),slot:id,u,v,side,shores:t.shore({a,b,c,d}),doorAt:[u,b]};
  });
  const edgeSlots=[];
  for(const cell of cells){
    const {a,b,c,d}=cell;
    for(const [u,v,edge] of cell.gates??[[a,(b+d)/2,'west'],[c,(b+d)/2,'east'],[(a+c)/2,b,'north'],[(a+c)/2,d,'south']]){
      if(u!==t.margin&&u!==t.u-t.margin&&v!==t.margin&&v!==t.v-t.margin)continue;
      const face=edge;
      edgeSlots.push({...t.point(u,v),u,v,slot:'gate'+cell.id+face,side:cell.side,face});
    }
  }
  const bridgeSlots=t.crossings;
  const arrivals=new Map(places.map(p=>[p.id,p.arrival??0]));
  const options=places.filter(p=>!waterIds.has(p.id)).map(p=>{
    const cross=crossings.find(c=>c.place_ref===p.id);
    const role=cross?.value??roles.get(p.id)??'venue';
    const rel=relations.filter(c=>c.place_ref===p.id||c.other_ref===p.id);
    const source=cross?bridgeSlots.filter(s=>s.waterId===cross.other_ref):role==='gate'&&t.enclosed?edgeSlots:slots;
    const shoreRef=rel.find(c=>c.place_ref===p.id&&waterIds.has(c.other_ref)&&c.value==='along')?.other_ref??
      rel.find(c=>c.place_ref===p.id&&c.value.endsWith('_bank'))?.other_ref;
    const shoreFor=s=>s.shores?.find(f=>!shoreRef||f.waterId===shoreRef);
    const candidates=source.filter(s=>(!hub||!!s.plaza===(hub===p.id))&&
      (role!=='pier'||!t.bodies.length||shoreFor(s))&&
      rel.every(c=>!c.value.endsWith('_bank')||c.place_ref!==p.id||satisfies(c,s,null,t))&&
      (!p.lockSlot||s.slot===p.lockSlot));
    const priority=rel.filter(r=>arrivals.get(r.place_ref)<=(p.arrival??0)&&arrivals.get(r.other_ref)<=(p.arrival??0)).length;
    return {p,role,rel,candidates,cross,shoreFor,priority};
  }).sort((a,b)=>(a.p.arrival??0)-(b.p.arrival??0)||Number(old.has(b.p.id))-Number(old.has(a.p.id))||
    a.candidates.length-b.candidates.length||b.priority-a.priority||byId(a.p,b.p));
  if(options.some(o=>!o.candidates.length))throw Error('NO_FEASIBLE_PLACEMENT');
  if(!hasCapacity(options))throw Error(options.some(o=>o.p.lockSlot)?'LOCK_CONFLICT':'CITY_CAPACITY');

  const accepts=({p,rel},s)=>rel.every(c=>{
    if(c.value.endsWith('_bank'))return true;
    const a=c.place_ref===p.id?s:occupied.get(c.place_ref);
    const b=c.other_ref===p.id?s:occupied.get(c.other_ref);
    return !a||!b||satisfies(c,a,b,t);
  });
  // Cache distances to the occupied set. Backtracking restores only the
  // changed entries, avoiding a scan over all POIs for every candidate.
  const pool=[...slots,...edgeSlots,...bridgeSlots];
  const nearestBySlot=new Map();
  let visits=0;
  function search(i){
    if(i===options.length)return true;
    if(++visits>Math.max(2500,options.length*100))throw Error('LAYOUT_SEARCH_PENDING');
    const option=options[i],{p,role,rel,candidates,cross}=option;
    function score(s){
      let cost=old.get(p.id)===s.slot?-10000:0;
      for(const c of rel){
        const other=occupied.get(c.place_ref===p.id?c.other_ref:c.place_ref);
        if(other&&['near','opposite','along'].includes(c.value))cost+=dist(other,s)*3;
        const facing=c.place_ref===p.id?c.value:word(c.value);
        if(s.face&&facing===s.face)cost-=600;
        if(c.value==='along'&&s.shores?.some(f=>f.waterId===c.other_ref))cost-=300;
      }
      const border=Math.min(s.x,s.y,t.width-s.x,t.height-s.y);
      const nearest=nearestBySlot.get(s)??270;
      return cost-Math.min(border,180)*.7-nearest*.65+t.rand(p.id+'|'+s.slot)*115;
    }
    const ordered=candidates.filter(s=>!taken.has(s.slot)&&accepts(option,s))
      .map(s=>[score(s),s]).sort((a,b)=>a[0]-b[0]);
    for(const [,s] of ordered){
      const {shores,...slot}=s;
      const frontage=role==='pier'?option.shoreFor(s):null;
      occupied.set(p.id,{...slot,...frontage,id:p.id,name:p.name,role,crossing:!!cross});
      taken.add(s.slot);
      const undo=[];
      for(const other of pool){
        const oldDistance=nearestBySlot.get(other)??270;
        if(Math.abs(s.x-other.x)>=oldDistance||Math.abs(s.y-other.y)>=oldDistance)continue;
        const d=dist(s,other);
        if(d<oldDistance){undo.push([other,oldDistance]);nearestBySlot.set(other,d);}
      }
      if(search(i+1))return true;
      for(const [other,oldDistance] of undo)nearestBySlot.set(other,oldDistance);
      taken.delete(s.slot);occupied.delete(p.id);
    }
    return false;
  }
  // Avoid factorial backtracking for contradictory directions.
  for(const axis of [['east','west'],['north','south']]){
    const deps=new Map();
    for(const r of relations.filter(c=>axis.includes(c.value))){
      const [a,b]=r.value===axis[0]?[r.place_ref,r.other_ref]:[r.other_ref,r.place_ref];
      if(!deps.has(a))deps.set(a,[]);
      deps.get(a).push(b);
    }
    const active=new Set(),done=new Set();
    function visit(id){
      if(done.has(id))return;
      if(active.has(id))throw Error('DIRECTION_CONFLICT:'+id);
      active.add(id);for(const other of deps.get(id)??[])visit(other);
      active.delete(id);done.add(id);
    }
    for(const id of deps.keys())visit(id);
  }
  if(!search(0))throw Error('NO_FEASIBLE_PLACEMENT');
  return [...occupied.values()].sort(byId);
}
