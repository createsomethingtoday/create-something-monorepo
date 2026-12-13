import test from 'node:test';
import assert from 'node:assert/strict';
import { runParentDiagnosticWithIo } from '../netlink-parent-diagnostic-core.mjs';
import { diagnoseParentRoutes } from '../netlink-parent-diagnostic.mjs';
const fixed=(ok,reason,cleanupOk=true)=>({scope:'parent_shadow',ok,reason,cleanupOk});
const snapshot=()=>({pid:1,procPid:1,pid1ProcPid:1,expectedUid:1001,expectedGid:1001,uids:[1001,1001,1001,1001],gids:[1001,1001,1001,1001],groups:[],capabilities:Array(5).fill('0000000000000000'),noNewPrivileges:1,namespace:'net:[202]',pid1Namespace:'net:[202]',hostNamespace:'net:[101]',pid1Uids:[1001,1001,1001,1001],pid1Gids:[1001,1001,1001,1001],pid1Groups:[],pid1Capabilities:Array(5).fill('0000000000000000'),pid1NoNewPrivileges:1});
function reply(type,seq,port,body=Buffer.alloc(4),flags=2){const b=Buffer.alloc(16+body.length);b.writeUInt32LE(b.length,0);b.writeUInt16LE(type,4);b.writeUInt16LE(flags,6);b.writeUInt32LE(seq,8);b.writeUInt32LE(port,12);body.copy(b,16);return{sender:{family:16,portId:0,groups:0,length:12,padding:0},flags:0,ancillary:false,bytes:b};}
function fake(overrides={}){
 const state={calls:[],closed:[],sent:[],time:0,ids:0,alarms:[],aborted:false};const active=new Map();
 const io={
  byteOrder(){return 'le';},
  identity(){state.calls.push('identity');return snapshot();},
  now(){return state.time;},
  nextSequence(){return 11+state.ids++;},
  open(family){const handle=100+active.size;active.set(handle,{family,portId:handle+601});state.calls.push('open:'+family);return{handle,portId:handle+601};},
  send(handle,bytes){const row=active.get(handle);row.sequence=bytes.readUInt32LE(8);state.sent.push(Buffer.from(bytes));state.calls.push('send:'+row.family);return bytes.length;},
  async receive(handle,options){const row=active.get(handle);state.calls.push('receive:'+row.family);assert.equal(options.maxBytes,65536);assert.ok(options.timeoutMs>0&&options.timeoutMs<=1000);assert.equal(options.signal.aborted,false);return reply(3,row.sequence,row.portId);},
  peek(handle){state.calls.push('peek:'+active.get(handle).family);return null;},
  close(handle){state.closed.push(handle);active.delete(handle);return true;},
  armTimeout(ms,callback){const alarm={ms,callback,canceled:false};state.alarms.push(alarm);return()=>{alarm.canceled=true;};},
 };
 Object.assign(io,overrides({...io},state,active));return{io,state,active};
}
const run=async(overrides=()=>({}))=>{const fixture=fake(overrides);fixture.result=await runParentDiagnosticWithIo(fixture.io);assert.deepEqual(Object.keys(fixture.result).sort(),['cleanupOk','ok','reason','scope']);assert.ok(JSON.stringify(fixture.result).length<160);assert.equal(JSON.stringify(fixture.result).includes('SYNTHETIC_PRIVATE_'),false);return fixture;};
test('production export is closed and argument-free',async()=>{
 assert.deepEqual(await diagnoseParentRoutes(),fixed(false,'unavailable'));
 for(const arg of [{ok:true},'SYNTHETIC_PRIVATE_NETLINK',{},null])assert.deepEqual(await diagnoseParentRoutes(arg),fixed(false,'invalid_input'));
});
test('complete fake parent shadow checks identity, exact sends, order and closes both',async()=>{
 const f=await run();assert.deepEqual(f.result,fixed(true,'complete_empty_both'));assert.deepEqual(f.state.closed,[101,100]);assert.equal(f.active.size,0);
 assert.deepEqual(f.state.calls.filter(x=>!x.startsWith('identity')),['open:2','open:10','send:2','receive:2','peek:2','send:10','receive:10','peek:10']);
 for(let i=0;i<2;i++){const expected=Buffer.alloc(28);expected.writeUInt32LE(28);expected.writeUInt16LE(26,4);expected.writeUInt16LE(0x301,6);expected.writeUInt32LE(11+i,8);expected.writeUInt32LE(701+i,12);expected[16]=i?10:2;assert.deepEqual(f.state.sent[i],expected);}
 assert.ok(f.state.calls.filter(x=>x==='identity').length>=3);assert.ok(f.state.alarms.every(a=>a.canceled));
});
for(const[name,change]of [
 ['root',s=>s.uids[0]=0],['saved root',s=>s.uids[2]=0],['gid',s=>s.gids[0]=0],['group',s=>s.groups=[27]],['caps',s=>s.capabilities[3]='0000000000000001'],['nnp',s=>s.noNewPrivileges=0],['pid view',s=>s.procPid=2],['host ns',s=>s.namespace=s.hostNamespace],['PID1 ns',s=>s.pid1Namespace='net:[999]'],['PID1 root',s=>s.pid1Uids[0]=0],['PID1 caps',s=>s.pid1Capabilities[0]='0000000000000001'],['PID1 groups',s=>s.pid1Groups=[1]],['PID1 nnp',s=>s.pid1NoNewPrivileges=0],['missing',s=>delete s.namespace],['extra',s=>s.raw='SYNTHETIC_PRIVATE_NETLINK'],
])test('identity refuses '+name,async()=>{const f=await run(()=>({identity(){const s=snapshot();change(s);return s;}}));assert.deepEqual(f.result,fixed(false,'identity'));assert.deepEqual(f.state.closed,[]);assert.equal(f.state.sent.length,0);});
test('identity changing after query refuses and closes',async()=>{
 let count=0;const f=await run(()=>({identity(){const s=snapshot();if(count++>1)s.namespace=s.pid1Namespace='net:[303]';return s;}}));assert.deepEqual(f.result,fixed(false,'identity_changed'));assert.equal(f.active.size,0);
});
for(const[step,reason]of [['identity','identity'],['open','open_failed'],['nextSequence','requests'],['send','send_failed'],['receive','receive_failed'],['peek','unexpected']])test('private thrown error in '+step+' is fixed and cleaned',async()=>{
 const f=await run(()=>({[step](){throw Error('SYNTHETIC_PRIVATE_NETLINK');}}));assert.deepEqual(f.result,fixed(false,reason));assert.equal(f.active.size,0);assert.equal(JSON.stringify(f.result).includes('SYNTHETIC_PRIVATE_'),false);
});
for(const[code,reason]of [['EINTR','interrupted'],['ENOBUFS','overrun'],['ETIMEDOUT','timeout']])test('fixed receive errno '+code,async()=>{
 const f=await run(()=>({receive(){throw Object.assign(Error('SYNTHETIC_PRIVATE_NETLINK'),{code});}}));assert.deepEqual(f.result,fixed(false,reason));assert.equal(f.active.size,0);
});
test('short send does not become a request proof',async()=>{const f=await run(()=>({send(){return 27;}}));assert.deepEqual(f.result,fixed(false,'send_failed'));assert.equal(f.active.size,0);});
for(const[name,patch,reason]of [
 ['missing',()=>null,'invalid_input'],['EOF',()=>({error:'eof'}),'incomplete'],['empty',p=>({...p,bytes:Buffer.alloc(0)}),'framing'],['sender',p=>({...p,sender:{...p.sender,portId:99}}),'provenance'],['sequence',p=>{p.bytes.writeUInt32LE(99,8);return p;},'sequence'],['truncated',p=>({...p,flags:32}),'truncated'],['interrupted',p=>{p.bytes.writeUInt16LE(18,6);return p;},'interrupted'],['populated',p=>{const body=Buffer.alloc(12);body[0]=2;return reply(24,11,701,body);},'route_present'],
])test('parser refusal '+name,async()=>{const f=await run(io=>({async receive(...args){return patch(await io.receive(...args));}}));assert.deepEqual(f.result,fixed(false,reason));assert.equal(f.active.size,0);});
test('queued response after DONE refuses',async()=>{const f=await run(()=>({peek(){return{raw:'SYNTHETIC_PRIVATE_NETLINK'};}}));assert.deepEqual(f.result,fixed(false,'unexpected'));assert.equal(f.active.size,0);});
test('watchdog aborts an unresponsive receive and closes',async()=>{
 const f=await run((io,state)=>({receive(handle,{signal}){signal.addEventListener('abort',()=>{state.aborted=true;});return new Promise(()=>{});},armTimeout(ms,callback){queueMicrotask(()=>queueMicrotask(callback));return()=>{};}}));assert.deepEqual(f.result,fixed(false,'timeout'));assert.equal(f.state.aborted,true);assert.equal(f.active.size,0);
});
for(const[name,now]of [['backward',()=>-1],['NaN',()=>NaN],['throw',()=>{throw Error('SYNTHETIC_PRIVATE_NETLINK');}]])test('clock refuses '+name,async()=>{const f=await run(()=>({now}));assert.deepEqual(f.result,fixed(false,'clock'));assert.equal(f.active.size,0);});
test('elapsed family time beyond bound cannot pass',async()=>{const f=await run((io,state)=>({async receive(...args){const p=await io.receive(...args);state.time+=1001;return p;}}));assert.deepEqual(f.result,fixed(false,'timeout'));assert.equal(f.active.size,0);});
test('close failure cannot return success and other handle is still closed',async()=>{const f=await run((io)=>({close(handle){io.close(handle);if(handle===101)throw Error('SYNTHETIC_PRIVATE_NETLINK');return true;}}));assert.deepEqual(f.result,fixed(false,'cleanup_failed',false));assert.deepEqual(f.state.closed,[101,100]);});
test('cleanup failure preserves prior refusal',async()=>{const f=await run(io=>({send(){return 0;},close(handle){io.close(handle);return false;}}));assert.deepEqual(f.result,fixed(false,'send_failed',false));assert.equal(f.active.size,0);});
test('absent IO fails closed',async()=>assert.deepEqual(await runParentDiagnosticWithIo(),fixed(false,'unavailable')));

