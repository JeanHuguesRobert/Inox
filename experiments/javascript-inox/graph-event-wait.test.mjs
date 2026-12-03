import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ContinuationVM,freezeContinuation,thawContinuation} from './graph-continuation.js';
import {createInoxHandler} from './graph-handler.js';
import {composeGraph,putArtifact} from './graph-cache.js';
import {createHostEvents} from './host-events.mjs';
import {hash} from '../../tools/inox-image/core.mjs';
const worker=fileURLToPath(new URL('./graph-handler-worker.mjs',import.meta.url));
function start(source){
 const vm=new ContinuationVM({maxSteps:1000});vm.evaluate(source);vm.begin(vm.words.get('main'));
 assert.equal(vm.run(1),'paused');
 const {artifacts,...snapshot}=freezeContinuation(vm);
 return {snapshot,artifacts:[...artifacts]};
}
function processSlice(request){
 const p=spawnSync(process.execPath,[worker],{input:JSON.stringify({request,policy:{maxSteps:1000}}),encoding:'utf8',timeout:5000});
 assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);
}
function receive(r,cache){for(const [d,b] of r.artifacts)putArtifact(cache,d,b);return r;}
function request(r,cache,event){return {snapshot:r.output,artifacts:[...cache].filter(([d])=>JSON.parse(r.output.manifest).nodes.some(n=>n.digest===d)),...(event===undefined?{}:{event})};}
function values(r,cache){return composeGraph(r.output.manifest,r.output.digest,cache).roots;}
const event=(r,value=42)=>({id:r.wait.id,inputDigest:r.output.stateDigest,failed:false,kind:'literal',value});

test('actual host event wakes a portable nested continuation in a fresh process without replay',async()=>{
 const req=start('to inner $b dup at 1 + swap at! "timer:fixture:1" await-event swap drop $b at +. to main 7 box >b 100 inner +.');
 const cache=new Map(req.artifacts),waiting=receive(processSlice(req),cache);
 assert.equal(waiting.status,'waiting');assert.deepEqual(waiting.wait,{id:'timer:fixture:1'});
 const state=JSON.parse(waiting.output.state);assert.equal(state.frames.length,2);
 const restored=thawContinuation(new ContinuationVM(),waiting.output,cache);
 assert.equal(restored.findLocal('b').get('b').value.cell.value,8);
 assert.equal(restored.run(),'waiting');assert.equal(restored.steps,waiting.steps);
 const events=createHostEvents();try{
  const local=events.register();setImmediate(()=>events.resolve(local,42));
  const [wake]=await events.wait(new Set([local]));
  // The host-local ID is not a portable identifier. The caller owns the
  // association with the durable wait and binds acceptance to its snapshot.
  const delivered={id:waiting.wait.id,inputDigest:waiting.output.stateDigest,failed:wake.failed,kind:'literal',value:wake.value};
  const result=receive(processSlice(request(waiting,cache,delivered)),cache);
  assert.equal(result.status,'complete');assert.equal(result.inputDigest,waiting.output.stateDigest);
  assert.equal(values(result,cache)[0].value,150);
  assert(result.steps>waiting.steps);
 }finally{events.close();}
});
test('second wait with same name cannot accept event bound to first snapshot',()=>{
 const req=start('to main "event:repeated" await-event drop drop "event:repeated" await-event.');
 const cache=new Map(req.artifacts),first=receive(processSlice(req),cache);
 const original=event(first,false),second=receive(processSlice(request(first,cache,original)),cache);
 assert.equal(second.status,'waiting');assert.equal(second.wait.id,first.wait.id);assert.notEqual(second.output.stateDigest,first.output.stateDigest);
 const h=createInoxHandler();assert.throws(()=>h.execute(request(second,cache,original)),/event does not match/);
 const result=receive(processSlice(request(second,cache,event(second,7))),cache);
 assert.deepEqual(values(result,cache).map(c=>c.value),[false,7]);
});
test('typed rejection preserves false, zero, null and void as distinct outcomes',()=>{
 for(const cell of [{kind:'literal',value:false},{kind:'literal',value:0},{kind:'literal',value:null},{kind:'void'}]){
  const req=start('to main "io:1" await-event.');const cache=new Map(req.artifacts),h=createInoxHandler();
  const w=receive(h.execute(req),cache);const result=receive(h.execute({...request(w,cache,{id:w.wait.id,inputDigest:w.output.stateDigest,failed:true,...cell}),artifacts:[]}),cache);
  const roots=values(result,cache);assert.equal(roots[0].value,true);assert.equal(roots[1].type,cell.kind);assert.equal(roots[1].value,cell.kind==='void'?null:cell.value);
 }
});
test('waiting snapshot refuses missing, unrelated and nonportable events; runnable snapshot refuses event',()=>{
 const req=start('to main "io:2" await-event.');const cache=new Map(req.artifacts),h=createInoxHandler();
 const w=receive(h.execute(req),cache),good=event(w);
 for(const bad of [undefined,{...good,id:'wrong'},{...good,inputDigest:'0'.repeat(64)},{...good,failed:1},{...good,value:{}},{...good,kind:'void'}]){
  const cold=createInoxHandler();assert.throws(()=>cold.execute(request(w,cache,bad)),/event/);assert(cold.plan(w.output).length>0);
 }
 assert.throws(()=>createInoxHandler().execute({...req,event:good}),/unexpected event/);
});
test('invalid wait descriptors rejected before loading graph; legacy snapshots still run',()=>{
 const req=start('to main "io:3" await-event.');const cache=new Map(req.artifacts),w=receive(createInoxHandler().execute(req),cache);
 for(const change of [s=>delete s.wait,s=>s.wait.id='',s=>s.wait.extra=true,s=>s.format='inox.experimental.continuation.v0']){
  const s=JSON.parse(w.output.state);change(s);const state=JSON.stringify(s),vm=new ContinuationVM(),before=vm.cells.length;
  assert.throws(()=>thawContinuation(vm,{...w.output,state,stateDigest:hash(state)},cache),/wait descriptor/);assert.equal(vm.cells.length,before);
 }
 assert.equal(JSON.parse(req.snapshot.state).format,'inox.experimental.continuation.v0');
});
test('suspension consumes instruction credit once and cannot be invoked by top-level evaluator',()=>{
 const vm=new ContinuationVM();assert.throws(()=>vm.evaluate('"io:4" await-event'),/portable entry/);
 const req=start('to main "io:4" await-event.');const cache=new Map(req.artifacts),w=receive(createInoxHandler().execute(req),cache);
 const resumed=receive(createInoxHandler().execute({...request(w,cache,event(w)),slice:1}),cache);
 assert.equal(resumed.status,'complete');assert.equal(resumed.steps,w.steps+1);
});
