import {build} from 'esbuild';
import {readFileSync,writeFileSync} from 'node:fs';
import {launchAtlasBrowser} from '../atlas-browser.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const sketch=process.argv.includes('--sketch');
const folder=sketch?'artifacts/sketch/':'artifacts/landscapes/';
const rows=['Ridge','Ocean','Wilds','Sparse','Yanjiang','Tide','Pines'].slice(0,sketch?4:7).map(name=>JSON.parse(readFileSync(folder+name+'.json')));
const code=`import {storyView,citySvg,caption} from './release/atlas-ui-extension/ui/atlas-urban/view.mjs';
const cases=${JSON.stringify(rows)};
const $=id=>document.getElementById(id);
let index=0,blocked=new Set(),model,view;
const names=['霜脊山地','星潮海域','鹿鸣原野','雁江府 · 短剧情','雁江府 · 老城','潮音港','松岚镇'].slice(0,cases.length);
function btn(node,label,click,active){
 const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=click;
 if(active)b.className='active';node.append(b);
}
function render(){
 const rec=cases[index];
 model=structuredClone(rec.result.input);
 for(const k of blocked){
  if(typeof k==='number'){model.cues[k].value='blocked';continue;}
  const id=k;
  model.cues.push({scope_ref:model.cues[0].scope_ref,kind:'access',value:'closed',place_ref:id});
 }
 view=storyView(model);
 $('tabs').replaceChildren();
 names.forEach((n,i)=>btn($('tabs'),n,()=>{blocked.clear();index=i;render()},i===index));
 $('map').innerHTML=citySvg(view);$('caption').textContent=caption(view);
 $('name').textContent=rec.item.name;
 $('story').textContent=rec.item.story;
 $('issues').textContent=rec.report.issues.map(r=>r.message).join('。');
 $('requests').textContent='模拟请求 '+rec.report.calls+' 次 · 提交 '+rec.report.commitSaves+' 次 · 提示 '+rec.report.issues.length+' 条';
 $('stage').textContent=blocked.size?'改动实验 · 临时封路':'原始回放 · 第 '+(index+1)+' 组';
 $('stats').textContent=model.places.length+' 个已知地点　 /　 '+view.city.edges.length+(view.city.regional?(view.city.form==='ocean'?' 段航线':' 段小径'):' 段路网　 /　 '+view.city.buildings.filter(x=>!x.id).length+' 栋背景建筑');
 $('selection').textContent='点击地名，查看角色和相关空间线索。';
 $('facts').textContent=JSON.stringify({模拟返回:rec.item.ops,诊断:rec.report.issues,实际入图:model},null,2);
 $('controls').replaceChildren();
 for(const [i,c] of model.cues.entries()){
  if(c.kind!=='link')continue;
  const place=id=>model.places.find(a=>a.id===id).name;
  btn($('controls'),(blocked.has(i)?'开放':'封闭')+place(c.from_ref)+' ↔ '+place(c.to_ref),()=>{
   if(blocked.has(i))blocked.delete(i);else blocked.add(i);render();
  },blocked.has(i));
 }
 for(const a of view.city.anchors.filter(a=>a.crossing))btn($('controls'),(blocked.has(a.id)?'开放':'封闭')+a.name,()=>{
   if(blocked.has(a.id))blocked.delete(a.id);else blocked.add(a.id);render();
 },blocked.has(a.id));
 btn($('controls'),'还原并重跑',()=>{blocked.clear();render()});
}
function inspect(e){
 const id=e.target.closest('[data-place]')?.dataset.place;if(!id)return;
 const p=view.city.anchors.find(a=>a.id===id);
 const loc=id=>model.places.find(a=>a.id===id)?.name;
 const rel={on:'岸边',near:'附近',west_bank:'西岸',east_bank:'东岸',opposite:'对面',east:'东侧',west:'西侧',north:'北侧',south:'南侧',along:'沿岸',north_bank:'北岸',south_bank:'南岸'};
 const lines=[p.name,...view.cast.filter(a=>a.at===id).map(a=>a.name+'在这里')];
 if(view.target===id)lines.push('计划目的地');
 for(const c of model.cues.filter(c=>c.place_ref===id)){
  if(c.kind==='relative')lines.push(loc(c.other_ref)+'的'+rel[c.value]);
  if(c.kind==='crossing')lines.push('跨越'+loc(c.other_ref));
  if(c.kind==='form')lines.push('路网中心');
  if(c.kind==='access')lines.push('已封闭');
 }
 for(const c of model.cues.filter(c=>c.kind==='link'&&[c.from_ref,c.to_ref].includes(id))){
   lines.push((c.value==='blocked'?'已封闭至':c.value==='sea_lane'?'航线通往':'小径通往')+loc(c.from_ref===id?c.to_ref:c.from_ref));
 }
 if(lines.length===1)lines.push('地点已知，图中位置由程序推算');
 $('selection').textContent=lines.join(' · ');
}
$('map').onclick=inspect;$('map').onkeydown=e=>{if(e.key==='Enter')inspect(e)};
render();`;
const bundle=(await build({stdin:{contents:code,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',target:'es2022'})).outputFiles[0].text;
const path=folder+(sketch?'Atlas-106-Sketch.html':'Atlas-106-Replay.html');
writeFileSync(path,`<!doctype html><html lang=zh-CN><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Atlas 0.9.106 · 插件实跑回放</title><style>
*{box-sizing:border-box}body{margin:auto;max-width:1550px;padding:26px 3%;font:16px/1.65 system-ui,sans-serif;background:#edf3f4;color:#18374a}header,nav,footer{display:flex;flex-wrap:wrap;align-items:center;gap:9px}h1{font-size:24px;margin:0 auto 0 0}button{border:1px solid #cfdee2;border-radius:10px;background:#fff;color:#224c63;font:inherit;font-size:15px;padding:8px 13px;cursor:pointer}.active,button:hover{background:#135965;color:white}main{display:grid;grid-template-columns:minmax(0,1fr) 312px;align-items:start;gap:16px;margin:22px 0}article,aside,details{overflow:hidden;border-radius:16px;border:1px solid #d3e0e4;background:white}aside,details{padding:20px}#stage,small{color:#47687b}h2{margin:6px 0}#selection{background:#e7f5f1;color:#145c53;border-radius:10px;padding:14px}#controls{margin-top:17px}footer{padding:12px 16px;align-items:baseline;font-size:14px;color:#356075;justify-content:space-between}pre{overflow:auto;max-height:430px}summary{cursor:pointer}#map{overflow:auto}svg{min-width:630px}small{display:block;margin:14px 0} @media(max-width:970px){main{grid-template-columns:minmax(0,1fr)}body{padding:12px}button{font-size:14px;padding:7px}}
</style><header><h1>ATLAS　0.9.106　/　${sketch?'简表测试':'剧情地图回放'}</h1><nav id=tabs></nav></header>
<main><article><div id=map></div><footer><span id=caption></span><span id=stats></span></footer></article>
<aside><small id=stage></small><h2 id=name></h2><p id=story></p><small id=requests></small><p id=issues style="color:#9e5413"></p><div id=selection></div><nav id=controls></nav></aside></main>
<details><summary>查看本组模拟模型返回和插件实际入图数据</summary><pre id=facts></pre></details>
<small>模拟酒馆宿主与模型返回，实际插件执行存库和制图。本页用保存的入图数据重新运行原版生成器。橙线表示计划，地貌、岸线、街道与匿名建筑均为推定。点击地点查看线索，离线页面不连接酒馆。</small>
<script>${bundle.replaceAll('</script','<\\/script')}</script></html>`);
const browser=await launchAtlasBrowser();
try{
const p=await browser.newPage({viewport:{width:1440,height:1050}});
await p.goto(pathToFileURL(path).href);
for(const [i,row] of rows.entries()){
 await p.locator('#tabs button').nth(i).click();
 assert.equal(await p.locator('[data-place]').count(),row.result.anchorCount);
 assert.ok(row.result.exact);
 assert.match(await p.locator('#stats').innerText(),new RegExp(row.result.roads+' 段'));
 assert.equal((await p.locator('#map').innerHTML()).includes('NaN'),false);
 const original=await p.locator('#map').innerHTML();
 await p.locator('[data-place]').first().press('Enter');
 assert.ok(!(await p.locator('#selection').innerText()).startsWith('点击地名'));
 if(i<3&&row.result.target){
  await p.locator('#controls button').first().click();
  assert.match(await p.locator('#caption').innerText(),/未知或不通/);
  assert.equal(await p.locator('[data-place]').count(),row.result.anchorCount);
 }
 if(row.item.id==='Yanjiang'){
  await p.getByText('封闭西木桥',{exact:true}).click();
  assert.match(await p.locator('#caption').innerText(),/东石桥/);
  await p.getByText('封闭东石桥',{exact:true}).click();
  assert.match(await p.locator('#caption').innerText(),/封闭/);
 }
 await p.getByText('还原并重跑',{exact:true}).click();
 assert.equal(await p.locator('#map').innerHTML(),original);
}
console.log(rows.length+' cases, selections, closures and repeat generation passed');
}finally{await browser.close()}
