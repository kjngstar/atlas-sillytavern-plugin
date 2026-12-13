import type { AtomicGroup, Issue, ParsedOperation } from './atlas-ops-contract.ts';
import { emptyCompileResult, type CompileContext, type TableReadPort } from './atlas-ops-compile-types.ts';
import { resolveRef } from './atlas-ops-refs.ts';

type Cue = Record<string,string>;
type Saved = {cue:Cue; key:string; hash:string; publicStory:boolean};
const values:Record<string,string>={
  biome:'mountain wilderness ocean',link:'trail sea_lane blocked',
  form:'grid radial organic hillside',
  setting:'modern traditional coastal enclosed open',
  role:'station cafe archive newsroom office hospital museum park market inn pier warehouse lighthouse gate bridge stage academy workshop port_office venue summit pass forest camp ruins cave waterfall island reef harbor anchorage spring lake cape',
  relative:'north south east west near opposite along on north_bank south_bank east_bank west_bank',
  water:'river canal coast lake',crossing:'bridge ferry tunnel',access:'closed open'
};
const schema:Record<string,string>={
  biome:'value',link:'from_ref to_ref value',
  form:'value',setting:'value',role:'place_ref value',relative:'place_ref other_ref value',
  water:'value axis wet_side',crossing:'place_ref other_ref value',access:'place_ref value',
  intent:'actor_ref to_ref',cancel:'actor_ref to_ref',via:'actor_ref from_ref via_ref to_ref'
};
export const cueFields=[...new Set(['scope_ref','kind',...Object.values(schema).flatMap(s=>s.split(' '))])];

export function validCue(data:unknown):data is Cue {
  if(!data||typeof data!=='object'||Array.isArray(data))return false;
  const d=data as Cue;
  if(!Object.hasOwn(schema,d.kind))return false;
  const keys=['scope_ref','kind',...schema[d.kind].split(' ')];
  if((d.kind==='water'||d.kind==='form'&&d.value==='radial')&&Object.hasOwn(d,'place_ref'))keys.push('place_ref');
  if(keys.length!==Object.keys(d).length||!keys.every(k=>typeof d[k]==='string'&&/^\S+$/.test(d[k])))return false;
  if(values[d.kind]&&!values[d.kind].split(' ').includes(d.value))return false;
  if(d.kind==='water'){
    if(!['east_west','north_south','mixed','unknown'].includes(d.axis)||
      !['east','west','north','south','unknown'].includes(d.wet_side))return false;
    if(d.value!=='coast'&&d.wet_side!=='unknown'||['lake','coast'].includes(d.value)&&d.axis!=='unknown')return false;
  }
  return true;
}

export function compileCue(op:ParsedOperation,ctx:CompileContext){
  const r=emptyCompileResult(),d=op.value.data;
  function fail(code:string,message:string){
    r.issues.push({code,message,opId:op.opId,line:op.line,severity:'error',retryable:false,path:'$.data'});
    return r;
  }
  if(ctx.phase!=='observe'||!validCue(d)||op.value.ref)return fail('MAP_CUE_INVALID','空间线索仅允许当前观察批次及已声明字段');
  const source=ctx.sources.snapshot.find(s=>s.key===op.value.source);
  if(!source?.text.trim()||!source.hash||source.key.startsWith('recent:')||
    (d.actor_ref||d.kind==='access')&&source.kind!=='story')return fail('MAP_CUE_SOURCE','缺少当前来源或使用旧楼重放行动');
  const cue={...d};
  for(const k of Object.keys(d).filter(k=>k.endsWith('_ref'))){
    const resolved=resolveRef(d[k],k==='actor_ref'?'character':'location',ctx.scope,{opId:op.opId,line:op.line,field:k});
    if(!resolved.entry){r.issues.push(...resolved.issues);return r;}
    cue[k]=resolved.entry.id;
  }
  const refs=Object.entries(cue).filter(([k])=>k.endsWith('_ref')&&k!=='actor_ref').map(([,v])=>v);
  if(new Set(refs).size!==refs.length)return fail('MAP_CUE_SELF','关系两端不能相同');
  r.effects=[{type:'storyCue',opId:op.opId,cue,key:source.key,hash:source.hash,
    publicStory:source.kind==='story'&&source.key.startsWith('story:'),basis:ctx.basisFor?.(op)??{sources:[]}}];
  return r;
}
function identity(c:Cue){
  const {kind,scope_ref,place_ref,actor_ref,other_ref,value}=c;
  if(kind==='form'||kind==='biome')return JSON.stringify([scope_ref,'terrain']);
  if(kind==='link')return JSON.stringify([scope_ref,'link',...[c.from_ref,c.to_ref].sort()]);
  if(kind==='relative'&&value==='on')return JSON.stringify([scope_ref,'on',place_ref]);
  if(kind==='intent'||kind==='cancel')return JSON.stringify([scope_ref,actor_ref,'intent']);
  const subtype=kind==='setting'?(['enclosed','open'].includes(value)?'boundary':value):
    kind==='relative'?(['east','west'].includes(value)?'x':['north','south'].includes(value)?'y':value.endsWith('_bank')?'bank':value):'';
  return JSON.stringify([scope_ref,kind,place_ref,actor_ref,kind==='relative'?other_ref:null,subtype]);
}

