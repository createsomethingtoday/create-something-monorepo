import test from 'node:test';
import assert from 'node:assert/strict';
import {notionTestExports} from '../src/notion';
const env = {NOTION_API_KEY:'synthetic',NOTION_DATABASE_ID:'synthetic',NOTION_WRITE_MODE:'api'} as any;
for (const header of [true,false]) {
  test(`actual candidate page reader: body retry_after45, Retry-After header ${header?'present':'absent'}`, async t => {
    let calls = 0; const waits:number[] = [];
    t.mock.method(Math,'random',()=>0);
    t.mock.method(globalThis,'setTimeout',(resolve:()=>void,ms:number)=>{waits.push(ms);queueMicrotask(resolve);return 1;});
    t.mock.method(globalThis,'fetch',async(url:unknown,init:RequestInit)=>{
      assert.match(String(url),/\/pages\/synthetic-page$/);assert.equal(init.method,'GET');calls++;
      return Response.json({code:'rate_limited',additional_data:{rate_limit_reason:'public_api_request_rate_limit',retry_after:'45'}},{status:429,headers:header?{'Retry-After':'45'}:{}});
    });
    await assert.rejects(notionTestExports.createNotionTransport(env).getPage('synthetic-page'),/Notion API error \(429\)/);
    assert.equal(calls,3);
    assert.deepEqual(waits,[45000,45000]);
  });
}

for (const seconds of ['121', '99999999999999999999999999999999999']) {
  test(`body-only cooldown ${seconds} is never shortened`, async t => {
    let calls=0; const waits:number[]=[];
    t.mock.method(globalThis,'setTimeout',(resolve:()=>void,ms:number)=>{waits.push(ms);queueMicrotask(resolve);return 1;});
    t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({code:'rate_limited',additional_data:{rate_limit_reason:'public_api_request_rate_limit',retry_after:seconds}},{status:429});});
    await assert.rejects(notionTestExports.createNotionTransport(env).getPage('synthetic-page'),/Notion API error \(429\)/);
    assert.equal(calls,1);assert.deepEqual(waits,[]);
  });
}

test('read database POST honors body cooldown with byte-identical filter',async t=>{
  const bodies:string[]=[],waits:number[]=[];
  t.mock.method(Math,'random',()=>0);
  t.mock.method(globalThis,'setTimeout',(resolve:()=>void,ms:number)=>{waits.push(ms);queueMicrotask(resolve);return 1;});
  t.mock.method(globalThis,'fetch',async(_:unknown,init:RequestInit)=>{
    assert.equal(init.method,'POST');bodies.push(String(init.body));
    return bodies.length===1?Response.json({code:'rate_limited',additional_data:{retry_after:'45'}},{status:429}):Response.json({results:[]});
  });
  await notionTestExports.createNotionTransport(env).queryDatabase({property:'Source URL',url:{equals:'https://synthetic.invalid'}},10);
  assert.equal(bodies.length,2);assert.equal(bodies[0],bodies[1]);assert.deepEqual(waits,[45000]);
});

test('valid Retry-After header takes precedence over body cooldown',async t=>{
  let calls=0;const waits:number[]=[];
  t.mock.method(Math,'random',()=>0);
  t.mock.method(globalThis,'setTimeout',(resolve:()=>void,ms:number)=>{waits.push(ms);queueMicrotask(resolve);return 1;});
  t.mock.method(globalThis,'fetch',async()=>++calls===1?Response.json({code:'rate_limited',additional_data:{retry_after:'45'}},{status:429,headers:{'Retry-After':'60'}}):Response.json({id:'synthetic-page'}));
  await notionTestExports.createNotionTransport(env).getPage('synthetic-page');
  assert.equal(calls,2);assert.deepEqual(waits,[60000]);
});

test('body read cooldown retains the cumulative 120-second wait bound',async t=>{
  let calls=0;const waits:number[]=[];
  t.mock.method(Math,'random',()=>0);
  t.mock.method(globalThis,'setTimeout',(resolve:()=>void,ms:number)=>{waits.push(ms);queueMicrotask(resolve);return 1;});
  t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({code:'rate_limited',additional_data:{retry_after:'70'}},{status:429});});
  await assert.rejects(notionTestExports.createNotionTransport(env).getPage('synthetic-page'),/Notion API error \(429\)/);
  assert.equal(calls,2);assert.deepEqual(waits,[70000]);
});
