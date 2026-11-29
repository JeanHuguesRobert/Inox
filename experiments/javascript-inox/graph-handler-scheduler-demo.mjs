// Bounded computation runs outside the authority's SQLite transaction.
// An asynchronous dispatcher can be local or remote; only the primary
// accepts a result, after rechecking the current attribution and claim.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {ContinuationVM,freezeContinuation} from './graph-continuation.js';
import {composeGraph,putArtifact} from './graph-cache.js';
import {spawn} from 'node:child_process';
const kernel=process.argv[2];
if(!kernel)throw Error('usage: node graph-handler-scheduler-demo.mjs /path/to/built/cop-kernel/src [dispatcher]');
const core=resolve(kernel,'../../cop-core/src'),load=path=>import(pathToFileURL(path).href);
const {COPScheduler}=await load(resolve(kernel,'scheduler.js'));
const {COPBus}=await load(resolve(kernel,'bus.js'));
const {createPrimaryPlacementPacketClaimResolver}=await load(resolve(kernel,'packetClaimLocality.js'));
const {EventStorePacketClaimCoordinator}=await load(resolve(kernel,'packetCoordination.js'));
const {createContinuationDescriptor}=await load(resolve(kernel,'continuation.js'));
const {createSqliteCopEventStore}=await load(resolve(core,'sqlite-cop-event-store.js'));
const {assignPacketWork,projectPacketWorkAssignment}=await load(resolve(core,'packet-work-assignment.js'));
const {projectPacketTemperature}=await load(resolve(core,'packet-temperature.js'));
const {projectPacketCoordination,validateCurrentPacketClaim}=await load(resolve(core,'packet-coordination.js'));
const {hashPayload}=await load(resolve(core,'cop-event-envelope.js'));
const worker=fileURLToPath(new URL('./graph-handler-worker.mjs',import.meta.url));
async function dispatch(request){
 const child=spawn(process.argv[3]||process.execPath,process.argv[3]?[]:[worker],{stdio:['pipe','pipe','pipe']});
 return new Promise((resolve,reject)=>{
  let out='',err='';
  const timer=setTimeout(()=>child.kill(),15000);
  child.stdout.on('data',d=>{out+=d;if(out.length>262144)child.kill();});
  child.stderr.on('data',d=>{err+=d;});
  child.on('error',e=>{clearTimeout(timer);reject(e);});
  child.on('close',code=>{
   clearTimeout(timer);
   if(code!==0)return reject(Error('worker failed: '+err));
   try{resolve(JSON.parse(out));}catch(e){reject(e);}
  });
  child.stdin.on('error',()=>{});
  child.stdin.end(JSON.stringify({request,policy:{maxSteps:1000,maxSlice:1000}}));
 });
}
const dir=mkdtempSync(join(tmpdir(),'inox-handler-scheduler-'));
const store=createSqliteCopEventStore(join(dir,'events.sqlite'));
const packetRef='packet:fixture:handler-dispatch',agent='agent:fixture:worker',other='agent:fixture:other';
const storeId='sqlite:fixture:primary',target='handler:fixture:inox',handlerRef='handler:fixture:dispatched';
const source=new ContinuationVM({maxSteps:1000});
source.evaluate('to inner $b dup at 1 + swap at! $b at. to outer 7 box >b 100 inner +.');
source.begin(source.words.get('outer'));
while(source.run(1)==='paused')if(source.CSP===2&&source.findLocal('b').get('b').value.cell.value===8)break;
const {artifacts,...snapshot}=freezeContinuation(source);
const descriptor=createContinuationDescriptor({resumeTo:target,packetRef,state:snapshot,
 packetPlacementWitness:[{store_id:storeId,store_kind:'sqlite',locator:storeId+'#'+packetRef,is_primary:true}]});
const key='fixture:resume:'+descriptor.continuationId;
const fingerprint=hashPayload(descriptor);
const projection=tx=>projectPacketCoordination(tx.listTopic('packet-coordination:'+packetRef)
 .map(e=>e.payload?.packet_coordination_event).filter(Boolean));
