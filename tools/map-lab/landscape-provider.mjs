/** Optional live Chat Completions adapter. No credentials in browser context,
 * logs, snapshots or result files. Only synthetic stories are sent. */
export function modelProbe(env,send=fetch){
  const key=env.ATLAS_TEST_KEY?.trim();
  const model=env.ATLAS_TEST_MODEL?.trim();
  if(!key||!model||!env.ATLAS_TEST_URL)throw Error('Missing ATLAS_TEST_URL, ATLAS_TEST_MODEL or ATLAS_TEST_KEY');
  let url;
  try{url=new URL(env.ATLAS_TEST_URL);}catch{throw Error('Invalid chat completions URL');}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)
    throw Error('Use a full HTTPS completions endpoint with no embedded credentials or query');
  const log=[];
  async function generate(messages){
    if(log.length>=3)throw Error('Three-request probe budget exhausted');
    const start=Date.now();
    const entry={attempt:log.length+1};
    log.push(entry);
    try{
      const response=await send(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(75000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
        body:JSON.stringify({model,stream:false,messages:messages.map(({role,content})=>({role,content}))})});
      entry.http=response.status;
      if(!response.ok)throw Error();
      const data=await response.json();
      const body=data?.choices?.[0]?.message?.content;
      if(typeof body!=='string'||!body.trim()||body.includes(key))throw Error();
      entry.characters=body.length;
      entry.sketch=body.includes('map.sketch')||body.includes('"地点"');
      entry.tokens=Number(data.usage?.total_tokens)||undefined;
      return body;
    }catch{
      entry.failed=true;
      throw Error('No usable model response. HTTP '+(entry.http??'unavailable'));
    }finally{entry.elapsedMs=Date.now()-start;}
  }
  return {generate,log};
}
