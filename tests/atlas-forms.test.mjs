import test from 'node:test';
import assert from 'node:assert/strict';
import {solveCity,previewPath} from '../ui/atlas-urban/solve.mjs';
import {terrain} from '../ui/atlas-urban/terrain.mjs';
import {storyCueGroups,validCue,visibleCues} from '../src/atlas-story-cues.ts';
import plaza from './fixtures/atlas-city/plaza.json' with {type:'json'};
import delta from './fixtures/atlas-city/delta.json' with {type:'json'};
import base from './fixtures/atlas-city/turns.json' with {type:'json'};

const kinds=['radial','organic','hillside'];
function input(step,value,seed){
  const places=Object.entries(step.catalog).filter(([id])=>id.startsWith('L')&&id!=='L1').map(([id,name])=>({id,name}));
  const cues=step.observe.filter(o=>o.op==='map.cue'&&o.data.kind!=='form').map(o=>o.data);
  cues.push({kind:'form',scope_ref:'L1',value,...(value==='radial'&&step.series==='P'?{place_ref:'L2'}:{})});
  return {places,cues,seed};
}
const find=(city,id)=>city.anchors.find(a=>a.id===id);
const positions=city=>city.anchors.map(a=>[a.id,a.x,a.y,a.door]);
for(const value of kinds)test(value+' across 250 combinations of land, rivers, lake, coast and wall',()=>{
  for(const step of [plaza[0],delta[0],...base.filter((_,i)=>!(i%4))])for(let i=0;i<50;i++){
    const raw=input(step,value,''+i),city=solveCity(raw);
    assert.ok(city.ok,[step.series,i,city.reason].join('/'));
    const t=terrain({...raw,scale:city.scale});
    const keys=new Set(city.edges.map(e=>[e.a,e.b].sort().join('>')));
    assert.equal(keys.size,city.edges.length);
    assert.ok(city.edges.every(e=>e.length>0&&(e.via||e.points.every(p=>!t.wet(p)))));
    assert.ok(city.buildings.every(b=>b.pts.every(p=>!t.wet(p))));
    assert.ok(city.anchors.every(a=>a.role==='water'||city.edges.some(e=>e.a===a.door||e.b===a.door)));
    if(step.series==='P'){
      assert.equal(!!find(city,'L2').plaza,value==='radial');
      assert.ok(find(city,'L3').x<find(city,'L2').x&&find(city,'L5').y>find(city,'L2').y);
      assert.ok(city.anchors.every(a=>previewPath(city,'L3',a.id)));
    }else if(step.series==='D'){
      assert.deepEqual(previewPath(city,'L2','L5','L9').passages,['L7','L9']);
      assert.ok(t.wet(find(city,'L3').jetty));
    }else if(step.series==='M')assert.deepEqual(previewPath(city,'L4','L5').passages,['L7']);
    else if(step.series==='H')assert.ok(t.wet(find(city,'L2').jetty)&&t.wet(find(city,'L3').jetty));
    else assert.ok(city.wall.length);
  }
});
test('same seed changes graph topology, renaming and later arrival preserve earlier slots',()=>{
  const sizes=new Set();
  for(const form of [...kinds,'grid']){
    const m=input(plaza[0],form,'P'),c=solveCity(m);
    sizes.add(c.edges.length);
    const later=solveCity({...m,places:[{id:'A0',name:'茶楼',arrival:1},...m.places.toReversed().map(p=>({...p,name:'改名'}))]});
    assert.deepEqual(positions(later).filter(([id])=>id!=='A0'),positions(c));
    assert.equal(c.contours.length>0,form==='hillside');
    assert.equal(c.plazas.length>0,form==='radial');
  }
  assert.equal(sizes.size,4);
});
test('city morphology is unique per scope, hub visibility enforced and invalid requests rejected',()=>{
  const model=input(plaza[0],'radial','P'),hub=model.cues.at(-1);
  assert.ok(validCue(hub));
  for(const extra of [{value:'organic'},{value:'unknown'},{x:42}])assert.equal(validCue({...hub,...extra}),false);
  const frame={},issues=[];
  const port={selectOne:(_,b,id)=>({id,status:'active',kind:id==='L1'?'city':'other',parent_location_id:'L1'}),
    selectWhere:()=>[{id:'map',row_rev:1,frame_json:frame}]};
  for(const [n,cue] of [hub,{kind:'form',scope_ref:'L1',value:'organic'}].entries()){
    const effects=[{type:'storyCue',opId:String(n),publicStory:true,basis:{sources:[]},cue}];
    const groups=storyCueGroups(port,port,'branch','t'+n,effects,issues);
    Object.assign(frame,groups[0].mutations[0].after.frame_json);
    assert.deepEqual(visibleCues(frame,'L1',true,()=>true),[cue]);
    if(!n)assert.deepEqual(visibleCues(frame,'L1',true,(_,id)=>id!=='L2'),[]);
  }
  assert.deepEqual(issues,[]);
  const wrongRef=solveCity({...model,cues:[{...hub,place_ref:'missing'}]});
  assert.equal(wrongRef.reason,'INVALID_HUB');
  assert.equal(wrongRef.unplaced.length,model.places.length);
});