test('EOF refuses immediately without issuing the second request',async()=>{
 const f=await run(()=>({receive(){return{error:'eof'};}}));assert.deepEqual(f.result,fixed(false,'incomplete'));assert.equal(f.state.sent.length,1);assert.equal(f.active.size,0);
});

test('already-fired watchdog never starts a receive',async()=>{
 let reads=0;const f=await run(()=>({receive(){reads++;return new Promise(()=>{});},armTimeout(ms,callback){callback();return()=>{};}}));assert.deepEqual(f.result,fixed(false,'timeout'));assert.equal(reads,0);assert.equal(f.active.size,0);
});
test('late rejected read after timeout stays sanitized',async()=>{
 let rejectRead;const f=await run(()=>({receive(){return new Promise((resolve,reject)=>{rejectRead=reject;});},armTimeout(ms,callback){queueMicrotask(()=>queueMicrotask(callback));return()=>{};}}));
 assert.deepEqual(f.result,fixed(false,'timeout'));rejectRead(Error('SYNTHETIC_PRIVATE_NETLINK'));await Promise.resolve();assert.equal(f.active.size,0);
});
test('invalid or throwing timer cleanup cannot pass',async()=>{
 const bad=await run(()=>({armTimeout(){return null;}}));assert.deepEqual(bad.result,fixed(false,'clock',false));assert.equal(bad.active.size,0);
 const cancel=await run(()=>({armTimeout(){return()=>{throw Error('SYNTHETIC_PRIVATE_NETLINK');};}}));assert.deepEqual(cancel.result,fixed(false,'cleanup_failed',false));assert.equal(cancel.active.size,0);
});
test('duplicate or invalid identities and send tokens close acquired handles',async()=>{
 for(const overrides of [()=>({nextSequence(){return 0;}}),()=>({nextSequence(){return 11;}}),io=>({open(family){const opened=io.open(family);return{...opened,portId:0};}})]){
  const f=await run(overrides);assert.equal(f.result.ok,false);assert.equal(f.active.size,0);
 }
});
test('second open failure closes the first without sending',async()=>{
 const f=await run(io=>({open(family){if(family===10)throw Error('SYNTHETIC_PRIVATE_NETLINK');return io.open(family);}}));assert.deepEqual(f.result,fixed(false,'open_failed'));assert.deepEqual(f.state.closed,[100]);assert.equal(f.state.sent.length,0);
});
test('monotonic regression after allocation refuses and cleans',async()=>{
 let calls=0;const f=await run(()=>({now(){return calls++<2?1:0;}}));assert.deepEqual(f.result,fixed(false,'clock'));assert.equal(f.active.size,0);
});
test('overall or cleanup deadline cannot produce success',async()=>{
 const f=await run((io,state)=>({close(handle){const ok=io.close(handle);state.time+=3001;return ok;}}));assert.deepEqual(f.result,fixed(false,'timeout'));assert.equal(f.active.size,0);
});
test('missing callback or injected IO properties are unavailable',async()=>{
 const f=fake(()=>({raw:'SYNTHETIC_PRIVATE_NETLINK'}));assert.deepEqual(await runParentDiagnosticWithIo(f.io),fixed(false,'unavailable'));assert.equal(f.state.sent.length,0);
});

