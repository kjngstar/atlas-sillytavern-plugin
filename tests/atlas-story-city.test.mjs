import test from 'node:test';
import assert from 'node:assert/strict';
import turns from './fixtures/atlas-city/turns.json' with {type:'json'};
import invalid from './fixtures/atlas-city/reject-schema.json' with {type:'json'};
import {solveCity,previewPath} from '../ui/atlas-urban/solve.mjs';
import {terrain} from '../ui/atlas-urban/terrain.mjs';
import {storyView,citySvg} from '../ui/atlas-urban/view.mjs';
import {cityInput} from '../ui/atlas-urban/panel.mjs';
import {visibleCues} from '../src/atlas-story-cues.ts';
import {normalizeOperation} from '../src/atlas-ops-normalize.ts';
import {compileOperations} from '../src/atlas-ops-compile.ts';
import {parseOperations} from '../src/atlas-ops-parser.ts';

function sample(series='M'){
  const t=turns.find(r=>r.series===series);
  const places=Object.entries(t.catalog).filter(([id])=>id.startsWith('L')&&id!=='L1').map(([id,name])=>({id,name}));
  const cues=t.observe.filter(o=>o.op==='map.cue').map(o=>({...o.data}));
  return {places,cues,seed:series,mapId:series};
}
const find=(city,id)=>city.anchors.find(a=>a.id===id);
const net=c=>c.edges.map(e=>[e.a,e.b,e.points.map(p=>[p.x,p.y])]);
test('no input coordinates: 300 generated cities respect the river, coast and enclosure',()=>{
 for(const type of ['M','H','W'])for(let n=0;n<100;n++){
  const input={...sample(type),seed:String(n)}, t=terrain(input);
  const c=solveCity(input);
  assert.ok(c.ok,c.reason);
  assert.ok(c.buildings.length>10);
  assert.ok(c.anchors.every(a=>a.role==='water'||c.nodes.some(x=>x.id===a.door)));
  assert.ok(c.edges.every(e=>e.length>0&&(e.via||e.points.every(p=>!t.wet(p)))));
  assert.ok(c.buildings.every(b=>b.pts.every(p=>!t.wet(p))));
  if(type==='M'){
    assert.ok(t.offset(find(c,'L2'))<-t.half&&t.offset(find(c,'L5'))>t.half);
    assert.ok(find(c,'L3').x>find(c,'L2').x);
    const route=previewPath(c,'L4','L5','L7');
    assert.ok(route.estimated&&route.edges.includes(c.edges.find(e=>e.via==='L7').id));
  }else if(type==='H'){
    assert.ok(find(c,'L4').x<find(c,'L3').x);
    assert.ok(t.wet(find(c,'L2').jetty)&&t.wet(find(c,'L3').jetty));
    assert.equal(c.edges.some(e=>e.via),false);
  }else{
    assert.ok(c.wall.length>0&&!c.water.length);
    assert.ok(find(c,'L2').y<find(c,'L6').y&&find(c,'L3').x<find(c,'L4').x);
  }
 }
});
test('stable under renaming, member order, closure and incremental infill',()=>{
 const a=sample(),city=solveCity(a);
 const renamed=solveCity({...a,places:a.places.toReversed().map(p=>({...p,name:'<试验>'})),cues:a.cues.toReversed()});
 assert.deepEqual(renamed.anchors.map(x=>x.slot),city.anchors.map(x=>x.slot));
 assert.deepEqual(net(renamed),net(city));
 const closed=solveCity({...a,cues:[...a.cues,{kind:'access',place_ref:'L7',value:'closed'}]});
 assert.equal(previewPath(closed,'L4','L5'),null);
 assert.deepEqual(net(closed),net(city));
 const extra=solveCity({...a,previous:city,places:[...a.places,{id:'A0',name:'新店'}]});
 for(const p of city.anchors)assert.equal(find(extra,p.id).slot,p.slot);
 const noBridge=solveCity({...a,cues:a.cues.filter(x=>x.place_ref!=='L7'),places:a.places.filter(p=>p.id!=='L7')});
 assert.equal(previewPath(noBridge,'L4','L5'),null);
 const rotated=solveCity({...a,cues:a.cues.map(c=>c.kind==='water'?{...c,axis:'north_south'}:{...c,value:({north_bank:'west_bank',south_bank:'east_bank'})[c.value]??c.value})});
 assert.ok(rotated.ok&&find(rotated,'L3').x>find(rotated,'L2').x);
 assert.notDeepEqual(net(rotated),net(city));
 const conflict=solveCity({...a,cues:[...a.cues,{kind:'relative',place_ref:'L3',other_ref:'L2',value:'west'}]});
 assert.equal(conflict.ok,false);
 assert.match(conflict.reason,/CONFLICT/);
});
test('12 scripted turns: compile actual JSONL and project actors without injecting expected positions',()=>{
 for(const series of ['M','H','W']){
   const positions={},cues=[];
   let old;
   for(const step of turns.filter(t=>t.series===series)){
     const operations=parseOperations(step.observe.map(o=>JSON.stringify(o)).join('\n'),{phase:'observe'}).operations;
     const knownRefs=Object.keys(step.catalog).map(id=>({id,alias:id,kind:id[0]==='C'?'character':'location'}));
     const snapshot=Object.entries(step.source).map(([key,text])=>({key,text,kind:'story',hash:step.id}));
     const result=compileOperations({operations:operations.filter(o=>o.value.op==='map.cue'),phase:'observe',sources:{phase:'observe',snapshot,clockS:0},
       anchor:{branchId:'demo',chatUid:'demo',variantKey:'0'},tables:{},revision:0,clockS:0,knownRefs});
     assert.deepEqual(result.issues.filter(x=>x.severity==='error'),[]);
     for(const op of operations)if(op.value.op==='character.upsert')positions[op.value.ref]=op.value.data.location_ref;
     for(const e of result.merged.effects??[]){
       if(e.cue.kind==='intent')for(let i=cues.length-1;i>=0;i--)if(cues[i].kind==='intent')cues.splice(i,1);
       cues.push(e.cue);
     }
     const view=storyView({...sample(series),cues,cast:Object.entries(positions).map(([id,at])=>({id,name:step.catalog[id],at,hero:id==='C1'}))});
     assert.ok(view.ok);
     assert.deepEqual(Object.fromEntries(view.cast.map(c=>[c.id,c.at])),step.after);
     assert.equal(view.target??null,step.activeIntent);
     if(old)assert.deepEqual(net(view.city),old);
     old=net(view.city);
   }
 }
});
test('reject invalid shapes and stale or invisible references, escape user supplied SVG names',()=>{
 for(const row of invalid)assert.equal(normalizeOperation(row,'observe').op,null);
 const frame={atlasStoryCuesV1:sample().cues.map(cue=>({cue,publicStory:true}))};
 const filtered=visibleCues(frame,'L1',true,(_,id)=>id!=='L5');
 assert.ok(!JSON.stringify(filtered).includes('L5')&&filtered.length);
 assert.deepEqual(visibleCues(frame,'L1',true,()=>false),[]);
 const input=sample();
 input.places[0].name='<script>bad';
 assert.ok(!citySvg(storyView(input)).includes('<script>'));
 const data={LOCATIONS:input.places.map(a=>({...a,parentLocationId:'L1',entityKind:'building'})),CAST:[],meta:{}};
 const model=cityInput({mapId:'x',containerLocationKind:'city',containerLocationId:'L1',storyCues:filtered},data);
 assert.equal(model.cues.length,filtered.length);
});
