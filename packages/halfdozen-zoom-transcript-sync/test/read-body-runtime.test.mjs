import assert from 'node:assert/strict';
import test from 'node:test';
import {ProviderSimulator,startRuntime,syntheticVtt,retrieveVerified} from './runtime-support.mjs';

test('actual Worker honors a body-only read cooldown and revalidates without writes', {timeout:30000}, async()=>{
  const sim=new ProviderSimulator(),base=sim.handle;
  let armed=false,rejectedAt=0,retriedAt=0,sourceId='';
  sim.handle=async request=>{
    const u=new URL(request.url);
    if(armed&&u.hostname==='api.notion.com'&&request.method==='GET'&&u.pathname===`/v1/pages/${sourceId}`){
      if(!rejectedAt){rejectedAt=Date.now();return Response.json({code:'rate_limited',additional_data:{rate_limit_reason:'public_api_request_rate_limit',retry_after:'3'}},{status:429});}
      if(!retriedAt)retriedAt=Date.now();
    }
    return base(request);
  };
  const runtime=await startRuntime(sim,{NOTION_TRANSCRIPT_GATE_ENABLED:'true'});
  try{
    const raw=syntheticVtt(3);sim.addRecording('read-body-runtime',new Date(Date.now()-600000).toISOString(),raw);
    await runtime.cron();
    const until=Date.now()+5000;
    while(!sim.queued.length&&Date.now()<until)await new Promise(r=>setTimeout(r,10));
    assert.equal(sim.queued.length,1);
    const message=sim.queued[0],key=JSON.stringify([message.canonicalMeetingKey,message.meetingDate]);
    assert.equal((await runtime.delivery(message)).retryMessages.length,0);
    const before=await retrieveVerified(runtime,key);sourceId=before.pageId;
    if(!sourceId)sourceId=(await runtime.db.prepare('SELECT page_id FROM transcript_ingestion WHERE meeting_key=?').bind(key).first()).page_id;
    const journalBefore=(await runtime.db.prepare('SELECT operation_key,reserved_at FROM transcript_write_journal ORDER BY operation_key').all()).results;
    const mutationsBefore=sim.mutations;armed=true;
    assert.equal((await runtime.delivery(message)).retryMessages.length,0);
    assert.ok(rejectedAt>0&&retriedAt>0);
    assert.ok(retriedAt-rejectedAt>=2900,'body-only three-second cooldown must not fall back to one second');
    assert.equal(sim.mutations,mutationsBefore,'unchanged successful revalidation emits no Notion mutation');
    const after=await retrieveVerified(runtime,key);assert.equal(after.original,raw);
    assert.deepEqual((await runtime.db.prepare('SELECT operation_key,reserved_at FROM transcript_write_journal ORDER BY operation_key').all()).results,journalBefore);
    assert.equal(sim.deniedNetwork.length,0);
  }finally{await runtime.mf.dispose();}
});
