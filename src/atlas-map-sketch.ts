/** Short, observation-only input. Emit ordinary operations before reference
 * allocation so the regular validation, source tracking and rollback apply. */
import type {Issue,ModelOperation,ParsedOperation,SourceSnapshotEntry} from './atlas-ops-contract.ts';
import type {KnownRef} from './atlas-sql-refs.ts';
import type {TableReadPort} from './atlas-ops-compile-types.ts';
import {sha256HexSync} from './atlas-db-envelope.ts';

type Context={tables:TableReadPort;branch:string;refs:readonly KnownRef[];sources:readonly SourceSnapshotEntry[]};
type Entity={ref:string;name:string;aliases:string[];parent?:string;kind:string;actor:boolean;mobile?:boolean;hero?:boolean};
type Row=Record<string,unknown>;
const clean=(x:unknown)=>typeof x==='string'?x.trim():'';
const list=(x:unknown):unknown[]=>Array.isArray(x)?x:[];
const record=(x:unknown):Row=>x&&typeof x==='object'&&!Array.isArray(x)?x as Row:{};
const names=(v:unknown)=>{
  if(typeof v==='string'){try{v=JSON.parse(v);}catch{return [];}}
  return list(v).map(clean).filter(Boolean);
};
const lookup=(map:Record<string,string>,v:string)=>Object.hasOwn(map,v)?map[v]:Object.values(map).includes(v)?v:'';
const biomes={山区:'mountain',山地:'mountain',雪山:'mountain',山脉:'mountain',山谷:'mountain',原野:'wilderness',荒野:'wilderness',野外:'wilderness',森林:'wilderness',草原:'wilderness',海洋:'ocean',海域:'ocean',群岛:'ocean'};
const cities={城市:'city',城镇:'city',小镇:'city',村庄:'city',港城:'city',街区:'district'};
const forms={棋盘:'grid',网格:'grid',放射:'radial',老城:'organic',山城:'hillside'};
const roles={山峰:'summit',雪峰:'summit',山口:'pass',隘口:'pass',森林:'forest',树林:'forest',营地:'camp',遗址:'ruins',遗迹:'ruins',洞穴:'cave',泉水:'spring',温泉:'spring',瀑布:'waterfall',湖泊:'lake',湖:'lake',岛屿:'island',海岛:'island',岛:'island',港口:'harbor',海港:'harbor',锚地:'anchorage',礁石:'reef',暗礁:'reef',灯塔:'lighthouse',海岬:'cape',码头:'pier',客栈:'inn',旅馆:'inn',车站:'station',市场:'market',公园:'park',书院:'academy',广场:'venue',医院:'hospital',商铺:'venue',建筑:'venue',其他:'venue'};
const axes:Record<string,string>={东:'east',西:'west',南:'south',北:'north',附近:'near',岛上:'on',位于岛上:'on',对面:'opposite'};
const links={小径:'trail',山径:'trail',山路:'trail',道路:'trail',陆路:'trail',航线:'sea_lane',海路:'sea_lane',封闭:'blocked',封锁:'blocked',阻断:'blocked'};
const roleHints:[RegExp,string][]=[
  [/锚地$/,'anchorage'],[/[礁]$/,'reef'],[/岛$/,'island'],[/港$/,'harbor'],[/峰$/,'summit'],[/(山口|隘口)$/,'pass'],[/林$/,'forest'],[/营地$/,'camp'],[/(湖|潭)$/,'lake'],[/洞穴$/,'cave'],[/遗[址迹]$/,'ruins'],[/温泉$/,'spring'],[/公园$/,'park'],[/(客栈|旅馆)$/,'inn']
];
function place(raw:unknown){
  const obj=record(raw);
  const name=clean(typeof raw==='string'?raw:Array.isArray(raw)?raw[0]:obj.名称??obj.name);
  const type=clean(Array.isArray(raw)?raw[1]:obj.类型??obj.type);
  return {name,type,role:lookup(roles,type)};
}
function same(e:Entity,n:string){return e.ref===n||e.name===n||e.aliases.includes(n);}
function catalog(ctx:Context,ops:ParsedOperation[]){
  const entities:Entity[]=[];
  const idMap=new Map(ctx.refs.map(r=>[r.id,r.alias]));
  for(const r of ctx.refs){
    if(r.kind!=='location'&&r.kind!=='character')continue;
    const actor=r.kind==='character';
    const row=ctx.tables.selectOne(actor?'characters':'locations',ctx.branch,r.id);
    if(!row||row.status!=='active')continue;
    entities.push({ref:r.alias,actor,name:clean(row.name),kind:clean(row.kind),aliases:names(row.aliases_json),
      parent:row.parent_location_id?idMap.get(String(row.parent_location_id))??'!unknown':undefined,
      mobile:row.mobility==='mobile',hero:row.role==='protagonist'});
  }
  for(const {value:v} of ops){
    if(!v.ref?.startsWith('new:')||!['location.upsert','character.upsert'].includes(v.op)||!clean(v.data?.name))continue;
    entities.push({ref:v.ref,name:clean(v.data?.name),kind:clean(v.data?.kind),parent:clean(v.data?.parent_ref)||undefined,
      actor:v.op==='character.upsert',aliases:names(v.data?.aliases),mobile:v.data?.mobility==='mobile',hero:v.data?.role==='protagonist'});
  }
  return entities;
}

