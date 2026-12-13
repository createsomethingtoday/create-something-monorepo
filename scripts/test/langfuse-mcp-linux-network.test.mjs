import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLinuxIsolation } from '../langfuse-linux-isolation.mjs';
import { ipv4Header, devices, nullRoute, fixture, options } from './fixtures/langfuse-linux-proc.mjs';
const zero = '0'.repeat(32);
test('realistic padded header-only IPv4 and kernel IPv6 reject placeholders are not forwarding routes',()=>assert.equal(validateLinuxIsolation(fixture(),options).routesEmpty,true));
test('realistic unpadded IPv4 header and empty IPv6 table remain valid',()=>assert.equal(validateLinuxIsolation({...fixture(),routes:ipv4Header+'\n',ipv6Routes:''},options).routesEmpty,true));
const ipv4Route = 'eth0\t00000000\t0100000A\t0003\t0\t0\t0\t00000000\t0\t0\t0\n';
for(const [name,patch]of [
 ['truncated header',{routes:'Iface\tDestination\tGateway\n'}],
 ['forged header prefix',{routes:'Iface-untrusted\n'}],
 ['unexpected header column',{routes:ipv4Header.replace('IRTT','Unexpected')+'\n'}],
 ['IPv4 default route',{routes:ipv4Header+'\n'+ipv4Route}],
 ['IPv4 loopback route',{routes:ipv4Header+'\n'+ipv4Route.replace('eth0','lo')}],
 ['IPv4 injected row',{routes:ipv4Header+'\nSYNTHETIC_INVALID_ROW\n'}],
 ['truncated interface counters',{devices:devices.replace(/lo:.*\n/,'lo: 0 0 0 0\n')}],
 ['invalid interface header',{devices:devices.replace('Receive','Unexpected')}],
 ['invalid interface counter',{devices:devices.replace('lo:       0','lo:     NaN')}],
 ['extra interface',{devices:devices+devices.split('\n')[2].replace('lo:','eth0:')+'\n'}],
 ['IPv6 forwarding default',{ipv6Routes:nullRoute.replace('00200200','00000003')}],
 ['IPv6 loopback local route',{ipv6Routes:nullRoute.replace(zero+' 00', '0'.repeat(31)+'1 80').replace('00200200','80200001')}],
 ['IPv6 malformed row',{ipv6Routes:'not a route\n'}],
 ['IPv6 foreign interface',{ipv6Routes:nullRoute.replace('lo\n','eth0\n')}],
 ['IPv6 unexpected flags',{ipv6Routes:nullRoute.replace('00200200','00200201')}],
 ['IPv6 missing table',{ipv6Routes:undefined}],
])test('network snapshot refuses '+name,()=>assert.throws(()=>validateLinuxIsolation({...fixture(),...patch},options)));

test('route diagnostics distinguish bad headers, malformed rows and real route records without data',()=>{
  for(const [patch,kind]of [
    [{routes:'Iface-untrusted\n'},'ipv4_header_columns'],
    [{routes:ipv4Header+'\nSYNTHETIC_PRIVATE_ROUTE\n'},'ipv4_format'],
    [{routes:ipv4Header+'\n'+ipv4Route},'ipv4_route_present'],
    [{ipv6Routes:'SYNTHETIC_PRIVATE_ROUTE\n'},'ipv6_format'],
    [{ipv6Routes:nullRoute.replace('00200200','00000003')},'ipv6_route_present'],
  ])assert.throws(()=>validateLinuxIsolation({...fixture(),...patch},options),error=>{
    const row=linuxDiagnostic(error,'parent');assert.equal(row.stageCode,102);assert.equal(row.kind,kind);
    assert.equal(JSON.stringify(row).includes('SYNTHETIC_PRIVATE_'),false);assert.ok(JSON.stringify(row).length<256);return true;
  });
});

import { build } from 'esbuild';
import { mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { linuxDiagnostic, LINUX_ISOLATION_READS } from '../langfuse-linux-isolation.mjs';
for(const [pid,missing]of [[1,false],[2,false],[2,true]])test('actual shared assertion source with virtual proc: '+pid+'/'+missing,async()=>{
  const out=realpathSync(mkdtempSync(join(tmpdir(),'linux-network-source-')));const entry=join(out,'source-fixture.mjs');const snap=fixture();
  try{
    await build({stdin:{contents:`import {assertLinuxIsolation,linuxDiagnostic} from './scripts/langfuse-linux-isolation.mjs';process.getuid=()=>1001;process.geteuid=()=>1001;process.getgid=()=>1001;process.getegid=()=>1001;try {const proof=assertLinuxIsolation(${JSON.stringify(options)});console.log(JSON.stringify({status:proof.routesEmpty?'synthetic_source_pass':'failed'}));}catch(error){console.error(JSON.stringify(linuxDiagnostic(error,'probe')));process.exitCode=error.exitCode;}`,resolveDir:process.cwd(),sourcefile:'synthetic-network-source.mjs'},outfile:entry,bundle:true,format:'esm',platform:'node',define:{'process.platform':'"linux"','process.pid':String(pid)},logLevel:'silent',plugins:[{name:'synthetic-proc',setup(api){api.onResolve({filter:/^node:fs$/},()=>({path:'synthetic-proc',namespace:'synthetic'}));api.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:`const table=${JSON.stringify({'/proc/self/status':snap.status.replace('Pid:\t2','Pid:\t'+pid),'/proc/1/status':snap.initStatus,'/proc/self/net/dev':snap.devices,'/proc/self/net/route':snap.routes,'/proc/self/net/ipv6_route':snap.ipv6Routes})};export function readFileSync(path){if(${missing}&&path.endsWith('/ipv6_route')){const e=Error('SYNTHETIC_PRIVATE_ROUTE');e.code='ENOENT';throw e;}if(Object.hasOwn(table,path))return table[path];throw Error('SYNTHETIC_PRIVATE_ROUTE');}export function readlinkSync(path){if(path==='/proc/self/ns/net'||path==='/proc/1/ns/net')return 'net:[202]';throw Error('SYNTHETIC_PRIVATE_ROUTE');}`,loader:'js'}));}}]});
    const result=spawnSync(process.execPath,['--permission','--allow-fs-read='+entry,entry],{encoding:'utf8',env:{PATH:process.env.PATH}});
    assert.equal(result.status,missing?101:0);assert.doesNotMatch(result.stderr,/SYNTHETIC_PRIVATE_/);
    if(missing){const row=JSON.parse(result.stderr.trim());assert.equal(row.stage,'routes_read');assert.equal(row.kind,'missing');}
    else assert.equal(JSON.parse(result.stdout).status,'synthetic_source_pass');
  }finally{rmSync(out,{recursive:true,force:true});}
});
test('nested native Node read grants include only the exact additional IPv6 proc file',()=>{
  assert.ok(LINUX_ISOLATION_READS.includes('/proc/self/net/ipv6_route'));
  assert.equal(LINUX_ISOLATION_READS.some(path=>path.endsWith('/')||path==='/proc'),false);
});
