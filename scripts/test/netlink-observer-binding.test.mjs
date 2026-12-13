import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const good={scope:'parent_shadow',ok:true,reason:'complete_empty_both',cleanupOk:true};
test('fixed Linux binding with mocked child only: bounded invocation and private failures',async()=>{
 const dir=realpathSync(mkdtempSync(join(tmpdir(),'netlink-binding-')));const file=join(dir,'observer.mjs');
 try{
  await build({entryPoints:['scripts/netlink-parent-diagnostic.mjs'],outfile:file,bundle:true,format:'esm',platform:'node',logLevel:'silent',define:{'process.platform':'"linux"','process.env.LANGFUSE_OFFLINE_HOST_UID':'"1001"','process.env.LANGFUSE_OFFLINE_HOST_GID':'"1001"','process.env.LANGFUSE_OFFLINE_HOST_NETNS':'"net:[101]"'},plugins:[{name:'fake-child-only',setup(api){api.onResolve({filter:/^node:child_process$/},()=>({path:'mock',namespace:'synthetic'}));api.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:'export function spawnSync(...args){globalThis.__netlink_call=args;return globalThis.__netlink_reply;}',loader:'js'}));}}]});
  const module=await import(pathToFileURL(file));
  const check=async(reply)=>{globalThis.__netlink_reply=reply;const result=await module.diagnoseParentRoutes();assert.ok(JSON.stringify(result).length<256);assert.equal(JSON.stringify(result).includes('SYNTHETIC_PRIVATE_'),false);return result;};
  assert.deepEqual(await check({status:0,stdout:JSON.stringify(good),stderr:''}),good);
  const [binary,args,options]=globalThis.__netlink_call;
  assert.equal(binary,'/usr/bin/python3');assert.deepEqual(args.slice(0,3),['-I','-S','-B']);assert.equal(args.length,4);assert.ok(args[3].endsWith('/netlink-parent-observer.py'));
  assert.deepEqual(Object.keys(options.env).sort(),['LANGFUSE_OFFLINE_HOST_GID','LANGFUSE_OFFLINE_HOST_NETNS','LANGFUSE_OFFLINE_HOST_UID','PATH']);
  assert.equal(options.timeout,4000);assert.equal(options.killSignal,'SIGKILL');assert.equal(options.maxBuffer,1024);assert.deepEqual(options.stdio,['ignore','pipe','pipe']);
  for(const reply of [{status:0,stdout:'SYNTHETIC_PRIVATE_',stderr:''},{status:0,stdout:JSON.stringify({...good,raw:'SYNTHETIC_PRIVATE_'}),stderr:''},{status:0,stdout:JSON.stringify(good),stderr:'SYNTHETIC_PRIVATE_'},{status:1,stdout:JSON.stringify(good),stderr:''},{signal:'SIGKILL'},{error:{code:'ENOENT',message:'SYNTHETIC_PRIVATE_'}},{error:{code:'ETIMEDOUT',message:'SYNTHETIC_PRIVATE_'}},{status:0,stdout:'X'.repeat(257),stderr:''}])assert.equal((await check(reply)).ok,false);
  assert.equal((await module.diagnoseParentRoutes({replay:good})).reason,'invalid_input');
 }finally{delete globalThis.__netlink_reply;delete globalThis.__netlink_call;rmSync(dir,{recursive:true,force:true});}
});