const assignment=tx=>projectPacketWorkAssignment(tx,{packet_ref:packetRef});
const assign=(a,revision,id)=>assignPacketWork(store,{packet_ref:packetRef,responsible_agent_ref:a,
 expected_revision:revision,assignment_id:id,commissioned_by_principal_ref:'principal:fixture'});
const coordinator=new EventStorePacketClaimCoordinator({store});
let dispatches=0,transferAfterCompute=true;
const scheduler=new COPScheduler(new COPBus({name:'fixture-dispatch'}),{
 admissionResolver:()=>assignment(store).responsible_agent_ref===agent&&
  projectPacketTemperature(store,{packet_ref:packetRef}).runnable,
 coordinationResolver:()=>({mode:'MUTATE',packetRef,handlerRef,ttlMs:60000}),
 packetClaimCoordinatorResolver:createPrimaryPlacementPacketClaimResolver({
  resolveCoordinator:({storeId:id})=>id===storeId?coordinator:null}),
 handlerResolver:async address=>{
  assert.equal(address,target);
  return async ({continuation,executionContext})=>{
   const c=executionContext.packetClaim,revision=assignment(store).revision,generation=projection(store).generation;
   assert.equal(executionContext.packetClaimPlacement.store_id,storeId);
   const previous=store.eventByIdempotency(key);
   let result=null;
   if(!previous){
    dispatches++;
    result=await dispatch({snapshot:continuation.state,artifacts:[...artifacts]});
    assert.equal(result.inputDigest,snapshot.stateDigest);
    assert.equal(result.status,'complete');assert.equal(result.steps,20);
    const cache=new Map(artifacts);
    for(const [d,b] of result.artifacts)putArtifact(cache,d,b);
    // Validate the portable graph and bind its output to the input.
    assert.deepEqual(composeGraph(result.output.manifest,result.output.digest,cache).roots.map(c=>c.value),[108]);
    if(transferAfterCompute)assert.equal(assign(other,revision,'transfer').ok,true);
   }
   const saved=store.transaction(tx=>{
    const a=assignment(tx),p=projection(tx);
    if(a.revision!==revision||a.responsible_agent_ref!==agent||
       !projectPacketTemperature(tx,{packet_ref:packetRef}).runnable)throw Error('assignment_changed');
    if(p.generation!==generation||!validateCurrentPacketClaim(p,{claimId:c.claim_id,handlerRef,epoch:c.epoch}).ok)
     throw Error('stale_claim');
    const old=tx.eventByIdempotency(key);
    if(old){assert.equal(old.payload.fingerprint,fingerprint);return old;}
    const event=tx.append({topic_id:packetRef,event_type:'fixture.inox.handler.result',idempotency_key:key,
     actor_ref:handlerRef,payload:{fingerprint,result,revision,claim:c}});
    assert.equal(event.ok,true,event.error);return event.event;
   });
   if(!saved.ok)throw Error(saved.error);
   return {output:{receipt:saved.value.event_id,result:saved.value.payload.result},continuations:[]};
  };
 }
});
try{
 assert.equal(assign(agent,0,'initial').ok,true);
 await assert.rejects(()=>scheduler.execute(descriptor),/assignment_changed/);
 assert.equal(dispatches,1);assert.equal(store.eventByIdempotency(key),null);
 assert.equal(projection(store).active_claim,null);
 assert.equal(assign(agent,2,'return').ok,true);
 transferAfterCompute=false;
 const done=await scheduler.execute(descriptor);
 assert.equal(dispatches,2);
 assert.equal(done.execution.result.output.result.steps,20);
 assert.equal(projection(store).generation,2);
 assert.equal(store.listTopic(packetRef).filter(e=>e.event_type==='fixture.inox.handler.result').length,1);
 assert.equal(store.auditCommitments().ok,true);
 console.log(JSON.stringify({dispatches,assignmentChangedDuringDispatchRejected:true,result:108,
  receipt:done.execution.result.output.receipt,generation:2,audit:true},null,2));
}finally{store.close();rmSync(dir,{recursive:true,force:true});}
