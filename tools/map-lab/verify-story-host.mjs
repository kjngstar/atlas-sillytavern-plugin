// Real preview host + packaged UI. Replace only demo-world data, no production files.
import {spawn} from 'node:child_process';
import {strict as assert} from 'node:assert';
import {setTimeout as delay} from 'node:timers/promises';
import {launchAtlasBrowser} from '../atlas-browser.mjs';
const port=process.env.ATLAS_VERIFY_PORT||'4350',url='http://127.0.0.1:'+port+'/dev-preview/index.html';
const host=spawn(process.execPath,['dev-preview/serve.mjs'],{env:{...process.env,ATLAS_PREVIEW_PORT:port,ATLAS_PREVIEW_NO_OPEN:'1'},stdio:'ignore'});
const b=await launchAtlasBrowser();
try{
 for(let i=0;i<50;i++){try{if((await fetch(url)).ok)break;}catch{}await delay(150);}
 const p=await b.newPage({viewport:{width:1400,height:920}}),errors=[];
 p.setDefaultTimeout(8000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/dev-preview/index.html',async route=>{
   const r=await route.fetch();
   const html=(await r.text()).replaceAll('../atlas-extension/','../release/atlas-ui-extension/');
   await route.fulfill({response:r,body:html});
 });
 await p.goto(url);
 await p.waitForFunction(()=>window.atlasPreviewConnection&&document.querySelector('iframe')?.contentWindow?.AtlasPreview);
 const f=p.frames().find(f=>f.url().includes('atlas-reference/index.html'));
 const snapshot=()=>p.evaluate(()=>JSON.stringify(SillyTavern.getContext().chatMetadata.atlas.database));
 await p.evaluate(()=>window.atlasPreviewConnection.core.setPanelOpen(true));
 await p.waitForFunction(()=>document.querySelector("iframe").offsetWidth>0);
 await delay(400);
 const initial=await snapshot();
 const ids=await f.evaluate(()=>{
   const d=structuredClone(AtlasPreview.data);
   const id=document.querySelector('.map-location-hit').dataset.go;
   const root=d.ROOT.children.find(n=>n.id===id);
   root.containerLocationId='labCity';
   root.containerLocationKind='city';
   root.storyCues=[{kind:'form',value:'radial',scope_ref:'labCity',place_ref:'cafe'},
     {kind:'water',scope_ref:'labCity',axis:'east_west',value:'river',wet_side:'unknown',place_ref:'water'},
     {kind:'water',scope_ref:'labCity',axis:'unknown',value:'lake',wet_side:'unknown',place_ref:'lake'},
     {kind:'relative',scope_ref:'labCity',place_ref:'lake',other_ref:'water',value:'south_bank'},
     {kind:'relative',scope_ref:'labCity',place_ref:'cafe',other_ref:'water',value:'north_bank'},
     {kind:'relative',scope_ref:'labCity',place_ref:'archive',other_ref:'water',value:'south_bank'}];
   root.name='三江测试城';
   d.LOCATIONS.push(...['water','cafe','archive','lake'].map((id,i)=>({id,name:['三江','独立咖啡馆','文献馆','雪湖'][i],kind:'location',parentLocationId:'labCity',entityKind:'building',childMapIds:[],mapId:root.id,known:true})));
   root.children.push({...structuredClone(root),children:[],id:'inside',mapId:'inside',name:'咖啡馆室内',containerLocationId:'cafe',containerLocationKind:'building',storyCues:[],parentMapId:root.id});
   d.LOCATIONS.find(x=>x.id==='cafe').childMapIds=['inside'];
   AtlasPreview.updateSnapshot(d);
   AtlasPreview.go(d.ROOT.id);
   return root.id;
 });
 await f.locator('.map-location-hit[data-go="'+ids+'"]').click();
 assert.equal(await f.locator('dialog [data-place]').count(),4);
 await f.locator('dialog').getByRole('button',{name:'关闭'}).click();
 for(const width of [1400,390]){
   await p.setViewportSize({width,height:880});
   await f.locator('#storyCityButton').click();
   assert.equal(await f.locator('dialog [data-place]').count(),4);
   assert.match(await f.locator('dialog header').innerText(),/放射街区/);
   const svg=f.locator('dialog svg');
   const initialWidth=(await svg.boundingBox()).width;
   await f.getByRole('button',{name:'＋',exact:true}).click();
   assert.ok((await svg.boundingBox()).width>initialWidth);
   await f.getByRole('button',{name:'−',exact:true}).click();
   await f.locator('dialog [data-place="cafe"]').click();
   assert.equal(await f.evaluate(()=>AtlasPreview.state.nodeId),'inside');
   await f.evaluate(id=>AtlasPreview.go(id),ids);
 }
 assert.equal(await snapshot(),initial);assert.deepEqual(errors,[]);
 console.log('Packaged UI: 1400 / 390, world icon, radial, lake + river, zoom, interior, return, unchanged host snapshot OK');
}finally{await b.close();host.kill();}
