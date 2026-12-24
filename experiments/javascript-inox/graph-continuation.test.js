// GPT-6.2 under Jean Hugues Noël Robert's direction, #41, 2026-11-29.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ContinuationVM,freezeContinuation,thawContinuation} from './graph-continuation.js';
import {hash} from '../../tools/inox-image/core.mjs';

const source='to inner $b dup at 1 + swap at! $b at. to outer 7 box >b 100 inner +.';
function afterMutation(){
 const v=new ContinuationVM();
 v.evaluate(source);
 v.begin(v.words.get('outer'));
 for(let i=0;i<100;i++){
  const c=v.cells[v.IP];
  assert.equal(v.run(1),'paused');
  if(c.type==='primitive'&&c.name==='at!'){
   const b=v.findLocal('b').get('b');
   assert.equal(b.value.cell.value,8);
   assert.equal(v.CSP,2);
   assert.deepEqual(v.values(),[100]);
   return v;
  }
 }
 throw Error('mutation not reached');
}
function complete(v,expected){
 assert.equal(v.run(),'complete');
 assert.deepEqual(v.values(),expected);
 assert.equal(v.CSP,0);assert.equal(v.control.filter(f=>f.scopes!==undefined).length,0);assert.equal(v.control.filter(f=>Number.isSafeInteger(f.entry)).length,0);
 assert.equal(v.IP,null);assert.equal(v.paused,false);
}
function transfer(v,t=new ContinuationVM()){
 const p=freezeContinuation(v);
 const packet=JSON.parse(JSON.stringify({...p,artifacts:undefined}));
 return thawContinuation(t,packet,new Map(p.artifacts));
}
test('after a committed local mutation, resume inner call and caller, without replay',()=>{
 const s=afterMutation(),t=new ContinuationVM();
 t.evaluate('to filler 1 2 3 4 5 6 7 8 9. to inner 999.');
 const ip=s.IP,steps=s.steps;
 const u=transfer(s,t);
 assert.notEqual(u.IP,ip);
 assert.equal(u.steps,steps);assert.equal(u.CSP,2);
 assert.equal(u.findLocal('b').get('b').value.cell.value,8);
 complete(u,[108]);complete(s,[108]);
 assert.equal(u.steps,s.steps);
 assert.equal(u.words.has('outer'),false);
});
test('all instruction boundaries of nested blocks, loop, scopes and stack aliases round-trip',()=>{
 const src='to outer 7 box >b { 0 while: { dup 3 < } do: { 1 + }; $b dup at 1 + swap at! } run $b at +.';
 const baseline=new ContinuationVM();baseline.evaluate(src);baseline.begin(baseline.words.get('outer'));complete(baseline,[11]);
 const s=new ContinuationVM();s.evaluate(src);s.begin(s.words.get('outer'));
 let pauses=0;
 while(s.run(1)==='paused'){
  const t=transfer(s);
  complete(t,baseline.values());assert.equal(t.steps,baseline.steps);
  pauses++;
 }
 assert.ok(pauses>30);assert.deepEqual(s.values(),baseline.values());
 console.log('round-trip instruction boundaries='+pauses);
});
test('shared box identity survives across data stack and locals',()=>{
 const s=new ContinuationVM();
 s.evaluate('to outer 7 box >b $b $b 9 swap at! at.');
 s.begin(s.words.get('outer'));
 for(let i=0;i<100;i++){
  const status=s.run(1);
  assert.equal(status,'paused');
  if(s.DSP===2&&s.data.every(a=>a.type==='box'))break;
 }
 const t=transfer(s);
 assert.equal(t.data[0].value,t.data[1].value);
 assert.equal(t.data[0].value,t.findLocal('b').get('b').value);
 complete(t,[9]);complete(s,[9]);
});
test('bad snapshot rejects before allocation and cannot extend budget',()=>{
 const s=afterMutation(),p=freezeContinuation(s),t=new ContinuationVM();
 const before=t.cells.length;
 for(const corrupt of [
  x=>x.ip=999999,
  x=>x.frames[1].returnOffset=999999,
  x=>x.frames[0].scopes=[[['b',999999]]],
  x=>x.data=[999999],
  x=>x.graphDigest='0'.repeat(64),
  x=>x.profile='other',
  x=>x.maxSteps=t.maxSteps+1
 ]){
  const state=JSON.parse(p.state);corrupt(state);
  const raw=JSON.stringify(state);
  assert.throws(()=>thawContinuation(t,{...p,state:raw,stateDigest:hash(raw)},p.artifacts));
  assert.equal(t.cells.length,before);assert.equal(t.CSP,0);assert.equal(t.DSP,0);
 }
 assert.throws(()=>thawContinuation(t,{...p,state:p.state+' '},p.artifacts),/state digest/);
 assert.throws(()=>thawContinuation(t,p,new Map()),/missing artifact/);
 assert.equal(t.cells.length,before);
 assert.throws(()=>freezeContinuation(t),/not paused/);
});