test('explicit trusted IO byte order is forwarded without a native-endian guess',async()=>{
 const f=await run((io,state,active)=>({byteOrder(){return 'be';},send(handle,bytes){const row=active.get(handle);row.sequence=bytes.readUInt32BE(8);state.sent.push(Buffer.from(bytes));return bytes.length;},async receive(handle){const row=active.get(handle);const packet=reply(3,row.sequence,row.portId);packet.bytes.writeUInt32BE(20,0);packet.bytes.writeUInt16BE(3,4);packet.bytes.writeUInt16BE(2,6);packet.bytes.writeUInt32BE(row.sequence,8);packet.bytes.writeUInt32BE(row.portId,12);return packet;}}));
 assert.deepEqual(f.result,fixed(true,'complete_empty_both'));for(const b of f.state.sent){assert.equal(b.readUInt16BE(4),26);assert.equal(b.readUInt16BE(6),0x301);assert.equal(b.subarray(17).every(byte=>byte===0),true);}
});
test('second family populated or missing still refuses',async()=>{
 for(const mode of ['route','missing']){const f=await run((io,state,active)=>({async receive(handle,options){const row=active.get(handle);if(row.family===2)return io.receive(handle,options);if(mode==='missing')return{error:'eof'};const body=Buffer.alloc(12);body[0]=10;body[4]=255;body[7]=7;return reply(24,row.sequence,row.portId,body);}}));assert.deepEqual(f.result,fixed(false,mode==='route'?'route_present':'incomplete'));assert.equal(f.active.size,0);}
});
