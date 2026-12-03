import {test} from 'node:test';
import assert from 'node:assert/strict';
import {driveGraphChain} from './graph-chain.mjs';
const receipt=(id,status,next_id=null)=>({continuation_id:id,status,next_id});
function fixture(rows){
 const views=new Map(rows.map(([id,extra])=>[id,{id,admitted:true,...extra}]));let calls=[];
 const read=id=>views.get(id),execute=async id=>{calls.push(id);const v=read(id);v.receipt??=v.result;v.settled=true;return v.receipt;};
 return {views,calls,run:options=>driveGraphChain({root:'a',read,execute,...options})};
}
test('chains bounded slices, then stops at unreturned event; replay traverses receipts',async()=>{
 const f=fixture([['a',{result:receipt('a','paused','b')}],['b',{result:receipt('b','waiting','c')}],['c',{waiting:true,result:receipt('c','complete')}]]);
 assert.equal((await f.run({maxSlices:1})).status,'budget');assert.deepEqual(f.calls,['a']);
 assert.equal((await f.run()).status,'waiting');assert.deepEqual(f.calls,['a','b']);
 f.views.get('c').returned=true;assert.equal((await f.run()).status,'complete');assert.deepEqual(f.calls,['a','b','c']);
 assert.equal((await f.run()).status,'complete');assert.deepEqual(f.calls,['a','b','c']);
});
test('accepted but unsettled receipt recovers through scheduler rather than bypassing claim',async()=>{
 const f=fixture([['a',{receipt:receipt('a','paused','b'),busy:true}],['b',{result:receipt('b','complete')}]]);
 assert.equal((await f.run()).status,'busy');assert.deepEqual(f.calls,[]);f.views.get('a').busy=false;
 assert.equal((await f.run()).status,'complete');assert.deepEqual(f.calls,['a','b']);
});
test('cold and cancelled work not executed even when event returned',async()=>{
 const f=fixture([['a',{waiting:true,returned:true,admitted:false,result:receipt('a','complete')}]]);
 assert.equal((await f.run()).status,'deferred');f.views.get('a').cancelled=true;assert.equal((await f.run()).status,'cancelled');assert.deepEqual(f.calls,[]);
});
test('corrupt chain fails closed and traversal is bounded',async()=>{
 const f=fixture([['a',{receipt:receipt('a','paused','b'),settled:true}],['b',{receipt:receipt('b','paused','a'),settled:true}]]);
 assert.equal((await f.run({maxHops:1})).status,'hop-limit');await assert.rejects(f.run(),/cyclic/);
 f.views.get('b').receipt=receipt('wrong','complete');await assert.rejects(f.run(),/identity/);
 f.views.get('b').receipt=receipt('b','complete','a');await assert.rejects(f.run(),/terminal/);
 f.views.delete('b');await assert.rejects(f.run(),/missing/);assert.deepEqual(f.calls,[]);
});
test('uncommitted or unsettled output cannot drive subsequent slices',async()=>{
 await assert.rejects(driveGraphChain({root:'a',read:()=>({id:'a',admitted:true}),execute:async()=>receipt('a','complete')}),/missing settled/);
});
