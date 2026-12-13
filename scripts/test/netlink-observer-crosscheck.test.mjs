import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { buildRouteDumpRequests } from '../netlink-empty-validator.mjs';
test('fixed Python request encoder matches independently reviewed JS codec without transport',()=>{
 const code="import importlib.util,json,sys;s=importlib.util.spec_from_file_location('observer',sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);print(json.dumps([m._request(f,seq,p,e).hex() for e in ['<','>'] for f,seq,p in [(2,11,701),(10,12,702)]]))";
 const r=spawnSync('/usr/bin/python3',['-I','-S','-B','-c',code,resolve('scripts/netlink-parent-observer.py')],{encoding:'utf8',timeout:3000,maxBuffer:1024,env:{PATH:'/usr/bin:/bin'}});
 assert.equal(r.status,0);assert.equal(r.stderr,'');const expected=['le','be'].flatMap(byteOrder=>buildRouteDumpRequests({byteOrder,ipv4:{sequence:11,portId:701},ipv6:{sequence:12,portId:702}}).map(row=>row.bytes.toString('hex')));assert.deepEqual(JSON.parse(r.stdout),expected);
});
