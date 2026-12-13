import test from 'node:test';
import assert from 'node:assert/strict';
import delta from './fixtures/atlas-city/delta.json' with {type:'json'};
import {solveCity,previewPath} from '../ui/atlas-urban/solve.mjs';
import {terrain} from '../ui/atlas-urban/terrain.mjs';
import {validCue,storyCueGroups,visibleCues} from '../src/atlas-story-cues.ts';
import {cityInput} from '../ui/atlas-urban/panel.mjs';

function sample(seed='D',round=1){
  const places=Object.entries(delta[round-1].catalog).filter(([id])=>id!=='L1'&&id.startsWith('L'))
    .map(([id,name])=>({id,name,arrival:delta.findIndex(s=>s.catalog[id])}));
  const cues=delta.slice(0,round).flatMap(s=>s.observe.filter(o=>o.op==='map.cue').map(o=>({...o.data})));
  return {seed,places,cues};
}
const find=(city,id)=>city.anchors.find(a=>a.id===id);
const footprint=c=>c.anchors.map(({id,x,y,door})=>[id,x,y,door]);
test('parallel rivers, land between, lake and shore access across 100 seeds',()=>{
  for(let n=0;n<100;n++){
    const input=sample(String(n)),c=solveCity(input);
    assert.ok(c.ok,n+': '+c.reason);
    const t=terrain({...input,scale:c.scale});
    assert.equal(c.waterBodies.length,3);
    assert.equal(new Set(c.edges.map(e=>e.id)).size,c.edges.length);
    assert.ok(c.edges.every(e=>e.length>0&&(e.via||e.points.every(p=>!t.wet(p)))));
    assert.ok(c.buildings.every(b=>b.pts.every(p=>!t.wet(p))));
    for(const r of input.cues.filter(r=>r.value.endsWith('_bank'))){
      assert.ok(t.sideOf(find(c,r.place_ref),r.other_ref).includes(r.value.split('_')[0]));
    }
    const pier=find(c,'L3');
    assert.equal(pier.waterId,'L11');
    assert.ok(t.wet(pier.jetty)&&!t.wet(pier));
    assert.deepEqual(previewPath(c,'L2','L5','L9').passages,['L7','L9']);
    assert.deepEqual(previewPath(c,'L5','L2','L10').passages,['L10','L7']);
    const reversed=solveCity({...input,cues:input.cues.toReversed(),places:input.places.toReversed()});
    assert.deepEqual(footprint(c),footprint(reversed));
  }
});
test('closure reroutes, no crossing invented on disconnection',()=>{
  const open=solveCity(sample()),closed=solveCity(sample('D',3));
  assert.deepEqual(previewPath(open,'L2','L5').passages,['L7','L10']);
  assert.deepEqual(previewPath(closed,'L2','L5').passages,['L7','L9']);
  assert.deepEqual(open.edges,closed.edges);
  assert.equal(previewPath(closed,'L2','L5','L10'),null);
  const model=sample('D',3);
  model.cues.push({kind:'access',value:'closed',place_ref:'L9'});
  assert.equal(previewPath(solveCity(model),'L2','L5'),null);
});
test('new addresses preserve existing parcels after reload, even when sorted first',()=>{
  const small=sample(),orig=solveCity(small),more=sample('D',4);
  more.places.push(...Array.from({length:4},(_,i)=>({id:'A'+i,name:'小店'+i,arrival:4})));
  const data={LOCATIONS:more.places.map(p=>({...p,entityKind:'building',parentLocationId:'L1'})),CAST:[],meta:{}};
  const model=cityInput({mapId:'D',containerLocationKind:'city',containerLocationId:'L1',storyCues:more.cues},data);
  const city=solveCity(model);
  assert.ok(city.ok,city.reason);
  assert.deepEqual(footprint(city).filter(([id])=>find(orig,id)),footprint(orig));
  assert.deepEqual(city.waterBodies,orig.waterBodies);
  assert.deepEqual(footprint(city),footprint(solveCity({...model,previous:orig})));
});
test('roads respect both axes and never bridge a tributary junction',()=>{
  for(let n=0;n<25;n++){
    const input=sample(String(n));
    input.places=input.places.filter(p=>!['L3','L10','L11'].includes(p.id));
    const ids=input.places.map(p=>p.id);
    input.cues=input.cues.filter(c=>ids.includes(c.place_ref));
    for(const c of input.cues){
      if(c.place_ref==='L8')c.axis='east_west';
      if(c.other_ref==='L8'&&c.kind==='relative')c.value=c.place_ref==='L4'?'north_bank':'south_bank';
    }
    const t=terrain(input),city=solveCity(input);
    assert.ok(city.ok,city.reason);
    assert.equal(city.edges.filter(e=>e.via).length,2);
    for(const a of city.anchors.filter(a=>a.crossing)){
      assert.ok(t.wet(a));
      assert.ok(a.ends.every(pt=>!t.wet(t.point(...pt))));
    }
    assert.ok(city.edges.filter(e=>!e.via).every(e=>e.points.every(p=>!t.wet(p))));
  }
});
test('malformed water references and contradictory order preserve member list',()=>{
  const input=sample();
  for(const [cue,reason] of [
    [{kind:'relative',place_ref:'L4',other_ref:'L6',value:'north_bank'},'BANK_AXIS_CONFLICT'],
    [{kind:'relative',place_ref:'L8',other_ref:'L6',value:'west'},'WATER_ORDER_CONFLICT'],
    [{kind:'crossing',place_ref:'L4',other_ref:'L11',value:'bridge'},'INVALID_CROSSING']
  ]){
    const city=solveCity({...input,cues:[...input.cues,cue]});
    assert.equal(city.reason,reason);
    assert.equal(city.unplaced.length,input.places.length);
  }
});
test('journal keeps independent water identities and two bank constraints on one parcel',()=>{
  const {cues}=sample();
  assert.ok(cues.every(validCue));
  const port={selectOne:(_,b,id)=>({id,status:'active',kind:id==='L1'?'city':'other',parent_location_id:'L1'}),
    selectWhere:()=>[{id:'scope',row_rev:1,frame_json:{}}]};
  const issues=[];
  const groups=storyCueGroups(port,port,'branch','turn',cues.map((cue,i)=>({cue,type:'storyCue',opId:String(i),publicStory:true,basis:{sources:[]}})),issues);
  assert.deepEqual(issues,[]);
  const frame=groups[0].mutations[0].after.frame_json;
  const all=visibleCues(frame,'L1',true,()=>true);
  assert.equal(all.filter(c=>c.kind==='water').length,3);
  assert.equal(all.filter(c=>c.kind==='relative'&&c.place_ref==='L4').length,2);
  assert.equal(visibleCues(frame,'L1',true,(_,id)=>id!=='L8').some(c=>Object.values(c).includes('L8')),false);
});