// Relative bearings define a partial order per axis. Preserve prior evidence
// if an incoming sketch would introduce a cycle, including the inverse pair.
function orderEdge(c:Cue){
  if(c.kind!=='relative'||!['north','east','south','west'].includes(c.value))return;
  const axis=['north','south'].includes(c.value)?'y':'x';
  const [a,b]=['north','west'].includes(c.value)?[c.place_ref,c.other_ref]:[c.other_ref,c.place_ref];
  return {axis,a,b};
}
function contradicts(state:Map<string,Saved>,c:Cue){
  const edge=orderEdge(c);
  if(!edge)return false;
  const graph=new Map<string,string[]>();
  for(const {cue} of state.values()){
    const e=orderEdge(cue);
    if(!e||e.axis!==edge.axis)continue;
    if(!graph.has(e.a))graph.set(e.a,[]);
    graph.get(e.a)!.push(e.b);
  }
  const seen=new Set<string>(),stack=[edge.b];
  while(stack.length){
    const id=stack.pop()!;
    if(id===edge.a)return true;
    if(seen.has(id))continue;
    seen.add(id);
    for(const next of graph.get(id)??[])stack.push(next);
  }
  return false;
}
function records(frame:unknown):Saved[]{
  const list=(frame as {atlasStoryCuesV1?:Saved[]}|null)?.atlasStoryCuesV1;
  return Array.isArray(list)?list.filter(r=>validCue(r?.cue)):[];
}