export function expandSketches(ops:ParsedOperation[],ctx:Context,issues:Issue[]):ParsedOperation[]{
  if(!ops.some(o=>o.value.op==='map.sketch'))return ops;
  const entities=catalog(ctx,ops);
  const reserved=new Set(ops.map(o=>o.value.ref));
  let seq=0;
  function allocate(){
    let ref;
    do{ref='new:sketch_'+(++seq);}while(reserved.has(ref));
    reserved.add(ref);
    return ref;
  }
  const output:ParsedOperation[]=[];
  const stories=ctx.sources.filter(s=>s.kind==='story'&&s.key.startsWith('story:')&&s.hash&&s.text.trim());
  for(const op of ops){
    if(op.value.op!=='map.sketch'){output.push(op);continue;}
    const d=op.value.data??{};
    const warn=(code:string,path:string,message:string)=>issues.push({code:'SKETCH_'+code,path:'$.data.'+path,
      line:op.line,message,severity:'warning',retryable:false});
    const story=op.value.source===undefined?(stories.length===1?stories[0]:undefined):stories.find(s=>s.key===op.value.source);
    if(!story){warn('SOURCE','source','无法唯一匹配当前正文，略过简表');continue;}
    const source=story.key,body=story.text;
    const emitted=new Set<string>();
    function emit(value:ModelOperation){
      const raw=JSON.stringify(value);
      if(emitted.has(raw))return;
      emitted.add(raw);
      const rawHash=sha256HexSync(raw);
      output.push({line:op.line,opId:'sketch_'+op.opId+'_'+emitted.size+'_'+rawHash.slice(0,8),rawHash,value});
    }
    const rows=list(d.地点??d.places).map(place);
    const env=clean(d.环境??d.biome);
    // Only infer a missing name from an explicit scene heading at the
    // beginning of the current paragraph. Never promote a made-up area.
    const heading=body.trim().match(/^(?:在|来到|走进|进入)?([\p{Script=Han}]{1,8}?(?:山地|山脉|山谷|海域|群岛|原野|荒野|草原|森林|城|镇|府))(?=里|中|内|，|。|的|有)/u)?.[1];
    const scope=clean(d.范围??d.区域??d.scope??op.value.ref)||
      (heading&&!rows.some(r=>r.name===heading)?heading:'');
    const existing=entities.filter(e=>!e.actor&&['region','natural','city','district'].includes(e.kind));
    const candidates=scope?existing.filter(e=>same(e,scope)):
      existing.filter(e=>e.kind!=='natural'&&body.includes(e.name));
    if(candidates.length>1){warn('AMBIGUOUS','范围','存在多个同名区域，请用已有引用');continue;}
    let root:Entity|undefined=candidates[0];
    const knownNames=rows.flatMap(r=>entities.filter(e=>!e.actor&&same(e,r.name)&&e.parent).map(e=>e.parent));
    if(!root&&!scope&&new Set(knownNames).size===1)root=existing.find(e=>e.ref===knownNames[0]);
    const areaName=root?.name??scope;
    if(!root&&(!scope||!body.includes(scope)||entities.some(e=>!e.actor&&same(e,scope)))){
      warn('SCOPE','范围','缺少可确认的区域名，未创建虚构容器');continue;
    }
    const rowRoles=rows.filter(r=>r.name&&body.includes(r.name)).map(r=>r.role||roleHints.find(([re])=>re.test(r.name))?.[1]||'');
    const hint=/海域|群岛|大洋/.test(areaName)||rowRoles.some(r=>['reef','island','anchorage'].includes(r))?'ocean':
      /山地|山脉|山谷|雪山/.test(areaName)||rowRoles.includes('summit')?'mountain':
      /原野|荒野|草原|森林/.test(areaName)||rowRoles.some(r=>['forest','camp','lake'].includes(r))?'wilderness':'';
    const city=lookup(cities,env);
    const form=lookup(forms,clean(d.形态??d.form));
    const urbanName=/(城|镇|府|市|村|街区)$/.test(areaName);
    const biome=lookup(biomes,env)||(!root&&!city&&!form&&!env&&!urbanName?hint:'');
    const regional=root?['region','natural'].includes(root.kind):!!biome;
    if((regional&&(city||form))||(!regional&&biome)||(!root&&!biome&&!city&&!form&&(!urbanName||env))){
      warn('ENVIRONMENT','环境','环境不明确或与已有范围冲突，保留旧图');continue;
    }
    if(!root){
      if(!rows.some(r=>r.name&&r.name!==scope&&body.includes(r.name))){
        warn('EMPTY','地点','未找到正文中可登记的地点');continue;
      }
      root={ref:allocate(),actor:false,name:scope,kind:regional?'region':city||'city',aliases:[]};
      entities.push(root);
      emit({op:'location.upsert',ref:root.ref,source,data:{name:scope,kind:root.kind}});
    }
    const scope_ref=root.ref;
    const cue=(kind:string,fields:Row)=>emit({op:'map.cue',source,data:{kind,scope_ref,...fields}});
    if(biome)cue('biome',{value:biome});
    const local=()=>entities.filter(e=>!e.actor&&e.parent===scope_ref&&!e.mobile);
    function resolve(n:string){
      const matches=local().filter(e=>same(e,n));
      return matches.length===1?matches[0]:undefined;
    }
    const byRole=new Map<string,string>();
    // Keep references to previous roles local to this scope. No role changes
    // are generated for a reference-only row in a subsequent turn.
    const existingScope=ctx.refs.find(r=>r.alias===scope_ref);
    if(existingScope){
      const map=ctx.tables.selectWhere('maps',{branch_id:ctx.branch,container_location_id:existingScope.id,status:'active'},2);
      if(map.length===1)for(const entry of list(record(map[0].frame_json).atlasStoryCuesV1)){
        const c=record(record(entry).cue);
        if(c.kind!=='role')continue;
        const ref=ctx.refs.find(r=>r.id===c.place_ref);
        if(ref)byRole.set(ref.alias,clean(c.value));
      }
    }
    const newRoles=new Set<string>();
    for(const [i,row] of rows.entries()){
      const {name,type}=row,path='地点['+i+']';
      if(!name||same(root,name)){warn('PLACE',path,'空地点或自引用');continue;}
      let e=resolve(name);
      if(!e){
        if(!body.includes(name)||entities.some(x=>!x.actor&&same(x,name))){
          warn('PLACE',path,'地点缺少正文依据、同名或不在当前范围');continue;
        }
        e={ref:allocate(),name,actor:false,kind:regional?'natural':'other',parent:scope_ref,aliases:[]};
        entities.push(e);
        emit({op:'location.upsert',ref:e.ref,source,data:{name,kind:e.kind,parent_ref:scope_ref}});
      }
      const role=row.role||(!type&&e.ref.startsWith('new:')?roleHints.find(([re])=>re.test(name))?.[1]:'');
      if(!role){if(type)warn('ROLE',path,'未知类型，仅保留地点');continue;}
      if(newRoles.has(e.ref)&&byRole.get(e.ref)!==role){warn('ROLE',path,'同一地点类型冲突');continue;}
      byRole.set(e.ref,role);newRoles.add(e.ref);
      cue('role',{place_ref:e.ref,value:role});
    }
    if(form){
      const hub=resolve(clean(d.中心));
      cue('form',{value:form,...(form==='radial'&&hub?{place_ref:hub.ref}:{})});
    }
    for(const [i,raw] of [...list(d.关系??d.relations),...list(d.通路??d.links)].entries()){
      const obj=record(raw);
      const [left,predicate,right]=Array.isArray(raw)?raw:[obj.起点??obj.from,obj.关系??obj.type,obj.终点??obj.to];
      const path='关系['+i+']',a=resolve(clean(left)),b=resolve(clean(right));
      if(!a||!b||a===b){warn('ENDPOINT',path,'关系端点未知、同名或重复');continue;}
      const label=clean(predicate);
      const link=lookup(links,label);
      const direction=lookup(axes,label.replace(/^以?([东西南北])(?:方|面|边|侧)?$/,'$1'));
      if(link&&regional){
        if(biome&&link!=='blocked'&&(biome==='ocean')!==(link==='sea_lane')){
          warn('LINK',path,'通路类型与区域环境不符');continue;
        }
        cue('link',{value:link,from_ref:a.ref,to_ref:b.ref});
      }else if(direction&&!(regional&&direction==='opposite')&&
        (direction!=='on'||regional&&(!biome||biome==='ocean')&&
         byRole.get(b.ref)==='island'&&
         ['harbor','pier','camp','lighthouse','ruins','venue'].includes(byRole.get(a.ref)??'venue'))){
        cue('relative',{value:direction,place_ref:a.ref,other_ref:b.ref});
      }else warn('RELATION',path,'未知或不适用的关系，未生成连线');
    }
    for(const [i,row] of list(d.人物??d.actors).entries()){
      const path='人物['+i+']';
      const [name,at,goal]=list(row).map(clean);
      const person=entities.filter(e=>e.actor&&same(e,name));
      const here=resolve(at);
      if(!name||!here||person.length>1||(!person.length&&!body.includes(name))){
        warn('ACTOR',path,'人物或当前位置无法确认');continue;
      }
      let actor=person[0];
      if(!actor){
        const hero=clean(d.主角)===name&&!entities.some(e=>e.hero);
        actor={name,actor:true,hero,aliases:[],ref:allocate(),kind:'character'};
        entities.push(actor);
        emit({op:'character.upsert',ref:actor.ref,source,data:{name,importance_reason:hero?'当前主角':'本轮正文明确定位的人物',location_ref:here.ref,...(hero?{role:'protagonist'}:{})}});
      }else if(!actor.ref.startsWith('new:')){
        emit({op:'character.upsert',ref:actor.ref,source,data:{location_ref:here.ref}});
      }
      const target=resolve(goal);
      if(goal&&!target)warn('TARGET',path,'计划目标不明确，仅保留当前位置');
      if(target&&target!==here)cue('intent',{actor_ref:actor.ref,to_ref:target.ref});
    }
  }
  return output;
}
