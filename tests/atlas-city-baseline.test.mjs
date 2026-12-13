import test from 'node:test';
import assert from 'node:assert/strict';
import {generateCity} from '../vendor/atlas-spatial/index.mjs';
import {projectReferenceData} from '../ui/atlas-reference-data.mjs';

test('legacy town: seed affects decorative blocks, not registered addresses or roads',()=>{
  const scope={chatId:'a',branchId:'b',revision:1,viewMode:'author'};
  const districts=['west','east'].map((bank,i)=>({id:'d'+i,name:bank,bank,order:0}));
  const buildings=Array.from({length:10},(_,i)=>({id:'b'+i,name:'shop'+i,districtId:'d'+(i%2),w:i<2?10:25,h:15}));
  const locations=[...districts,...buildings].map(b=>b.id);
  const map={id:'m',name:'柳溪镇',metersPerCell:1,frame:{cols:620,rows:388}};
  const roads=new Set(),real=new Set(),decoration=new Set();
  for(let seed=1;seed<=8;seed++){
    const res=generateCity({enclosure:'open',riverWidth:19,blocksPerDistrict:16,districts,buildings},
      {scope,currentScope:scope,map,seed:String(seed),entities:{locations,characters:[],items:[],routes:[]}});
    assert.ok(res.ok,JSON.stringify(res.issues));
    const l=res.scene.layout;
    roads.add(JSON.stringify(l.roads.map(r=>[r.a,r.b,r.width])));
    real.add(JSON.stringify(l.buildings.filter(b=>!b.decorative).map(b=>[b.id,b.x,b.y])));
    decoration.add(JSON.stringify(l.buildings.filter(b=>b.decorative)));
    const data=projectReferenceData({mapView:{items:[{...map,mapId:'m',containerLocationId:'town',containerLocationKind:'city',points:[],routes:[]}]},
      sceneView:{items:[{mapId:'m',scene:res.scene}]},catalogView:{items:locations.map(entityId=>({entityKind:'location',entityId,mapId:'m'}))}});
    const plan=data.ROOT.geo.townPlan;
    assert.equal(plan.backgroundParcels.length,32);
    assert.equal(plan.parcels.length,10);
    assert.equal(plan.parcels.filter(b=>b.markerOnly).length,2);
    assert.ok(plan.backgroundParcels.every(b=>!b.id));
    assert.equal(data.LOCATIONS.length,locations.length);
  }
  assert.deepEqual([roads.size,real.size,decoration.size],[1,1,8]);
});
