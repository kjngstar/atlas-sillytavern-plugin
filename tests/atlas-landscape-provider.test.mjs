import test from 'node:test';
import assert from 'node:assert/strict';
import {modelProbe} from '../tools/map-lab/landscape-provider.mjs';

const env={ATLAS_TEST_KEY:'secret-test-value',ATLAS_TEST_MODEL:'offline',ATLAS_TEST_URL:'https://fixture.invalid/v1/chat/completions'};
test('live adapter makes no call before generate and leaves credentials out of results',async()=>{
  let count=0;
  const probe=modelProbe(env,async(url,init)=>{
    count++;
    assert.equal(url.href,env.ATLAS_TEST_URL);
    assert.equal(init.redirect,'error');
    assert.equal(JSON.parse(init.body).messages[0].content,'synthetic story');
    return Response.json({choices:[{message:{content:'{"op":"map.sketch"}'}}]});
  });
  assert.equal(count,0);
  for(let i=0;i<3;i++)await probe.generate([{role:'user',content:'synthetic story'}]);
  await assert.rejects(probe.generate([]),/budget/);
  assert.equal(count,3);
  assert.equal(probe.log[0].sketch,true);
  assert.ok(!JSON.stringify(probe.log).includes(env.ATLAS_TEST_KEY));
});
test('live adapter refuses credential URLs and redacts failures and echoes',async()=>{
  for(const url of ['http://fixture.invalid','https://user:pass@fixture.invalid','https://fixture.invalid/?key=abc']){
    assert.throws(()=>modelProbe({...env,ATLAS_TEST_URL:url}));
  }
  for(const send of [async()=>{throw Error(env.ATLAS_TEST_KEY);},async()=>Response.json({choices:[{message:{content:env.ATLAS_TEST_KEY}}]})]){
    const probe=modelProbe(env,send);
    await assert.rejects(probe.generate([]),e=>!e.message.includes(env.ATLAS_TEST_KEY));
    assert.ok(!JSON.stringify(probe.log).includes(env.ATLAS_TEST_KEY));
  }
});
