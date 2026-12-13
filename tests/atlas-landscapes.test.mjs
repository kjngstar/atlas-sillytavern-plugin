import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {storyView,citySvg} from '../ui/atlas-urban/view.mjs';
import {cityInput} from '../ui/atlas-urban/panel.mjs';
import {random} from '../ui/atlas-urban/terrain.mjs';
import {surface} from '../ui/atlas-urban/relief.mjs';
import {trace} from '../ui/atlas-urban/landscape.mjs';
import {validCue,visibleCues,storyCueGroups} from '../src/atlas-story-cues.ts';

const cases=JSON.parse(readFileSync(new URL('./fixtures/atlas-landscapes/turns.json',import.meta.url)));
function input(index,seed='scenario'){
  const {ops}=cases[index],select=op=>ops.filter(o=>o.op===op);
  const places=select('location.upsert').slice(1).map(o=>({id:o.ref,name:o.data.name}));
  const cast=select('character.upsert').map(o=>({id:o.ref,hero:o.data.role==='protagonist',at:o.data.location_ref,name:o.data.name}));
  return {seed,places,cast,cues:select('map.cue').map(o=>({...o.data}))};
}

for(const [index,form] of ['mountain','ocean','wilderness'].entries()){
  test(form+' — bearings, terrain masks and routes across 24 seeds',()=>{
    for(let i=0;i<24;i++){
      const model=input(index,'sample-'+i);
      const v=storyView(model),msg=form+' '+i;
      assert.ok(v.ok,msg+' '+v.reason);
      const c=v.city;
      assert.equal(c.form,form);
      assert.equal(c.buildings.length,0);
      assert.equal(c.edges.length,3,msg);
      assert.equal(v.path?.edges.length,2,msg);
      const find=id=>c.anchors.find(p=>p.id===id);
      for(const r of model.cues.filter(c=>c.kind==='relative')){
        const a=find(r.place_ref),b=find(r.other_ref);
        const d={north:b.y-a.y,south:a.y-b.y,west:b.x-a.x,east:a.x-b.x,on:a.parent===b.id?1:0};
        assert.ok(d[r.value]>0,msg+' '+JSON.stringify(r));
      }
      const field=surface({width:c.width,height:c.height,form,
        anchors:c.anchors.map(a=>({...a,...a.origin})),rand:k=>random(c.seed+'|'+form+'|'+k)});
      for(const edge of c.edges){
        const points=edge.points;
        for(let n=1;n<points.length;n++){
          const a=points[n-1],b=points[n];
          const count=Math.ceil(Math.hypot(a.x-b.x,a.y-b.y));
          for(let j=0;j<=count;j++){
            const k=field.cell({x:a.x+(b.x-a.x)*j/count,y:a.y+(b.y-a.y)*j/count});
            assert.equal(field.blocked[k],0,msg+' crossed terrain at '+k);
          }
        }
      }
    }
  });
}

test('intent does not open roads, blocked segments and closed stops preserve terrain',()=>{
  for(let i=0;i<3;i++){
    const m=input(i),v=storyView(m);
    const link=m.cues.find(c=>c.kind==='link'&&v.path.edges.includes(JSON.stringify([c.from_ref,c.to_ref])));
    m.cues.push({...link,from_ref:link.to_ref,to_ref:link.from_ref,value:'blocked'});
    const w=storyView(m);
    assert.equal(w.path,null);
    assert.deepEqual(w.city.anchors,v.city.anchors);
    assert.deepEqual(w.city.art,v.city.art);
    m.cues.pop();
    m.cues.push({kind:'access',place_ref:link.to_ref,value:'closed'});
    assert.equal(storyView(m).path,null);
    m.cues=m.cues.filter(c=>c.kind!=='link'&&c.kind!=='access');
    assert.equal(storyView(m).path,null);
    assert.equal(storyView(m).city.edges.length,0);
    assert.equal(storyView(m).target,v.target);
  }
});
test('routing cannot cut corners between two blocked cells',()=>{
  const f={nx:5,ny:5,sea:true,blocked:new Uint8Array(25),heightmap:new Float32Array(25),cost:new Float32Array(25).fill(1),
    coord:i=>({x:i%5,y:Math.floor(i/5)}),cell:({x,y})=>Math.round(x)+5*Math.round(y)};
  f.blocked[7]=f.blocked[11]=1;
  assert.equal(trace(f,f.coord(6),f.coord(18)),null);
});
test('POV removes hidden endpoints. Regional view needs explicit terrain and a visible place',()=>{
  const m=input(0);
  assert.ok(m.cues.every(validCue));
  const frame={atlasStoryCuesV1:m.cues.map(cue=>({cue,publicStory:true}))};
  const cues=visibleCues(frame,'new:zone',true,(_,id)=>id==='new:zone'||id==='new:p0');
  assert.ok(!cues.some(c=>c.kind==='link'));
  const data={LOCATIONS:[{...m.places[0],parentLocationId:'new:zone'}],CAST:[]};
  for(const kind of ['region','natural']){
    const node={containerLocationId:'new:zone',containerLocationKind:kind,mapId:'area'};
    assert.equal(cityInput(node,data),null);
    node.storyCues=cues;
    assert.equal(storyView(cityInput(node,data)).city.anchors.length,1);
  }
});
test('regional map journal replaces a link in reverse direction, rejects city form',()=>{
  const m=input(1),link=m.cues.find(c=>c.kind==='link'),bio=m.cues[0];
  const port={selectOne:(_,b,id)=>({kind:id==='new:zone'?'region':'natural',status:'active',parent_location_id:'new:zone'}),
    selectWhere:()=>[{frame_json:{},row_rev:1,id:'m'}]};
  const issues=[];
  const batch=[bio,link,{...link,from_ref:link.to_ref,to_ref:link.from_ref,value:'blocked'},{...bio,kind:'form',value:'grid'}];
  const groups=storyCueGroups(port,port,'b','t',batch.map((cue,i)=>({cue,type:'storyCue',hash:String(i),key:'story:1',opId:String(i),basis:{sources:[]}})),issues);
  assert.equal(issues.length,1);
  const rows=groups[0].mutations[0].after.frame_json.atlasStoryCuesV1;
  assert.deepEqual(rows.map(r=>r.cue.value),['ocean','blocked']);
});
test('sparse urban scene stays local, generation is repeatable',()=>{
  const v=storyView(input(3));
  assert.equal(v.city.form,'local');
  assert.ok(v.city.buildings.length<40);
  for(let i=0;i<4;i++)assert.equal(citySvg(storyView(input(i))),citySvg(storyView(input(i))));
});
