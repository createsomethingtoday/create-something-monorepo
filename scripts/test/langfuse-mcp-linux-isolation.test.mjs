import { ipv4Header, devices } from './fixtures/langfuse-linux-proc.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
const workflow = parse(readFileSync('.github/workflows/langfuse-mcp-synthetic.yml', 'utf8'));
test('Linux setup uses only privileged system binaries before irreversible unprivileged execution', () => {
  const run = workflow.jobs.synthetic.steps.find(step => step.name === 'Run synthetic controls with OS network isolation').run;
  assert.doesNotMatch(run, /--user|--map-root-user|sysctl|apparmor/i);
  assert.match(run, /sudo -n -- \/usr\/bin\/unshare --net --mount --pid --fork --mount-proc --propagation private -- \/usr\/bin\/setpriv/);
  for (const flag of ['--reuid', '--regid', '--clear-groups', '--bounding-set=-all', '--inh-caps=-all', '--ambient-caps=-all', '--no-new-privs']) assert.ok(run.includes(flag), 'Missing privilege-drop constraint');
});
test('nested Linux evaluator never retries user namespace creation', () => {
  const source = readFileSync('scripts/langfuse-offline.mjs', 'utf8');
  assert.doesNotMatch(source, /--map-root-user|--user/);
  assert.match(source, /assertLinuxIsolation/);
});

import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateLinuxIsolation, proveLinuxNetworkIsolation, LINUX_STAGE_CODES } from '../langfuse-linux-isolation.mjs';
import { runLinuxEntry } from '../langfuse-linux-entry.mjs';
import { checkSyntheticArtifacts } from '../langfuse-mcp-synthetic-safety.mjs';
const baseFixture = () => ({ pid: 2, uid: 1001, euid: 1001, gid: 1001, egid: 1001, namespace: 'net:[202]',
  status: 'Pid:\t2\nUid:\t1001\t1001\t1001\t1001\nGid:\t1001\t1001\t1001\t1001\nGroups:\t\nNoNewPrivs:\t1\n' + ['CapInh','CapPrm','CapEff','CapBnd','CapAmb'].map(key => key+':\t0000000000000000').join('\n'),
  devices, routes: ipv4Header.padEnd(127)+'\n', ipv6Routes: '' });
