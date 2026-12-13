import base from './tests/fixtures/atlas-city/turns.json';
import {storyView,citySvg,caption} from './ui/atlas-urban/view.mjs';
import delta from './tests/fixtures/atlas-city/delta.json';
import plaza from './tests/fixtures/atlas-city/plaza.json';
const turns=[...plaza,...delta,...base];
const $=id=>document.getElementById(id);
let series='P',round=1,changed=false,closed=false,view,model;
let override=null;
const styles=['radial','organic','hillside','grid'];
const descriptions=['主街从钟塔广场向四周辐射。','老城街巷沿着老宅院墙曲折延伸。','聚落沿山坡分层，坡道串联各层街巷。','城市按棋盘式街区修建。'];
const names={park:'公园',museum:'美术馆',hospital:'医院',market:'花市',river:'河流',coast:'海湾',gate:'城门',pier:'栈桥与码头',archive:'档案馆',newsroom:'报社',warehouse:'仓库',venue:'场所',inn:'客栈',cafe:'茶饮',station:'车站',bridge:'桥梁',water:'水域',stage:'戏楼'};
function buttons(id,names,index,select){
  $(id).replaceChildren();
  names.forEach((name,i)=>{
    const b=document.createElement('button');
    b.textContent=name;b.setAttribute('aria-pressed',i===index);
    b.onclick=()=>select(i);
    $(id).append(b);
  });
}
function render(){
  view=storyView(model);
  $('input').value=JSON.stringify(model,null,2);
  $('err').textContent='';
  $('note').textContent=$('cast').textContent=$('pick').textContent='';
  if(!view.ok){$('map').textContent='当前条件无法排图';$('caption').textContent=caption(view);$('err').textContent=view.reason;return;}
  $('map').innerHTML=citySvg(view);
  $('caption').textContent=caption(view);
  $('cast').replaceChildren();
  for(const a of view.cast){
    const line=document.createElement('div');
    line.textContent=a.name+'　·　'+model.places.find(p=>p.id===a.at)?.name;
    $('cast').append(line);
  }
  $('note').textContent='现场生成 '+view.city.edges.length+' 段路网，'+view.city.buildings.filter(b=>!b.id).length+' 栋匿名建筑。';
  $('pick').textContent='点击地图上的地点查看空间依据';
}
function load(){
  const groups=[...new Set(turns.map(t=>t.series))];
  const steps=turns.filter(t=>t.series===series),step=steps[round];
  buttons('series',groups.map(g=>turns.find(t=>t.series===g).catalog.L1),groups.indexOf(series),i=>{series=groups[i];round=['D','P'].includes(series)?1:2;override=null;changed=false;closed=false;load();});
  buttons('turns',steps.map((_,i)=>i+1),round,i=>{round=i;closed=false;load();});
  $('meta').textContent='第 '+(round+1)+' 轮　/　剧情回放';
  $('name').textContent=step.catalog.L1;
  $('text').textContent=Object.values(step.source)[0];
  const places=Object.entries(step.catalog).filter(([id])=>id[0]==='L'&&id!=='L1').map(([id,name])=>({id,name,arrival:steps.findIndex(s=>id in s.catalog)}));
  const cues=[],cast=new Map();
  for(const s of steps.slice(0,round+1))for(const o of s.observe){
    if(o.op==='character.upsert'){
      const i=cues.findIndex(c=>c.kind==='intent'&&c.actor_ref===o.ref&&c.to_ref===o.data.location_ref);
      if(i>=0)cues.splice(i,1);
    }
    if(o.op==='character.upsert')cast.set(o.ref,{id:o.ref,name:step.catalog[o.ref],at:o.data.location_ref,hero:o.ref==='C1'});
    if(o.op==='map.cue'){
      if(o.data.kind==='intent'){
        const i=cues.findIndex(c=>c.kind==='intent'&&c.actor_ref===o.data.actor_ref);
        if(i>=0)cues.splice(i,1);
      }
      cues.push({...o.data});
    }
  }
  const original=cues.find(c=>c.kind==='form')?.value??'grid';
  const style=override??original;
  buttons('forms',['广场放射','老城街巷','沿山聚落','棋盘街区'],styles.indexOf(style),i=>{
    override=styles[i]===original?null:styles[i];load();
  });
  if(override){
    const index=cues.findIndex(c=>c.kind==='form');
    if(index>=0)cues.splice(index,1);
    cues.push({kind:'form',scope_ref:'L1',value:style,...(series==='P'&&style==='radial'?{place_ref:'L2'}:{})});
    $('meta').textContent+=' · 改写形态';
  }
  if(series==='P'){
    $('text').textContent=$('text').textContent.replace('桐灯城的主街从钟塔广场向四周辐射。','');
    $('basis').textContent=descriptions[styles.indexOf(style)];
  }else $('basis').textContent=override?'对照实验 · 保留原有水系与地点关系。':'沿用本段剧情的空间线索';
  const water=cues.find(c=>c.kind==='water'),bridge=cues.find(c=>c.kind==='crossing'&&(series!=='D'||c.place_ref==='L10'));
  $('closeBridge').hidden=!bridge;
  const action=cues.find(c=>c.kind==='access'&&c.place_ref===bridge?.place_ref);
  const shut=(action?.value==='closed')!==closed;
  $('closeBridge').textContent=(shut?'开放':'封闭')+(step.catalog[bridge?.place_ref]??'大桥');
  if(action)action.value=shut?'closed':'open';
  else if(bridge&&shut)cues.push({kind:'access',place_ref:bridge.place_ref,value:'closed',scope_ref:'L1'});
  $('change').textContent=changed?'恢复地形':series==='P'?'添加城墙':series==='D'?'将镜湖移到东岸':water?.value==='river'?'改为南北河道':water?'海湾移至西侧':'撤去城墙';
  if(changed){
    if(series==='P')cues.push({kind:'setting',value:'enclosed',scope_ref:'L1'});
    else if(series==='D'){
      const r=cues.find(c=>c.kind==='relative'&&c.place_ref==='L11');
      r.other_ref='L8';r.value='east_bank';
    }else if(water?.value==='river'){
      water.axis='north_south';
      for(const c of cues)c.value=({north_bank:'west_bank',south_bank:'east_bank'})[c.value]??c.value;
    }else if(water){
      water.wet_side='west';
      for(const c of cues)if(c.value==='west')c.value='east';
    }else for(const c of cues)if(c.value==='enclosed')c.value='open';
  }
  if(changed||closed)$('meta').textContent+=' · 条件实验';
  model={mapId:series,places,cast:[...cast.values()],cues};
  render();
}
function inspect(e){
  const el=e.target.closest('[data-place]');
  if(!el)return;
  const a=view.city.anchors.find(p=>p.id===el.dataset.place);
  const relations=model.cues.filter(c=>c.place_ref===a.id&&c.other_ref).map(c=>{
    const obj=model.places.find(p=>p.id===c.other_ref)?.name;
    return obj+' '+({north:'北侧',south:'南侧',east:'东侧',west:'西侧',north_bank:'北岸',south_bank:'南岸',east_bank:'东岸',west_bank:'西岸',along:'沿岸',bridge:'跨越水域'})[c.value];
  });
  $('pick').textContent=[a.name,a.plaza?'路网中心':names[a.role]||a.role,...relations,view.city.closed.includes(a.id)?'已封闭':''].filter(Boolean).join(' · ');
}
$('map').onclick=inspect;
$('map').onkeydown=e=>{if(e.key==='Enter')inspect(e);};
$('change').onclick=()=>{changed=!changed;load();};
$('closeBridge').onclick=()=>{closed=!closed;load();};
$('reset').onclick=()=>{override=null;closed=changed=false;load();};
$('run').onclick=()=>{
  try{
    const next=JSON.parse($('input').value);
    if(!['places','cast','cues'].every(k=>Array.isArray(next[k])))throw Error('请保留地点、角色和线索数组');
    model=next;render();$('meta').textContent='手动编辑 · 原文仅供对照';
  }catch(e){$('err').textContent=e.message;}
};
load();
