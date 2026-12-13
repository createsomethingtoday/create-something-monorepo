import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRouteDumpRequests, validateEmptyRouteTranscript } from '../netlink-empty-validator.mjs';

// Independent Linux UAPI fixtures, not the implementation's request builder.
function u32(buffer, offset, value, order='le') { buffer[order==='le'?'writeUInt32LE':'writeUInt32BE'](value,offset); }
function u16(buffer, offset, value, order='le') { buffer[order==='le'?'writeUInt16LE':'writeUInt16BE'](value,offset); }
function message(type,seq,port,payload=Buffer.alloc(0),flags=2,order='le') {
  const length=16+payload.length;const bytes=Buffer.alloc((length+3)&~3);
  u32(bytes,0,length,order);u16(bytes,4,type,order);u16(bytes,6,flags,order);u32(bytes,8,seq,order);u32(bytes,12,port,order);payload.copy(bytes,16);return bytes;
}
function request(family,sequence,portId,order='le') { const payload=Buffer.alloc(12);payload[0]=family;return{family,sequence,portId,bytes:message(26,sequence,portId,payload,0x301,order)}; }
function done(seq,port,order='le') {return message(3,seq,port,Buffer.alloc(4),2,order);}
function response(family,bytes) {return{family,sender:{family:16,portId:0,groups:0,length:12,padding:0},flags:0,ancillary:false,bytes};}
const fixture = (byteOrder='le') => ({byteOrder,requests:[request(2,11,701,byteOrder),request(10,12,702,byteOrder)],events:[response(2,done(11,701,byteOrder)),response(10,done(12,702,byteOrder))]});
const clone = value => structuredClone(value);
function reject(patch,reason) {const input=fixture();patch(input);const result=validateEmptyRouteTranscript(input);assert.deepEqual(result,{ok:false,reason});assert.ok(JSON.stringify(result).length<128);}
for(const byteOrder of ['le','be'])test('exact paired all-table request bytes: '+byteOrder,()=>{
  assert.deepEqual(buildRouteDumpRequests({byteOrder,ipv4:{sequence:11,portId:701},ipv6:{sequence:12,portId:702}}),fixture(byteOrder).requests);
});
for(const byteOrder of ['le','be'])test('complete paired empty replies: '+byteOrder,()=>assert.deepEqual(validateEmptyRouteTranscript(fixture(byteOrder)),{ok:true,reason:'complete_empty_both'}));
const cases=[
 ['no input',x=>delete x.events,'invalid_input'],
 ['zero events',x=>x.events=[],'incomplete'],
 ['one family',x=>x.events.pop(),'incomplete'],
 ['no family requests',x=>x.requests=[],'requests'],
 ['reordered family requests',x=>x.requests.reverse(),'requests'],
 ['reordered replies',x=>x.events.reverse(),'ordering'],
 ['duplicate request family',x=>x.requests[1].family=2,'requests'],
 ['duplicate sequence',x=>x.requests[1].sequence=11,'requests'],
 ['duplicate port',x=>x.requests[1].portId=701,'requests'],
 ['zero sequence',x=>x.requests[0].sequence=0,'requests'],
 ['zero port',x=>x.requests[0].portId=0,'requests'],
 ['filtered request',x=>x.requests[0].bytes[20]=254,'requests'],
 ['destination filter',x=>x.requests[0].bytes[17]=32,'requests'],
 ['request flags',x=>u16(x.requests[0].bytes,6,1),'requests'],
 ['request attribute',x=>{x.requests[0].bytes=Buffer.concat([x.requests[0].bytes,Buffer.alloc(8)]);},'requests'],
 ['unknown byte order',x=>x.byteOrder='native','invalid_input'],
 ['userspace sender',x=>x.events[0].sender.portId=99,'provenance'],
 ['multicast',x=>x.events[0].sender.groups=1,'provenance'],
 ['sender length',x=>x.events[0].sender.length=4,'provenance'],
 ['sender family',x=>x.events[0].sender.family=2,'provenance'],
 ['sender padding',x=>x.events[0].sender.padding=1,'provenance'],
 ['missing sender',x=>delete x.events[0].sender,'provenance'],
 ['ancillary',x=>x.events[0].ancillary=true,'provenance'],
 ['sequence',x=>u32(x.events[0].bytes,8,12),'sequence'],
 ['header PID zero',x=>u32(x.events[0].bytes,12,0),'port'],
 ['unknown family',x=>x.events[0].family=17,'ordering'],
 ['MSG_TRUNC',x=>x.events[0].flags=32,'truncated'],
 ['MSG_CTRUNC',x=>x.events[0].flags=8,'truncated'],
 ['unknown recv flags',x=>x.events[0].flags=0x4000,'flags'],
 ['empty datagram',x=>x.events[0].bytes=Buffer.alloc(0),'framing'],
 ['short header',x=>x.events[0].bytes=Buffer.alloc(15),'framing'],
 ['length too short',x=>u32(x.events[0].bytes,0,12),'framing'],
 ['length too long',x=>u32(x.events[0].bytes,0,100),'framing'],
 ['unconsumed tail',x=>x.events[0].bytes=Buffer.concat([x.events[0].bytes,Buffer.from([0])]),'framing'],
 ['short DONE',x=>x.events[0].bytes=message(3,11,701),'framing'],
 ['extended DONE',x=>x.events[0].bytes=message(3,11,701,Buffer.alloc(8)),'framing'],
 ['DONE status',x=>u32(x.events[0].bytes,16,0xffffffff),'kernel_error'],
 ['missing MULTI',x=>u16(x.events[0].bytes,6,0),'flags'],
 ['dump interrupted',x=>u16(x.events[0].bytes,6,18),'interrupted'],
 ['dump filtered',x=>u16(x.events[0].bytes,6,34),'filtered'],
 ['unknown nl flags',x=>u16(x.events[0].bytes,6,0x8002),'flags'],
 ['ACK is not DONE',x=>x.events[0].bytes=message(2,11,701,Buffer.alloc(20)),'kernel_error'],
 ['unknown message',x=>u16(x.events[0].bytes,4,99),'unexpected'],
 ['NOOP',x=>u16(x.events[0].bytes,4,1),'unexpected'],
 ['OVERRUN',x=>u16(x.events[0].bytes,4,4),'overrun'],
 ['duplicate DONE in datagram',x=>x.events[0].bytes=Buffer.concat([x.events[0].bytes,x.events[0].bytes]),'ordering'],
 ['event after completion',x=>x.events.push(clone(x.events[1])),'ordering'],
 ['datagram budget',x=>x.events[0].bytes=Buffer.alloc(65537),'budget'],
 ['event budget',x=>x.events=Array.from({length:33},()=>clone(x.events[0])),'budget'],
 ['extra top-level data',x=>x.raw='SYNTHETIC_PRIVATE_NETLINK','invalid_input'],
 ['extra sender data',x=>x.events[0].sender.raw='SYNTHETIC_PRIVATE_NETLINK','provenance'],
];
for(const[name,patch,reason]of cases)test('reject '+name,()=>reject(patch,reason));
for(const[error,reason]of [['eof','incomplete'],['timeout','incomplete'],['eintr','interrupted'],['enobufs','overrun'],['unavailable','unavailable'],['SYNTHETIC_PRIVATE_NETLINK','invalid_input']])test('transport event is not proof: '+error,()=>reject(x=>x.events[0]={family:2,error},reason));
for(const family of [2,10])for(const table of [0,254,255])for(const type of [1,2,7])test('reject route family/table/type '+family+'/'+table+'/'+type,()=>reject(x=>{
 const payload=Buffer.alloc(table===0?20:12);payload[0]=family;payload[4]=table;payload[7]=type;
 if(table===0){u16(payload,12,8);u16(payload,14,15);u32(payload,16,1000);}
 const i=family===2?0:1;x.events[i].bytes=message(24,11+i,701+i,payload);
},'route_present'));
test('malformed route cannot become empty proof',()=>reject(x=>x.events[0].bytes=message(24,11,701,Buffer.alloc(1)),'framing'));
test('request construction refuses dynamic fields with fixed exceptions',()=>{
 for(const input of [null,{}, {byteOrder:'le',ipv4:{sequence:11,portId:701},ipv6:{sequence:11,portId:702}}, {byteOrder:'le',ipv4:{sequence:11,portId:701,raw:'SYNTHETIC_PRIVATE_NETLINK'},ipv6:{sequence:12,portId:702}}])assert.throws(()=>buildRouteDumpRequests(input),error=>error.message==='Invalid route dump request');
});

