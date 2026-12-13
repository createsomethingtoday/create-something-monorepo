import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateLinuxIsolation, linuxDiagnostic, decodeLinuxDiagnostic } from '../langfuse-linux-isolation.mjs';
import { fixture, options, ipv4Header } from './fixtures/langfuse-linux-proc.mjs';
const header = ipv4Header.trim().split(/\s+/);
const mismatches = [
  ['empty','', 'ipv4_empty'],
  ['blank','   \t\n', 'ipv4_header_blank'],
  ['leading blank','\n'+ipv4Header+'\n', 'ipv4_header_blank'],
  ['short','Iface\tDestination\tGateway\n', 'ipv4_header_columns'],
  ['extra',ipv4Header+'\tExtra\n', 'ipv4_header_columns'],
  ['order',[header[1],header[0],...header.slice(2)].join('\t')+'\n', 'ipv4_header_order'],
  ['spelling',ipv4Header.replace('RefCnt','Refcnt')+'\n', 'ipv4_header_fields'],
  ['unknown',ipv4Header.replace('IRTT','Unknown')+'\n', 'ipv4_header_fields'],
];
for(const [name,routes,kind]of mismatches)test('fixed header mismatch classification: '+name,()=>{
  assert.throws(()=>validateLinuxIsolation({...fixture(),routes},options),error=>{
    const row=linuxDiagnostic(error,'parent');assert.equal(row.stageCode,102);assert.equal(row.kind,kind);
    assert.deepEqual(decodeLinuxDiagnostic(JSON.stringify(row),102),row);assert.ok(JSON.stringify(row).length<256);return true;
  });
});
for(const [name,routes]of [['tabs',ipv4Header+'\n'],['padded',ipv4Header.padEnd(127)+'\n'],['spaces',header.join(' ')+'\n'],['leading horizontal',' \t'+ipv4Header+'\t \n']])test('known exact header layout remains accepted: '+name,()=>assert.equal(validateLinuxIsolation({...fixture(),routes},options).routesEmpty,true));
for(const [name,routes]of [['UTF8 BOM','\ufeff'+ipv4Header+'\n'],['UTF16',Buffer.from(ipv4Header+'\n','utf16le').toString('utf8')],['CRLF',ipv4Header+'\r\n'],['NUL',ipv4Header+'\0\n'],['route',ipv4Header+'\nlo\t00000000\t00000000\t0001\t0\t0\t0\t00000000\t0\t0\t0\n']])test('encoding and route counterexample stays rejected: '+name,()=>assert.throws(()=>validateLinuxIsolation({...fixture(),routes},options)));

const moduleUrl=pathToFileURL(fileURLToPath(new URL('../langfuse-linux-isolation.mjs',import.meta.url))).href;
const fixtureUrl=pathToFileURL(fileURLToPath(new URL('./fixtures/langfuse-linux-proc.mjs',import.meta.url))).href;
for(const encoding of ['utf8','utf-8','buffer'])for(const present of [true,false])test('pinned Node zero-size synthetic descriptor '+encoding+'/'+present,async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'linux-header-read-')));const entry=join(dir,'reader.mjs');let child;
  try{
    // Reader observes a genuinely empty pipe before the producer sends bytes.
    // This exercises Node's zero-stat-size read behavior, not Linux proc itself.
    writeFileSync(entry,`import {readFileSync,fstatSync,writeSync}from'node:fs';import{validateLinuxIsolation,linuxDiagnostic}from${JSON.stringify(moduleUrl)};import{fixture,options}from${JSON.stringify(fixtureUrl)};const zeroSize=fstatSync(0).size===0;writeSync(1,JSON.stringify({ready:true,zeroSize})+'\\n');const raw=readFileSync(0,${encoding==='buffer'?'undefined':JSON.stringify(encoding)});const routes=typeof raw==='string'?raw:raw.toString('utf8');try{validateLinuxIsolation({...fixture(),routes},options);console.log(JSON.stringify({accepted:true}));}catch(error){console.log(JSON.stringify({accepted:false,diagnostic:linuxDiagnostic(error,'probe')}));}`);
    child=spawn(process.execPath,[entry],{env:{PATH:process.env.PATH},stdio:['pipe','pipe','pipe'],timeout:3000});
    let output='',stderr='',sent=false;
    child.stdout.on('data',chunk=>{output+=chunk;if(!sent&&output.includes('\n')){sent=true;child.stdin.end(present?ipv4Header.padEnd(127)+'\n':'');}});
    child.stderr.on('data',chunk=>{stderr+=chunk;});child.stdin.on('error',()=>{});
    const status=await new Promise((resolve,reject)=>{child.once('close',resolve);child.once('error',reject);});
    assert.equal(status,0);assert.equal(stderr,'');const [ready,row]=output.trim().split('\n').map(line=>JSON.parse(line));
    assert.deepEqual(ready,{ready:true,zeroSize:true});assert.equal(row.accepted,present);
    if(!present){assert.equal(row.diagnostic.stageCode,102);assert.equal(row.diagnostic.kind,'ipv4_empty');}
  }finally{if(child?.exitCode===null)child.kill('SIGKILL');rmSync(dir,{recursive:true,force:true});}
});

import { readFileSync } from 'node:fs';
import { runLinuxEntry } from '../langfuse-linux-entry.mjs';
import { checkSyntheticArtifacts } from '../langfuse-mcp-synthetic-safety.mjs';
test('empty-read entry refusal retains only sanitized fixed diagnostics and never starts a descendant or target',async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'linux-header-refusal-')));
  const before={uid:process.env.LANGFUSE_OFFLINE_HOST_UID,ns:process.env.LANGFUSE_OFFLINE_HOST_NETNS};let calls=0;
  process.env.LANGFUSE_OFFLINE_HOST_UID='1001';process.env.LANGFUSE_OFFLINE_HOST_NETNS='net:[101]';
  try{
    const result=await runLinuxEntry(dir,'not-executed',[],{prove:async()=>validateLinuxIsolation({...fixture(),routes:''},options),spawn:()=>{calls++;return{status:0};}});
    assert.equal(result,102);assert.equal(calls,0);
    const row=JSON.parse(readFileSync(join(dir,'linux-isolation.json'),'utf8'));
    assert.deepEqual(row,{status:'isolation_failed',phase:'parent',stage:'routes',kind:'ipv4_empty',stageCode:102});
    assert.equal(checkSyntheticArtifacts(dir).status,'sanitized_synthetic');
  }finally{for(const[key,value]of[['LANGFUSE_OFFLINE_HOST_UID',before.uid],['LANGFUSE_OFFLINE_HOST_NETNS',before.ns]]){if(value===undefined)delete process.env[key];else process.env[key]=value;}rmSync(dir,{recursive:true,force:true});}
});
