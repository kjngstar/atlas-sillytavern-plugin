import {storyView,citySvg,caption} from './view.mjs';

// Feed the diagram only from the already filtered UI snapshot. Never query
// backing SQL, create POIs from labels, or write a navigation click as a move.
export function cityInput(node,data){
  const root=node.containerLocationId;
  const regional=['region','natural'].includes(node.containerLocationKind);
  if(!root||!regional&&!['city','district'].includes(node.containerLocationKind))return null;
  if(regional&&!node.storyCues?.some(c=>c.kind==='biome'))return null;
  const table=new Map(data.LOCATIONS.map(l=>[l.id,l]));
  const cues=node.storyCues??[];
  const referenced=new Set(cues.flatMap(c=>[c.place_ref,c.other_ref,c.from_ref,c.to_ref,c.via_ref]));
  function member(l){
    const seen=new Set();
    while(l&&!seen.has(l.id)){
      seen.add(l.id);
      if(l.parentLocationId===root)return true;
      l=table.get(l.parentLocationId);
      if(l?.entityKind==='city'&&l.id!==root)return false;
    }
    return false;
  }
  const places=data.LOCATIONS.filter(l=>l.id!==root&&l.mobility!=='mobile'&&member(l)&&
    (referenced.has(l.id)||l.parentLocationId===root&&(regional||['building','other'].includes(l.entityKind))))
    .map(({id,name,arrival})=>({id,name,arrival}));
  if(places.length<(regional?1:2))return null;
  const ids=new Set(places.map(p=>p.id));
  const cast=data.CAST.filter(a=>a.state!=='away'&&a.locationId).map(a=>{
    const seen=new Set();
    let at=a.locationId;
    while(at&&!ids.has(at)&&!seen.has(at)){
      seen.add(at);at=table.get(at)?.parentLocationId;
    }
    return {id:a.id,name:a.name,hero:a.id===data.meta.protagonistId,at};
  });
  return {mapId:node.mapId,places,cast,cues:cues.filter(c=>Object.entries(c).every(([k,v])=>
    !k.endsWith('_ref')||k==='actor_ref'||k==='scope_ref'||ids.has(v)))};
}

export function mount(button){
  let model=null,go=null,panel=null,previous=null,scope=null;
  function close(){
    panel?.remove();panel=null;
  }
  function open(){
    if(!model)return;
    close();
    const result=storyView({...model,previous});
    const dialog=document.createElement('dialog');
    panel=dialog;
    dialog.style.cssText='box-sizing:border-box;margin:auto;padding:0;width:min(1080px,97vw);max-width:97vw;max-height:95vh;background:#f8fbfd;color:#173b51;border:0;border-radius:16px;box-shadow:0 20px 80px #102a4266;font:14px system-ui';
    const head=document.createElement('header'),title=document.createElement('strong');
    head.style.cssText='display:flex;align-items:center;gap:9px;padding:12px 16px';
    title.style.marginRight='auto';title.textContent=model.name+' · 剧情俯瞰';
    head.append(title);dialog.append(head);
    const body=document.createElement('div');
    body.style.cssText='overflow:auto;max-height:72vh;background:#e9eff2';
    const area=document.createElement('div');
    let zoom=1;
    function control(name,handler){
      const b=document.createElement('button');b.type='button';b.textContent=name;b.onclick=handler;
      b.style.cssText='font:inherit;border:1px solid #bdd0da;background:white;border-radius:8px;color:#244b62;min-width:38px;padding:7px;cursor:pointer';
      head.append(b);
    }
    const resize=n=>{
      const base=Math.max(body.clientWidth,parseFloat(area.style.minWidth)||0);
      zoom=Math.max(1,Math.min(n,5));area.style.width=base*zoom+'px';
    };
    if(result.ok){control('−',()=>resize(zoom/1.3));control('＋',()=>resize(zoom*1.3));}
    control('关闭',close);
    if(result.ok){
      previous={anchors:result.city.anchors.map(({id,slot})=>({id,slot}))};
      area.style.minWidth=Math.min(1200,Math.max(640,result.city.width*.72))+'px';
      area.innerHTML=citySvg(result);
      const select=e=>{
        const id=e.target.closest('[data-place]')?.getAttribute('data-place');
        if(!id)return;
        close();go(id);
      };
      area.onclick=select;
      area.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(e);}};
      body.append(area);dialog.append(body);
    }else{
      const list=document.createElement('div');
      list.style.cssText='display:flex;gap:8px;flex-wrap:wrap;padding:14px';
      for(const p of model.places){
        const entry=document.createElement('button');
        entry.type='button';entry.textContent=p.name;
        entry.onclick=()=>{close();go(p.id);};
        list.append(entry);
      }
      body.append(list);dialog.append(body);
    }
    if(result.ok){
      const label={mountain:'山地',ocean:'海域',wilderness:'荒野',local:'局部街巷',grid:'棋盘街区',organic:'老城街巷',hillside:'沿山聚落',radial:'放射街区'}[result.city.form];
      title.textContent=model.name+' · '+label+(model.cues.some(c=>c.kind==='form'||c.kind==='biome')?'':'（推定）');
    }
    const foot=document.createElement('div');
    foot.style.cssText='padding:12px 16px';foot.textContent=caption(result)+(result.ok?'　·　点击地点查看详情或进入子图　·　无比例尺':'');
    dialog.append(foot);
    dialog.oncancel=close;
    document.body.append(dialog);dialog.showModal();
  }
  button.onclick=open;
  return {open,close,load(node,data,select){
    const show=!!panel&&scope===data.meta.scopeKey&&model?.mapId===node.mapId;
    if(scope!==data.meta.scopeKey||model?.mapId!==node.mapId)previous=null;
    close();scope=data.meta.scopeKey;go=select;
    model=cityInput(node,data);
    if(model)model.name=node.name;
    button.hidden=!model;
    button.style.display=model?'':'none';
    if(show&&model)open();
  }};
}