// Experimental v3 storage. Merge after entity and scene groups settle, within
// the same candidate transaction. Never write generated coordinates as facts.
export function storyCueGroups(before:TableReadPort,after:TableReadPort,branch:string,turn:string,effects:Record<string,unknown>[],issues:Issue[],refreshScopes:string[]=[]){
  const groups:AtomicGroup[]=[];
  const batch=effects.filter(e=>e.type==='storyCue');
  const index=new Map<string,typeof batch>();
  for(const e of batch){
    const scope=(e.cue as Cue).scope_ref;
    if(!index.has(scope))index.set(scope,[]);
    index.get(scope)!.push(e);
  }
  for(const scope of refreshScopes)if(!index.has(scope))index.set(scope,[]);
  for(const [scope,items] of index){
    const container=after.selectOne('locations',branch,scope);
    const maps=after.selectWhere('maps',{branch_id:branch,status:'active',container_location_id:scope},2);
    const warn=(m:string,opId?:string)=>issues.push({code:'MAP_CUE_PENDING',message:m,opId,severity:'warning',retryable:false,path:'$.map.cue'});
    if(!container||!['city','district','region','natural'].includes(String(container.kind))||maps.length!==1){
      warn('缺少唯一的容器地图，未保存这批空间线索');continue;
    }
    const row=maps[0],frame=row.frame_json as Record<string,unknown>;
    const state=new Map(records(frame).map(r=>[identity(r.cue),r]));
    const accepted:typeof batch=[];
    let cleared=false;
    for(const [id,{cue}] of state){
      if(!cue.actor_ref)continue;
      const now=after.selectOne('characters',branch,cue.actor_ref);
      if(!now||now.status!=='active'||(cue.kind==='intent'&&now.location_id===cue.to_ref)||
        (cue.kind==='via'&&now.location_id!==cue.to_ref)){
        state.delete(id);cleared=true;
      }
    }
    for(const e of items){
      const c=e.cue as Cue;
      const regional=['region','natural'].includes(String(container.kind));
      if(regional&&c.kind==='form'){
        warn('城市街区形态应归属 city 或 district 范围',String(e.opId));continue;
      }
      if(!regional&&(c.kind==='biome'||c.kind==='link'||c.kind==='relative'&&c.value==='on')){
        warn('野外地貌应归属 region 或 natural 范围',String(e.opId));continue;
      }
      function member(id:string){
        const seen=new Set<string>();
        while(id&&!seen.has(id)){
          if(id===scope)return true;
          seen.add(id);
          const l=after.selectOne('locations',branch,id);
          if(!l||l.status!=='active'||l.mobility==='mobile'||l.kind==='city')return false;
          id=String(l.parent_location_id??'');
        }
        return false;
      }
      const actor=c.actor_ref&&after.selectOne('characters',branch,c.actor_ref);
      if(Object.entries(c).some(([k,id])=>k.endsWith('_ref')&&k!=='actor_ref'&&!member(id))||
        c.actor_ref&&!actor||c.kind==='via'&&(!actor||actor.location_id!==c.to_ref||
          before.selectOne('characters',branch,c.actor_ref)?.location_id!==c.from_ref)){
        warn('引用不在当前地图范围内，或途经记录和已提交位置不符',String(e.opId));continue;
      }
      if(c.kind==='intent'&&actor&&actor.location_id===c.to_ref)continue;
      if(String(e.opId).startsWith('sketch_')&&contradicts(state,c)){
        warn('简表方位与已知关系冲突，已跳过该行',String(e.opId));continue;
      }
      const id=identity(c),prior=state.get(id);
      if(c.kind==='cancel'){
        if(prior?.cue.to_ref!==c.to_ref)continue;
        state.delete(id);
      }else{
        if(prior&&prior.hash===e.hash&&JSON.stringify(prior.cue)===JSON.stringify(c))continue;
        state.set(id,{cue:c,key:String(e.key),hash:String(e.hash),publicStory:e.publicStory===true});
      }
      accepted.push(e);
    }
    if(!accepted.length&&!cleared)continue;
    const rowId=String(row.id),rowRev=Number(row.row_rev),opIds=accepted.map(e=>String(e.opId));
    if(!accepted.length)opIds.push('expire_cues_'+rowId);
    const basis=!accepted.length?{kind:'simulation',sources:[],causes:[],reason:'人物移动后清除已到达的意向和过期路线',verification:'causal',certainty:'confirmed'}:{...(accepted[0].basis as Record<string,unknown>),sources:accepted.flatMap(e=>(e.basis as {sources:unknown[]}).sources)};
    groups.push({id:'grp_cues_'+turn+'_'+rowId,opIds,dependsOn:[],readSet:[{table:'maps',rowId,rowRev}],
      mutations:[{table:'maps',rowId,before:row,after:{...row,row_rev:rowRev+1,updated_turn_id:turn,
        frame_json:{...frame,atlasStoryCuesV1:[...state.values()]}},sourceOpIds:opIds,basis}]});
  }
  return groups;
}

export function visibleCues(frame:unknown,scope:unknown,pov:boolean,visible:(kind:'location'|'character',id:string)=>boolean){
  return records(frame).filter(r=>r.cue.scope_ref===scope&&(!pov||r.publicStory===true&&
    Object.entries(r.cue).every(([k,v])=>!k.endsWith('_ref')||visible(k==='actor_ref'?'character':'location',v))))
    .map(r=>({...r.cue}));
}
