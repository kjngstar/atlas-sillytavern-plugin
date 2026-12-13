import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseOperations,extractPayload} from '../src/atlas-ops-parser.ts';
import {expandSketches} from '../src/atlas-map-sketch.ts';
import {validCue,storyCueGroups} from '../src/atlas-story-cues.ts';

const items=JSON.parse(readFileSync(new URL('./fixtures/atlas-landscapes/sketch.json',import.meta.url)));
const scope='霜脊山地';
const sample={范围:scope,环境:'山地',地点:['白鹿营地','霜刃峰'],关系:[['霜刃峰','西','白鹿营地']]};
const source={key:'story:1',kind:'story',text:items[0].story,hash:'a'};
const sources=[source];
function expand(data,rows=[],snapshot=sources){
  const json=typeof data==='string'?data:JSON.stringify(data);
  const parsed=parseOperations(extractPayload(json).payload,{phase:'observe',acceptSketch:true});
  const refs=rows.map((r,i)=>({id:r.id,alias:'L'+(i+1),kind:'location'}));
  const tables={selectWhere:()=>[],selectOne:(_,b,id)=>rows.find(r=>r.id===id)};
  const ops=expandSketches(parsed.operations,{refs,tables,branch:'b',sources:snapshot},parsed.issues);
  const cues=ops.filter(o=>o.value.op==='map.cue').map(o=>o.value.data);
  assert.ok(cues.every(validCue));
  return {ops,cues,issues:parsed.issues,places:ops.filter(o=>o.value.op==='location.upsert')};
}
test('sketch is opt-in, observe only, complete JSON only',()=>{
  for(const opt of [{phase:'observe'},{phase:'repair',acceptSketch:true}]){
    assert.equal(parseOperations(JSON.stringify(sample),opt).operations.length,0);
  }
  assert.equal(expand(JSON.stringify(sample).slice(0,-2)).ops.length,0);
  assert.equal(expand({...sample,sql:'x'}).ops.length,0);
  const s=expand('```json\n'+JSON.stringify(sample,null,2)+'\n```');
  assert.equal(s.places.length,3);
  assert.ok(s.ops.every(o=>o.value.source==='story:1'));
});
test('sketch respects source boundaries and rejects invented places',()=>{
  assert.equal(expand(sample,[],[{...source,key:'recent:1'}]).ops.length,0);
  assert.equal(expand(sample,[],[source,{...source,key:'story:2'}]).ops.length,0);
  assert.equal(expand({op:'map.sketch',data:sample,source:'story:0'}).ops.length,0);
  const {places,issues}=expand({...sample,地点:['白鹿营地','虚构堡垒',null]});
  assert.equal(places.length,2);
  assert.ok(issues.some(i=>i.code==='SKETCH_PLACE'));
});
test('use an explicit heading if the model omits scope, never invent a scope',()=>{
  const x=expand({地点:['白鹿营地','霜刃峰']});
  assert.equal(x.places[0].value.data.name,scope);
  assert.equal(x.cues[0].value,'mountain');
  assert.equal(expand({地点:['白鹿营地']},[],[{...source,text:'白鹿营地外一片寂静。'}]).places.length,0);
});
test('stable aliases, exact prior names and duplicate names across scopes',()=>{
  const rows=[{id:'area',name:scope,kind:'region'},{id:'camp',name:'白鹿营地',aliases_json:'["旧营"]',kind:'natural',parent_location_id:'area'},
    {id:'other',name:'白鹿营地',kind:'natural',parent_location_id:'elsewhere'}].map(r=>({...r,status:'active'}));
  const d={范围:scope,地点:['旧营','白鹿营地','霜刃峰'],关系:[['旧营','西边','霜刃峰']]};
  const a=expand(d,rows);
  assert.equal(a.places.length,1);
  assert.equal(a.places[0].value.data.parent_ref,'L1');
  assert.equal(a.cues.find(c=>c.kind==='relative').place_ref,'L2');
  assert.deepEqual(a,expand(d,rows));
  assert.equal(expand(sample,[...rows,{...rows[0],id:'second'}]).ops.length,0);
});
test('sketch rows and normal updates coexist without duplicate declarations',()=>{
  const existing={op:'location.upsert',ref:'new:sketch_1',data:{name:scope,kind:'region'}};
  const raw=[existing,{op:'map.sketch',data:sample},{op:'item.upsert',ref:'new:key',data:{name:'钥匙'}}];
  const {ops,places}=expand(raw);
  assert.equal(places.length,3);
  assert.equal(new Set(places.map(p=>p.value.ref)).size,3);
  assert.equal(ops.at(-1).value.ref,'new:key');
});
test('a relation cycle cannot erase an older bearing, adjacent valid facts survive',()=>{
  const cue=(a,b)=>({kind:'relative',scope_ref:'root',place_ref:a,other_ref:b,value:'west'});
  const saved={cue:cue('a','b'),publicStory:true,hash:'a',key:'story:0'};
  const table={selectOne:(_,branch,id)=>({id,kind:id==='root'?'region':'natural',parent_location_id:'root',status:'active'}),
    selectWhere:()=>[{id:'m',row_rev:1,frame_json:{atlasStoryCuesV1:[saved]}}]};
  const issues=[];
  const effects=[cue('b','c'),cue('c','a'),cue('b','a'),cue('a','d')].map((cue,i)=>({type:'storyCue',cue,opId:'sketch_'+i,basis:{sources:[]}}));
  const result=storyCueGroups(table,table,'b','t',effects,issues);
  assert.equal(issues.length,2);
  assert.deepEqual(result[0].mutations[0].after.frame_json.atlasStoryCuesV1.map(r=>r.cue),[saved.cue,cue('b','c'),cue('a','d')]);
});
test('all compact fixtures emit legal cues. No missing roads or actor moves inferred',()=>{
  for(const item of items){
    const {places,cues}=expand(item.ops,[],[{...source,text:item.story}]);
    assert.equal(places.length,item.count+1);
    if(!item.route)assert.ok(!cues.some(c=>['intent','link'].includes(c.kind)));
  }
});

test('follow-up can close an existing leg without resending the place list',()=>{
  const rows=[{id:'sea',name:'星潮海域',kind:'region'},
    {id:'west',name:'南锚地',parent_location_id:'sea',kind:'natural'},
    {id:'east',name:'东沙港',parent_location_id:'sea',kind:'natural'}].map(r=>({...r,status:'active'}));
  const result=expand({范围:'星潮海域',关系:[['东沙港','封闭','南锚地']]},rows,
    [{...source,text:'星潮海域里，南锚地到东沙港的航线已经封闭。'}]);
  assert.deepEqual(result.cues,[{kind:'link',scope_ref:'L1',value:'blocked',from_ref:'L3',to_ref:'L2'}]);
  assert.equal(result.places.length,0);
});