test('no raw thrown diagnostics or dynamic metadata survive rejection',()=>{
  const value=fixture();Object.defineProperty(value,'events',{get(){throw Error('SYNTHETIC_PRIVATE_NETLINK');},enumerable:true});
  assert.deepEqual(validateEmptyRouteTranscript(value),{ok:false,reason:'invalid_input'});
  for(const property of ['raw',Symbol('SYNTHETIC_PRIVATE_NETLINK')]){
    const input=fixture();Object.defineProperty(input,property,{value:'SYNTHETIC_PRIVATE_NETLINK'});
    assert.deepEqual(validateEmptyRouteTranscript(input),{ok:false,reason:'invalid_input'});
  }
});
test('mutable shared memory cannot be evidence',()=>{
  const input=fixture();input.events[0].bytes=new Uint8Array(new SharedArrayBuffer(20));
  assert.deepEqual(validateEmptyRouteTranscript(input),{ok:false,reason:'invalid_input'});
});
test('all request rtmsg filter bytes and header fields are enforced',()=>{
  for(const offset of [0,4,6,8,12,16,17,18,19,20,21,22,23,24,25,26,27])reject(x=>x.requests[0].bytes[offset]^=0x80,'requests');
});
test('reply shape edge cases remain rejected',()=>{
  reject(x=>{x.events[0].bytes=Buffer.alloc(65536);},'framing');
  reject(x=>{u32(x.events[0].bytes,0,0xffffffff);},'framing');
  reject(x=>{const b=message(24,11,701,Buffer.alloc(13));b[b.length-1]=1;x.events[0].bytes=b;},'framing');
  reject(x=>{const body=Buffer.alloc(12);body[0]=10;x.events[0].bytes=message(24,11,701,body);},'framing');
  reject(x=>{x.events[0].bytes=Buffer.concat([message(1,11,701),done(11,701)]);},'unexpected');
});
test('independent transactions do not share completion state and input is preserved',()=>{
  const input=fixture();const before=fixture();
  assert.equal(validateEmptyRouteTranscript(input).ok,true);
  assert.deepEqual(input,before);
  assert.deepEqual(validateEmptyRouteTranscript({...fixture(),events:[]}),{ok:false,reason:'incomplete'});
});

test('ordinary non-multipart ACK/error responses are refused too',()=>reject(x=>x.events[0].bytes=message(2,11,701,Buffer.alloc(20),0),'flags'));
test('unknown and malformed event data never becomes a success',()=>{
 for(const value of [null,{},[],{byteOrder:'le',requests:[],events:[]},'SYNTHETIC_PRIVATE_NETLINK']){
  const row=validateEmptyRouteTranscript(value);assert.equal(row.ok,false);assert.equal(JSON.stringify(row).includes('SYNTHETIC_PRIVATE_'),false);
 }
});
