import {writeFileSync,mkdirSync} from 'node:fs';
// Offline unless --live=CASE is explicitly requested.
import {modelProbe} from './landscape-provider.mjs';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import {launchAtlasBrowser} from '../atlas-browser.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const followup=process.argv.includes('--followup');
const compact=followup||process.argv.includes('--sketch');
const id=process.argv.find(x=>x.startsWith('--live='))?.slice(7);
const probe=id?modelProbe(process.env):null;
if(probe)delete process.env.ATLAS_TEST_KEY;
const fixtures=JSON.parse(readFileSync(resolve(root,compact?'tests/fixtures/atlas-landscapes/sketch.json':'tests/fixtures/atlas-landscapes/turns.json'),'utf8'));
if(probe&&!fixtures.some(item=>item.id===id))throw Error('Unrecognized case');
const output=resolve(root,probe?'artifacts/live-landscapes':compact?'artifacts/sketch':'artifacts/landscapes');
mkdirSync(output,{recursive:true});
const pluginVersion=JSON.parse(readFileSync(resolve(root,'release/atlas-ui-extension/manifest.json'),'utf8')).version;
const release = resolve(root, 'release/atlas-ui-extension');
const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/') { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>Atlas SQL release verification</title>'); return; }
  const file = resolve(release, `.${decodeURIComponent(pathname)}`);
  if (!file.startsWith(`${release}${sep}`) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', ({'.css':'text/css','.woff':'font/woff','.html':'text/html;charset=utf-8'}[extname(file)]) || (extname(file) === '.wasm' ? 'application/wasm' : 'text/javascript'));
  res.end(readFileSync(file));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser=await launchAtlasBrowser();
  for(const example of fixtures){
    if(probe&&example.id!==id||followup&&example.id!=='Ocean')continue;
    const item=probe?{id,name:example.name,story:example.story}:example;
    console.log('starting',item.name);
  const startupPage = await browser.newPage({viewport:{width:1450,height:1200},deviceScaleFactor:1.25});
  if(probe)await startupPage.exposeFunction('atlasTestModel',probe.generate);
  const startupRequests = [];
  startupPage.on('request', req => startupRequests.push(req.url()));
  const errors=[];
  startupPage.on('pageerror',e=>errors.push(e.message));
  await startupPage.goto(origin);
  const off = await startupPage.evaluate(async () => {
    let saves = 0;
    const host = { chatId: 'release-startup', chatMetadata: {}, extensionSettings: {atlas_world_sim:{sqlMode:false}}, chat: [],
      saveMetadata: async () => { saves++; return true; }, saveSettingsDebounced() {},
      getRequestHeaders: () => ({}), eventSource: { on() {}, off() {}, removeListener() {} }, event_types: {} };
    window.SillyTavern = { getContext: () => host };
    window.releaseStartupHost = host;
    window.releaseStartupSaves = () => saves;
    const ext = await import('/index.js');
    const mounted = await ext.connectAtlas();
    if (!mounted) throw Error('Real release startup failed');
    window.releaseStartup = mounted;
    const result = await mounted.api.request('POST', '/sql/state', { chatUid: host.chatId });
    return result.body.data;
  });
  assert.equal(off.sqlMode, false);
  assert.equal(startupRequests.some(url => /\/dist\/atlas-sql(?:\.mjs|-worker\.js)|\.wasm/.test(url)), false, 'SQL off startup must not load SQL');
  const report=await startupPage.evaluate(async item=>{
    const {api,core}=window.releaseStartup,host=window.releaseStartupHost;
    host.extensionSettings.atlas_world_sim={sqlMode:true};
    window.TavernHelper={};
    const saved = await api.request('PUT', '/settings', { action: 'api.save', apiKeyMode: 'replace', apiKey: '',
      preset: { name: '发布主 API 验收', connectionMode: 'main', endpoint: '', model: 'host',
        maxTokens: 6000, temperature: 0.4, topP: 0.95, timeoutMs: window.atlasTestModel?90000:30000 } });
    if (!saved.body.ok) throw Error(JSON.stringify(saved.body));
    const id = saved.body.data.apiPresets[0].id;
    const active = await api.request('PUT', '/settings', { action: 'api.activate', id });
    if (!active.body.ok) throw Error(JSON.stringify(active.body));
    let hasCuePrompt=false;
    let calls = 0, layoutCalls = 0, retryCalls = 0, layoutTargets=[],layoutKinds=[];
    // Combined pipeline: observation, then one mixed construction/layout call.
    window.TavernHelper.generateRaw = async input => {
      calls++;
      const text = (input?.ordered_prompts ?? []).map(part => String(part?.content ?? '')).join('\n');
      if(calls===1)hasCuePrompt=text.includes('map.sketch')&&text.includes('kind=biome')&&text.includes('sea_lane')&&text.includes('kind=form')&&text.includes('hillside')&&text.includes('map.cue')&&text.includes('scope_ref');
      if(window.atlasTestModel){
        if(text.includes('本图：'))layoutCalls++;
        return await window.atlasTestModel(input.ordered_prompts);
      }
      if (text.includes('你是 Atlas 空间证据摘录器')) return '{"facts":[]}';
      if (text.includes('本图：')) {
        layoutCalls++;
        const scopes=JSON.parse(text.split('\n').find(line=>line.startsWith('本图：')).slice(3));layoutTargets.push(scopes.length);layoutKinds.push(...scopes.map(s=>s.kind));
        return scopes.map(scope=>JSON.stringify({op:'map.layout.request',ref:scope.map,data:{kind:scope.kind,
          spec:scope.kind==='floor'?{rooms:scope.baselineRooms}:scope.kind==='city'?{
            districts:[{id:scope.container.ref,name:scope.container.name,bank:'west',order:0}],
            buildings:scope.locations.filter(l=>l.kind==='building').map(l=>({id:l.ref,name:l.name,districtId:scope.container.ref,
              w:scope.childSpaces.find(c=>c.ref===l.ref)?.w??24,h:scope.childSpaces.find(c=>c.ref===l.ref)?.h??24})),enclosure:'open',riverWidth:0
          }:{surface:'mixed',zones:scope.locations.filter(l=>l.kind!=='room').map(l=>({id:l.ref,name:l.name,role:l.kind==='city'?'city':'other',size:'medium'})),features:[],links:[]}}})).join('\n');
      }
      if (text.includes('【布局格式纠错】')) retryCalls++;
      return calls===1?item.ops.map(o=>JSON.stringify(o)).join('\n'):'{"op":"noop"}';
    };
    host.name1='沈舟';host.chat.push({is_user:true,mes:'我现在在哪儿？',send_date:'demo-user'});
    await core.refresh();
    const before = window.releaseStartupSaves();
    await core.handleEvent('MESSAGE_SENT', 0);
    const prepared = Boolean(core.getState().pendingTurn);
    const prepareSaves = window.releaseStartupSaves() - before;
    host.chat.push({ is_user: false, mes: item.story, send_date: 'release-assistant-1' });
    await core.handleEvent('GENERATION_ENDED', 1);
    for (let n = 0; n < (window.atlasTestModel?12500:500) && core.getState().pendingTurn; n++) await new Promise(resolve => setTimeout(resolve, 20));
    const committed = core.getState();
    if (committed.pendingTurn) throw Error('Published automatic completion timed out');
    const commitSaves = window.releaseStartupSaves() - before;
    const read=await api.request('POST','/sql/chat/ui-read',{kind:'map',viewMode:'author'});
    core.setPanelOpen(true);
    return {calls,layoutCalls,retryCalls,layoutTargets,layoutKinds,prepareSaves,commitSaves,hasCuePrompt,prepared,stats:committed.receipts[0]?.status,issues:committed.receipts[0]?.detail?.receipt?.issues, maps:read.body.data?.items?.map(m=>[m.mapId,m.containerLocationId,m.storyCues?.length]),cues:read.body.data?.items?.flatMap(m=>m.storyCues??[])};
  },item);
  if(followup&&!probe){
    const after=await startupPage.evaluate(async()=>{
      const host=window.releaseStartupHost,{core,api}=window.releaseStartup;
      host.chat.push({is_user:true,mes:'海上有变化吗？',send_date:'second-user'});
      await core.handleEvent('MESSAGE_SENT',2);
      const generate=window.TavernHelper.generateRaw;
      let count=0;
      window.TavernHelper.generateRaw=async input=>{
        if(count++)return generate(input);
        return JSON.stringify({范围:'星潮海域',关系:[['东沙港','封闭','南锚地']]});
      };
      host.chat.push({is_user:false,mes:'星潮海域风暴来袭，南锚地与东沙港之间的航线封闭。沈舟仍在白帆港。',send_date:'second-assistant'});
      await core.handleEvent('GENERATION_ENDED',3);
      for(let n=0;n<500&&core.getState().pendingTurn;n++)await new Promise(r=>setTimeout(r,20));
      const read=await api.request('POST','/sql/chat/ui-read',{kind:'map',viewMode:'author'});
      return {count,receipt:core.getState().receipts[0]?.status,
        issues:core.getState().receipts[0]?.detail?.receipt?.issues,
        cues:read.body.data.items.flatMap(m=>m.storyCues??[]),
        maps:read.body.data.items.map(m=>m.mapId).sort()};
    });
    console.log('follow-up',after.count,after.receipt,after.issues);
    assert.equal(after.receipt,'committed');
    assert.deepEqual(after.maps,report.maps.map(m=>m[0]).sort());
    assert.equal(after.cues.length,report.cues.length);
    assert.equal(after.cues.filter(c=>c.value==='blocked').length,1);
    assert.equal(after.cues.filter(c=>c.value==='sea_lane').length,2);
    const original=report.cues.find(c=>c.kind==='intent');
    assert.deepEqual(after.cues.find(c=>c.kind==='intent'),original);
    console.log('second turn replaced only the closed leg, retaining the destination and map IDs');
    await startupPage.close();
    continue;
  }
  if(probe){
    const summary={id,pluginVersion,calls:report.calls,stats:report.stats,layoutCalls:report.layoutCalls,
      issues:report.issues?.map(i=>i.code),cues:report.cues?.length,attempts:probe.log};
    writeFileSync(resolve(output,id+'.summary.json'),JSON.stringify(summary,null,2));
    console.log(summary);
  }else console.log(JSON.stringify({...report,cues:report.cues?.length}).slice(0,1400));
  const frame=startupPage.frames().find(f=>f.url().includes('atlas-reference/index.html'));
  if(!frame)throw Error('missing frame');
  await frame.waitForFunction(()=>window.AtlasPreview?.data?.ROOT,null,{timeout:12000});
  await frame.evaluate(()=>AtlasPreview.switchView('author'));
  await frame.waitForFunction(()=>AtlasPreview.data.meta.viewMode==='author',null,{timeout:12000});
  await startupPage.waitForTimeout(450);
  const ready=await frame.evaluate(()=>{
    const d=AtlasPreview.data, nodes=[];
    function walk(n){nodes.push(n);for(const sub of n.children??[])walk(sub);}
    walk(d.ROOT);
    const city=nodes.find(n=>n.storyCues?.length);
    if(city)AtlasPreview.go(city.id);
    return {name:city?.name,locations:d.LOCATIONS.map(l=>l.name),cast:d.CAST.map(a=>a.name),size:city?.storyCues?.length};
  });
  console.log('available',JSON.stringify(ready));
  assert.ok(ready.size);
  assert.equal(report.hasCuePrompt,true);
  assert.equal(report.stats,'committed');
  assert.equal(report.commitSaves,1);
  assert.equal(report.prepareSaves,0);
  if(!probe){
  assert.equal(report.calls,2);
  assert.deepEqual(report.issues.map(r=>r.code).sort(),(item.warnings??[]).slice().sort());
  assert.equal(ready.size,item.cueCount??item.ops.filter(o=>o.op==='map.cue').length);
  }
  await frame.locator('#storyCityButton').click({timeout:5000});
  const dialog=frame.locator('dialog[open]');
  console.log((await dialog.innerText()).slice(0,240));
  await dialog.screenshot({path:resolve(output,item.id+'.png')});
  const result=await frame.evaluate(async ()=>{
    const {cityInput}=await import('/ui/atlas-urban/panel.mjs');
    const {storyView,citySvg}=await import('/ui/atlas-urban/view.mjs');
    const d=AtlasPreview.data;
    const find=n=>n.id===AtlasPreview.state.nodeId?n:n.children?.map(find).find(Boolean);
    const input=cityInput(find(d.ROOT),d),v=storyView(input);
    if(!v.ok)return v;
    const holder=document.createElement('div');holder.innerHTML=citySvg(v);
    const exact=holder.querySelector('svg').isEqualNode(document.querySelector('dialog[open] svg'));
    return {input,exact,form:v.city.form,anchorCount:v.city.anchors.length,roads:v.city.edges.length,buildings:v.city.buildings.filter(b=>!b.id).length,bridges:v.path?.passages.map(id=>v.city.anchors.find(a=>a.id===id)?.name),target:v.target};
  });
  console.log(JSON.stringify({...result,input:undefined}));
  assert.deepEqual(errors,[]);
  assert.equal(result.exact,true);
  if(!probe){
  assert.equal(result.anchorCount,item.count??item.ops.filter(o=>o.op==='location.upsert').length-1);
  assert.equal(!!result.bridges,item.route??true);
  if(item.form)assert.equal(result.form,item.form);
  }
  writeFileSync(resolve(output,item.id+'.json'),JSON.stringify({pluginVersion,item,report,result},null,2));
  await startupPage.close();
 }
}finally{await browser?.close();server.close()}
