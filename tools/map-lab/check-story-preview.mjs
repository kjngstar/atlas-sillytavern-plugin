import {launchAtlasBrowser} from '../atlas-browser.mjs';
import {pathToFileURL} from 'node:url';
import {strict as assert} from 'node:assert';
const browser=await launchAtlasBrowser();
try{
 const page=await browser.newPage({viewport:{width:1360,height:820}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL('artifacts/map-lab/Atlas-Story-City.html').href);
 const networks=new Set(),maps=[];
 for(let i=0;i<4;i++){
   await page.locator('#forms button').nth(i).click();
   await page.screenshot({path:'artifacts/map-lab/city-'+i+'.png',fullPage:true});
   maps.push(await page.locator('#map').innerHTML());
   networks.add(await page.locator('#map svg').innerHTML());
   assert.match(await page.locator('#caption').textContent(),/计划路线/);
   for(let j=0;j<4;j++){
     await page.locator('#turns button').nth(j).click();
     assert.equal(await page.locator('[data-place]').count(),j===3?9:8);
   }
   await page.locator('#turns button').nth(1).click();
 }
 assert.equal(networks.size,4);
 const board=await browser.newPage({viewport:{width:1920,height:735}});
 await board.setContent(`<html lang="zh-CN"><meta charset="utf-8"><style>
 *{box-sizing:border-box}body{margin:0;padding:40px;background:#edf2f4;color:#183948;font-family:system-ui}
 h1{font-size:36px;margin:12px 0 25px}small{font-size:18px;letter-spacing:3px;color:#226667}
 main{display:flex;gap:22px}section{flex:1;background:white;overflow:hidden;border-radius:18px;border:1px solid #d2dfe5}
 h2{font-size:26px;margin:20px 24px 6px}p{margin:0 24px 22px;font-size:19px;color:#587180}
 footer{font-size:20px;margin-top:22px;color:#3e5d70}</style>
 <small>ATLAS　 /　 0.9.104　 ·　 桐灯城</small><h1>同一批地点，三种街区形态</h1><main>`+
 maps.slice(0,3).map((svg,i)=>'<section><h2>'+['广场放射','老城街巷','沿山聚落'][i]+'</h2><p>'+
 ['以钟塔广场为中心，主街向外辐射','沿不规则地块形成街巷和三岔口','沿等高线铺街，用错开的坡道连接'][i]+'</p>'+svg+'</section>').join('')+
 '</main><footer>同一个地图种子，保留地点和方位关系。橙色虚线表示从西站去南市剧场的计划路线。</footer></html>');
 await board.screenshot({path:'artifacts/map-lab/Atlas-Forms-104.png',fullPage:true});
 await board.close();
 await page.locator('#series button').nth(1).click();
 const svg=()=>page.locator('svg').innerHTML();
 const start=await svg();
 assert.match(await page.locator('#caption').textContent(),/青石桥 → 南桥/);
 await page.locator('#closeBridge').click();
 assert.match(await svg(),/南桥 · 封闭/);
 assert.match(await page.locator('#caption').textContent(),/计划路线.*青石桥 → 老街桥/);
 await page.locator('#reset').click();
 assert.equal(await svg(),start);
 for(let i=0;i<5;i++){
   await page.locator('#series button').nth(i).click();
   for(let j=0;j<4;j++){
     await page.locator('#turns button').nth(j).click();
     assert.ok(await page.locator('[data-place]').count()>=5);
     await page.locator('[data-place]').first().press('Enter');
     assert.doesNotMatch(await page.locator('#pick').textContent(),/点击/);
   }
   const original=await svg();
   await page.locator('#change').click();
   assert.notEqual(original,await svg());
 }
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=390));
 await page.locator('summary').click();
 const input=JSON.parse(await page.locator('#input').inputValue());
 input.places[0].name='新地标';
 await page.locator('#input').fill(JSON.stringify(input));await page.locator('#run').click();
 assert.match(await svg(),/新地标/);assert.deepEqual(errors,[]);
 console.log('20 turns, 4 forms, 5 terrain edits, closure, restore, selection, mobile & custom input OK');
}finally{await browser.close();}
