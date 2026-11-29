// GPT-6.2 under Jean Hugues Noël Robert's direction, #41, 2026-11-29.
// Process-death fixture: independent receiver restores a COP descriptor
// and immutable cached artifacts, without re-evaluating the original source.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {ContinuationVM,freezeContinuation,thawContinuation} from './graph-continuation.js';
import {putArtifact,planGraph} from './graph-cache.js';
import {hash} from '../../tools/inox-image/core.mjs';

const [kernel,mode,dir,expectedDigest]=process.argv.slice(2);
if(!kernel)throw Error('usage: node graph-hibernate-demo.mjs /path/to/cop-kernel/src');
const {createContinuationDescriptor,executeContinuation}=await import(pathToFileURL(resolve(kernel,'continuation.js')).href);
const {mkCopAddr}=await import(pathToFileURL(resolve(kernel,'address.js')).href);
const destination=mkCopAddr({networkId:'fixture',nodeId:'wake',instanceId:'1',handlerName:'inox'});
const descriptorPath=d=>join(d,'continuation.json');
const cachePath=d=>join(d,'cache');
const readCache=d=>{
 const cache=new Map();
 for(const name of readdirSync(cachePath(d))){
  putArtifact(cache,name,readFileSync(join(cachePath(d),name),'utf8'));
 }
 return cache;
};
if(mode==='freeze'){
 const vm=new ContinuationVM();
 vm.evaluate('to inner $b dup at 1 + swap at! $b at. to outer 7 box >b 100 inner +.');
 vm.begin(vm.words.get('outer'));
 for(let i=0;i<100;i++){
  const instruction=vm.cells[vm.IP];
  assert.equal(vm.run(1),'paused');
  if(instruction.type==='primitive'&&instruction.name==='at!')break;
 }
 assert.equal(vm.CSP,2);assert.deepEqual(vm.values(),[100]);
 assert.equal(vm.findLocal('b').get('b').value.cell.value,8);
 const {artifacts,...state}=freezeContinuation(vm);
 mkdirSync(cachePath(dir));
 for(const [digest,bytes] of artifacts)writeFileSync(join(cachePath(dir),digest),bytes,{flag:'wx',flush:true});
 const continuation=createContinuationDescriptor({resumeTo:destination,resumeIntent:'fixture.inox.wake',state,label:'Inox safe-point fixture'});
 const bytes=JSON.stringify(continuation);
 writeFileSync(descriptorPath(dir),bytes,{flag:'wx',flush:true});
 const cache=readCache(dir);
 assert.equal(planGraph(state.manifest,state.digest,cache).length,0);
 console.log(JSON.stringify({pid:process.pid,descriptorDigest:hash(bytes),descriptorBytes:Buffer.byteLength(bytes),
  snapshotBytes:Buffer.byteLength(state.state),manifestBytes:Buffer.byteLength(state.manifest),
  codeBytes:[...artifacts.values()].reduce((n,b)=>n+Buffer.byteLength(b),0),
  codeArtifacts:artifacts.size,continuationId:continuation.continuationId,
  sourceIP:vm.IP,steps:vm.steps,frames:vm.CSP,box:8}));
} else if(mode==='wake'){
 const bytes=readFileSync(descriptorPath(dir),'utf8');
 assert.equal(hash(bytes),expectedDigest,'descriptor digest mismatch');
 const continuation=JSON.parse(bytes),cache=readCache(dir);
 assert.equal(continuation.resumeTo,destination);
 const vm=new ContinuationVM();
 // Destination does not have the source definitions or the same addresses.
 vm.evaluate('to filler 1 2 3 4 5 6 7 8 9. to inner 999.');
 const missing=planGraph(continuation.state.manifest,continuation.state.digest,cache);
 assert.equal(missing.length,0);
 const result=await executeContinuation({
  continuation,reason:'fixture-restart',
  handlerResolver:async address=>{
   assert.equal(address,destination);
   return ({continuation:descriptor})=>{
    thawContinuation(vm,descriptor.state,cache);
    const restoredIP=vm.IP,restoredSteps=vm.steps,restoredFrames=vm.CSP;
    assert.equal(vm.findLocal('b').get('b').value.cell.value,8);
    assert.deepEqual(vm.values(),[100]);
    assert.equal(vm.run(),'complete');assert.deepEqual(vm.values(),[108]);
    assert.equal(vm.CSP,0);assert.equal(vm.IP,null);
    return {restoredIP,restoredSteps,restoredFrames,finalSteps:vm.steps,result:vm.values()[0],codeBytesTransferred:0};
   };
  }
 });
 console.log(JSON.stringify({pid:process.pid,continuationId:result.continuationId,...result.result}));
} else {
 const d=mkdtempSync(join(tmpdir(),'inox-hibernate-fixture-'));
 try{
  const run=(...args)=>{
   const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),kernel,...args],{encoding:'utf8',timeout:10000});
   assert.equal(result.status,0,result.stderr||String(result.error));
   return JSON.parse(result.stdout);
  };
  const before=run('freeze',d);
  // spawnSync has returned: the original process has terminated.
  const after=run('wake',d,before.descriptorDigest);
  assert.notEqual(after.pid,before.pid);
  assert.equal(after.continuationId,before.continuationId);
  assert.notEqual(after.restoredIP,before.sourceIP);
  assert.equal(after.restoredSteps,before.steps);
  assert.equal(after.restoredFrames,before.frames);
  assert.equal(after.result,108);assert.equal(after.codeBytesTransferred,0);
  console.log(JSON.stringify({before,after,sourceExitedBeforeWake:true},null,2));
 }finally{rmSync(d,{recursive:true,force:true});}
}
