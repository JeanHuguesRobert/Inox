import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ContinuationVM,freezeContinuation} from './graph-continuation.js';
import {createInoxHandler} from './graph-handler.js';
import {composeGraph,putArtifact} from './graph-cache.js';
function snapshot(){
 const s=new ContinuationVM({maxSteps:1000});
 s.evaluate('to inner $b dup at 1 + swap at! $b at. to outer 7 box >b 100 inner +.');
 s.begin(s.words.get('outer'));
 while(s.run(1)==='paused')if(s.CSP===2&&s.findLocal('b').get('b').value.cell.value===8)break;
 const {artifacts,...snapshot}=freezeContinuation(s);
 return {snapshot,artifacts:[...artifacts]};
}
function values(r,cache){
 for(const [d,b] of r.artifacts)putArtifact(cache,d,b);
 return composeGraph(r.output.manifest,r.output.digest,cache).roots.map(c=>c.value);
}
test('bounded handler can yield repeatedly and finish without replaying completed instructions',()=>{
 const req=snapshot(),cache=new Map(req.artifacts),h=createInoxHandler();
 let r=h.execute({...req,slice:1}),n=1;
 assert.equal(r.status,'paused');assert.equal(r.inputDigest,req.snapshot.stateDigest);
 while(r.status==='paused'){
  for(const [d,b] of r.artifacts)putArtifact(cache,d,b);
  const s=r.output;
  r=h.execute({snapshot:s,slice:1});n++;
  assert.equal(r.inputDigest,s.stateDigest);
  assert.ok(n<=6);
 }
 assert.equal(r.status,'complete');assert.equal(n,6);assert.equal(r.steps,20);
 assert.deepEqual(values(r,cache),[108]);
});
test('cold then warm execution and bounded policy reject invalid inputs',()=>{
 const req=snapshot(),h=createInoxHandler({maxSteps:1000,maxSlice:20});
 assert.equal(h.plan(req.snapshot).length,2);
 assert.throws(()=>h.execute({snapshot:req.snapshot}),/missing/);
 const bad=req.artifacts.map(([d,b],i)=>[d,i?b:b+' ']);
 assert.throws(()=>h.execute({...req,artifacts:bad}),/hash mismatch/);
 assert.equal(h.plan(req.snapshot).length,2);
 assert.throws(()=>h.execute({...req,slice:21}),/invalid slice/);
 const first=h.execute(req);
 assert.equal(first.status,'complete');assert.equal(h.plan(req.snapshot).length,0);
 const second=h.execute({snapshot:req.snapshot});
 assert.deepEqual(first,second);
 assert.throws(()=>createInoxHandler({maxSteps:999}).execute(req),/budget/);
});
test('stdio worker executes in a separate process with no source program',()=>{
 const request=snapshot();
 const p=spawnSync(process.execPath,[fileURLToPath(new URL('./graph-handler-worker.mjs',import.meta.url))],
 {input:JSON.stringify({request,policy:{maxSteps:1000}}),encoding:'utf8',timeout:5000});
 assert.equal(p.status,0,p.stderr);
 const r=JSON.parse(p.stdout);
 assert.equal(r.inputDigest,request.snapshot.stateDigest);
 assert.equal(r.steps,20);assert.equal(r.status,'complete');
 assert.deepEqual(values(r,new Map(request.artifacts)),[108]);
});
test('non-scalar result remains a portable graph, preserving aliases',()=>{
 const s=new ContinuationVM({maxSteps:1000});
 s.evaluate('to outer 7 box dup.');s.begin(s.words.get('outer'));s.run(1);
 const {artifacts,...snapshot}=freezeContinuation(s),h=createInoxHandler();
 const r=h.execute({snapshot,artifacts:[...artifacts]});
 const cache=new Map([...artifacts,...r.artifacts]);
 const g=composeGraph(r.output.manifest,r.output.digest,cache);
 assert.equal(g.roots.length,2);assert.equal(g.roots[0].ref,g.roots[1].ref);
 assert.equal(g.nodes[g.roots[0].ref].cell.value,7);
});