const fixture = () => { const snapshot=baseFixture();return {...snapshot,initStatus:snapshot.status.replace('Pid:\t2','Pid:\t1'),initNamespace:snapshot.namespace}; };
const expected = { hostNamespace: 'net:[101]', expectedUid: 1001, requireHostSeparation: true };
test('synthetic kernel fixture accepts only separated, unprivileged, capability-free network state', () => {
  const proof = validateLinuxIsolation(fixture(), expected);
  assert.equal(proof.unprivileged, true); assert.equal(proof.hostSeparationChecked, true);
  assert.equal(proof.capabilitiesDropped, true); assert.equal(proof.groupsCleared, true);
});
for (const [name, change] of [
  ['root real uid', s => s.uid = 0], ['root effective uid', s => s.euid = 0],
  ['saved root uid', s => s.status = s.status.replace('1001\t1001\t1001\t1001', '1001\t1001\t0\t1001')],
  ['root group', s => s.gid = 0], ['supplementary groups', s => s.status = s.status.replace('Groups:\t\n', 'Groups:\t27 999\n')],
  ['privilege regain allowed', s => s.status = s.status.replace('NoNewPrivs:\t1', 'NoNewPrivs:\t0')],
  ...['CapInh','CapPrm','CapEff','CapBnd','CapAmb'].map(key => [key, s => s.status = s.status.replace(key+':\t0000000000000000', key+':\t0000000000000001')]),
  ['connected interface', s => s.devices += ' eth0: 0 0 0 0\n'],
  ['connected route', s => s.routes += 'eth0\t00000000\t0100000A\t0003\n'],
  ['host namespace reuse', s => s.namespace = expected.hostNamespace],
  ['malformed namespace', s => s.namespace = 'unverified'],
  ['host root PID 1', s => s.initStatus = s.initStatus.replaceAll('1001','0')],
  ['foreign PID 1 namespace', s => s.initNamespace = 'net:[999]'],
  ['privileged PID 1', s => s.initStatus = s.initStatus.replace('CapEff:\t0000000000000000','CapEff:\t0000000000000001')],
]) test('synthetic kernel fixture refuses: '+name, () => { const s=fixture();change(s);assert.throws(()=>validateLinuxIsolation(s,expected)); });
test('host comparison and expected operator identity are mandatory at the outer boundary', () => {
  assert.throws(()=>validateLinuxIsolation(fixture(),{requireHostSeparation:true}));
  assert.throws(()=>validateLinuxIsolation(fixture(),{...expected,expectedUid:1002}));
});
function scratch(run) { const dir=mkdtempSync(join(tmpdir(),'linux-entry-control-'));return Promise.resolve().then(()=>run(dir)).finally(()=>rmSync(dir,{recursive:true,force:true})); }
const proof = () => ({...validateLinuxIsolation(fixture(),expected),kernelRouteDenied:true});
const originalUid=process.env.LANGFUSE_OFFLINE_HOST_UID;
const originalNs=process.env.LANGFUSE_OFFLINE_HOST_NETNS;
function setupEnv() { process.env.LANGFUSE_OFFLINE_HOST_UID='1001';process.env.LANGFUSE_OFFLINE_HOST_NETNS='net:[101]'; }
function restoreEnv() { for(const [key,value] of [['LANGFUSE_OFFLINE_HOST_UID',originalUid],['LANGFUSE_OFFLINE_HOST_NETNS',originalNs]]) { if(value===undefined)delete process.env[key];else process.env[key]=value; } }
test('synthetic entry plan checks a descendant before target execution and preserves the negative exit', async () => scratch(async dir=>{
  setupEnv();let calls=0;
  try {
    const status=await runLinuxEntry(dir,'synthetic-target',['synthetic'],{prove:async()=>proof(),spawn:(command,args,options)=>{
      calls++;
      assert.equal(options.env.LANGFUSE_DELIVERY_MODE,'off');assert.equal(options.env.GITHUB_TOKEN,undefined);
      if(calls===1){assert.ok(args.includes('--probe'));return {status:0,stdout:JSON.stringify(proof())};}
      assert.equal(command,'synthetic-target');return {status:7};
    }});
    assert.equal(status,7);assert.equal(calls,2);
    const receipt=JSON.parse(readFileSync(join(dir,'linux-isolation.json')));assert.equal(receipt.descendantVerified,true);assert.equal(receipt.namespace,undefined);
    assert.equal(JSON.parse(readFileSync(join(dir,'linux-command-status.json'))).commandExit,7);
  }finally{restoreEnv();}
}));
for(const scenario of ['proof','descendant','descendant-uid','descendant-ns','descendant-groups','descendant-nnp','spawn']) test('synthetic entry failure stays closed: '+scenario,async()=>scratch(async dir=>{
  setupEnv();let targetCalls=0;
  try{
    const code=await runLinuxEntry(dir,'synthetic-target',[],{prove:async()=>{if(scenario==='proof')throw Error('synthetic-untrusted-diagnostic');return proof();},spawn:(command,args)=>{
      if(args.includes('--probe'))return scenario==='spawn'?{status:null,error:Error('synthetic-untrusted-diagnostic')}:{status:0,stdout:JSON.stringify({...proof(),capabilitiesDropped:scenario!=='descendant',uid:scenario==='descendant-uid'?0:1001,namespace:scenario==='descendant-ns'?'net:[101]':'net:[202]',groupsCleared:scenario!=='descendant-groups',noNewPrivileges:scenario!=='descendant-nnp'})};
      targetCalls++;return {status:0};
    }});
    assert.ok(Object.values(LINUX_STAGE_CODES).includes(code));assert.equal(targetCalls,0);
    const text=readFileSync(join(dir,'linux-isolation.json'),'utf8');assert.match(text,/isolation_failed/);assert.doesNotMatch(text,/synthetic-untrusted-diagnostic/);
    assert.equal(existsSync(join(dir,'linux-command-status.json')),false);
  }finally{restoreEnv();}
}));
test('both Linux workflow entrypoints drop privilege before any repository command',()=>{
  const normal=parse(readFileSync('.github/workflows/langfuse-mcp-evals.yml','utf8'));
  for(const job of [workflow.jobs.synthetic,normal.jobs['evals-local']]){
    const run=job.steps.find(step=>step.name.includes('with OS network isolation')).run;
    const drop=run.indexOf('/usr/bin/setpriv');const code=run.indexOf(run.includes('scripts/langfuse-synthetic-linux-entry.mjs')?'scripts/langfuse-synthetic-linux-entry.mjs':'scripts/langfuse-linux-entry.mjs');
    assert.ok(drop>=0&&drop<code);assert.match(run,/--mount --pid --fork --mount-proc --propagation private/);
    assert.match(run,/\/usr\/bin\/env -i/);assert.doesNotMatch(run,/sudo[^\n]*scripts\//);
    assert.ok(run.includes('isolationAndControlsExit'));
    assert.match(run,/mv -fT --/);
    assert.ok(run.indexOf('mv -fT --') < run.indexOf('fixed_status_safe=true'));
  }
});
test('actual entry with missing setup identity refuses execution and retains only a sanitized failure receipt',()=>scratch(async dir=>{
  const result=spawnSync(process.execPath,['scripts/langfuse-linux-entry.mjs',dir,'--',process.execPath,'-e','console.log("must-not-run")'],{encoding:'utf8',env:{PATH:process.env.PATH}});
  assert.equal(result.status,LINUX_STAGE_CODES.setup_identity);assert.doesNotMatch(result.stdout,/must-not-run/);assert.equal(JSON.parse(readFileSync(join(dir,'linux-isolation.json'))).status,'isolation_failed');
}));
test('actual Linux kernel proof and real descendant inherit zero privilege and no route', {skip:process.platform!=='linux'?'Requires an existing Linux namespace; unavailable on this Mac':false},async()=>{
  const parent=await proveLinuxNetworkIsolation();
  const result=spawnSync(process.execPath,['--input-type=module','-e',"import {proveLinuxNetworkIsolation} from './scripts/langfuse-linux-isolation.mjs';console.log(JSON.stringify(await proveLinuxNetworkIsolation()));"],{encoding:'utf8',env:{PATH:process.env.PATH}});
  assert.equal(result.status,0);const child=JSON.parse(result.stdout);assert.equal(child.namespace,parent.namespace);assert.equal(child.uid,parent.uid);assert.equal(child.capabilitiesDropped,true);assert.equal(child.kernelRouteDenied,true);
});
test('synthetic successful entry retains a bounded positive receipt accepted by artifact safety',async()=>scratch(async dir=>{
  setupEnv();let calls=0;
  try{
    const status=await runLinuxEntry(dir,'synthetic-target',[],{prove:async()=>proof(),spawn:(command,args,options)=>{
      calls++;if(args.includes('--probe'))return {status:0,stdout:JSON.stringify(proof())};
      assert.equal(options.timeout,15*60_000);assert.equal(options.killSignal,'SIGKILL');return {status:0};
    }});
    assert.equal(status,0);assert.equal(calls,2);assert.equal(JSON.parse(readFileSync(join(dir,'linux-command-status.json'))).commandExit,0);
    assert.equal(checkSyntheticArtifacts(dir).status,'sanitized_synthetic');
  }finally{restoreEnv();}
}));
test('no connected repository-owned safety scanner remains outside the namespace boundary',()=>{
  const normal=parse(readFileSync('.github/workflows/langfuse-mcp-evals.yml','utf8'));
  for(const [job,artifact] of [[workflow.jobs.synthetic,'langfuse-synthetic-artifacts'],[normal.jobs['evals-local'],'langfuse-mcp-artifacts']]){
    const safety=job.steps.find(step=>step.id==='safety');assert.match(safety.run,/sudo -n -- \/usr\/bin\/unshare/);
    assert.ok(safety.run.indexOf('/usr/bin/setpriv')<safety.run.indexOf(safety.run.includes('scripts/langfuse-synthetic-linux-entry.mjs')?'scripts/langfuse-synthetic-linux-entry.mjs':'scripts/langfuse-mcp-synthetic-safety.mjs'));
    const fixed=job.steps.find(step=>step.name==='Retain fixed isolation failure status');
    assert.equal(fixed.with.path,artifact+'/isolation-status.json');assert.equal(fixed.if,"always() && steps.controls.outputs.fixed_status_safe == 'true' && steps.safety.outcome != 'success'");
  }
});
