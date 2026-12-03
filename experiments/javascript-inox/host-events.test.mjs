import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHostEvents} from './host-events.mjs';

test('quiescence is distinct from pending external activity',async()=>{
 const h=createHostEvents();assert.deepEqual(await h.wait(),[]);
 const id=h.register();let done=false;const w=h.wait().then(x=>{done=true;return x;});
 await Promise.resolve();assert.equal(done,false);assert.equal(h.pendingCount,1);
 h.resolve(id,false);assert.deepEqual(await w,[{id,failed:false,value:false}]);h.close();
});
test('one-shot event identity, typed errors, FIFO arrival order',async()=>{
 const h=createHostEvents(),a=h.register(),b=h.register(),c=h.register();
 assert.equal(h.reject(b,undefined),true);assert.equal(h.resolve(a,0),true);
 assert.equal(h.resolve(b,42),false);assert.equal(h.reject(c,false),true);
 assert.deepEqual(h.drain(),[{id:b,failed:true,value:undefined},{id:a,failed:false,value:0},{id:c,failed:true,value:false}]);
 assert.deepEqual(await h.wait(),[]);h.close();
});
test('cancellation withdraws pending and queued events; late completion inert',async()=>{
 const h=createHostEvents(),a=h.register(),b=h.register();h.resolve(a,7);
 assert.equal(h.cancel(a),true);assert.equal(h.resolve(a,9),false);
 const w=h.wait();assert.equal(h.cancel(b),true);assert.equal(h.reject(b,'late'),false);
 assert.deepEqual(await w,[]);assert.equal(h.pendingCount,0);assert.equal(h.readyCount,0);h.close();
});
test('host timer wakes a parked consumer without polling or blocking event loop',async()=>{
 const h=createHostEvents();let unrelated=false;const id=h.timer(25);
 setImmediate(()=>{unrelated=true;});const batch=await h.wait();
 assert.equal(unrelated,true);assert.deepEqual(batch,[{id,failed:false,value:undefined}]);h.close();
});
test('timer cancellation disarms handle and wakes idle consumer',async()=>{
 const h=createHostEvents(),id=h.timer(60000),w=h.wait();h.cancel(id);
 assert.deepEqual(await w,[]);assert.equal(h.pendingCount,0);h.close();
});
test('monotonic deadline survives premature timer delivery and long delay',async()=>{
 let time=0,seq=0;const arms=new Map();
 const h=createHostEvents({now:()=>time,arm:(fn,ms)=>{arms.set(++seq,{fn,ms});return seq;},disarm:id=>arms.delete(id)});
 const id=h.timer(2147483650);assert.equal(arms.get(1).ms,2147483647);
 time=2147483647;arms.get(1).fn();arms.delete(1);assert.equal(h.readyCount,0);assert.equal(arms.get(2).ms,3);
 time+=3;arms.get(2).fn();assert.deepEqual(await h.wait(),[{id,failed:false,value:undefined}]);h.close();
});
test('close wakes sleeper and rejects future registration',async()=>{
 const h=createHostEvents(),id=h.register(),w=h.wait();h.close();h.close();
 assert.deepEqual(await w,[]);assert.equal(h.resolve(id,7),false);assert.throws(()=>h.register(),/closed/);
});
test('invalid deadlines and concurrent consumer rejected',async()=>{
 const h=createHostEvents();for(const ms of [-1,Infinity,NaN])assert.throws(()=>h.timer(ms),/invalid-timeout/);
 const id=h.register(),w=h.wait();await assert.rejects(h.wait(),/already-waiting/);h.cancel(id);await w;h.close();
});
test('a notified waiter retains exclusive drain until it resumes',async()=>{
 const h=createHostEvents(),id=h.register(),w=h.wait();h.resolve(id,7);
 await assert.rejects(h.wait(),/already-waiting/);
 assert.deepEqual(await w,[{id,failed:false,value:7}]);h.close();
});
test('timer registration failure does not leave phantom pending source',async()=>{
 const h=createHostEvents({arm:()=>{throw Error('arm failed');}});
 assert.throws(()=>h.timer(1),/arm failed/);assert.equal(h.pendingCount,0);assert.deepEqual(await h.wait(),[]);h.close();
});
test('direct drain cannot steal notified waiter batch',async()=>{
 const h=createHostEvents(),id=h.register(),w=h.wait();h.resolve(id,7);
 assert.throws(()=>h.drain(),/already-waiting/);assert.deepEqual(await w,[{id,failed:false,value:7}]);h.close();
});
test('timer rearm failure is delivered as typed failure',async()=>{
 let tick,seq=0;const error=Error('rearm failed');
 const h=createHostEvents({now:()=>0,arm:fn=>{if(++seq>1)throw error;tick=fn;return seq;},disarm:()=>{}});
 const id=h.timer(10),w=h.wait();tick();assert.deepEqual(await w,[{id,failed:true,value:error}]);assert.equal(h.pendingCount,0);h.close();
});
test('an external MessagePort event wakes the same ingress as a timer',async()=>{
 const {MessageChannel}=await import('node:worker_threads');
 const {port1,port2}=new MessageChannel(),h=createHostEvents();
 try{
  const id=h.register();port1.once('message',value=>h.resolve(id,value));
  const waiting=h.wait();port2.postMessage({reply:42});
  assert.deepEqual(await waiting,[{id,failed:false,value:{reply:42}}]);
 }finally{port1.close();port2.close();h.close();}
});
test('selected wait ignores unrelated pending and completed sources',async()=>{
 const h=createHostEvents(),a=h.register(),b=h.register(),c=h.register();
 h.resolve(c,7);const w=h.wait(new Set([a]));h.cancel(a);
 assert.deepEqual(await w,[]);assert.equal(h.has(b),true);
 assert.deepEqual(h.drain(new Set([c])),[{id:c,failed:false,value:7}]);h.close();
});
