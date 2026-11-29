// Experimental Inox handler using the real COP scheduler, assignment and
// primary-placement resolver; fixture identities, no production mandate.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ContinuationVM,freezeContinuation,thawContinuation} from './graph-continuation.js';
const kernel=process.argv[2];
if(!kernel)throw Error('usage: node graph-scheduler-demo.mjs /path/to/built/cop-kernel/src');
const core=resolve(kernel,'../../cop-core/src');
const load=path=>import(pathToFileURL(path).href);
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
const dir=mkdtempSync(join(tmpdir(),'inox-scheduler-'));
const file=join(dir,'events.sqlite'),packetRef='packet:fixture:inox-scheduler';
const storeId='sqlite:fixture:primary',agent='agent:fixture:worker',target='handler:fixture:inox';
const source=new ContinuationVM();
source.evaluate('to inner $b dup at 1 + swap at! $b at. to outer 7 box >b 100 inner +.');
source.begin(source.words.get('outer'));
while(source.run(1)==='paused')if(source.CSP===2&&source.findLocal('b').get('b').value.cell.value===8)break;
assert.equal(source.CSP,2);
const {artifacts,...state}=freezeContinuation(source);
const descriptor=createContinuationDescriptor({resumeTo:target,packetRef,state,
 packetPlacementWitness:[{store_id:storeId,store_kind:'sqlite',locator:storeId+'#'+packetRef,is_primary:true}]});
const key='fixture:resume:'+descriptor.continuationId;
const completionRef='continuation:'+descriptor.continuationId+':execution';
const fingerprint=hashPayload(descriptor);
let store=createSqliteCopEventStore(file),calls=0,computations=0,dispatches=0;
const project=(tx=store)=>projectPacketCoordination(tx.listTopic('packet-coordination:'+packetRef)
 .map(e=>e.payload?.packet_coordination_event).filter(Boolean));
function scheduler(handlerRef,logicalAgent,{available=true,interrupt=false,transfer=false}={}){
 const coordinator=new EventStorePacketClaimCoordinator({store});
 const bus=new COPBus({name:handlerRef});
 bus.subscribeAll(e=>{if(e.type==='cop.continuation.resume')dispatches++;});
 const admitted=tx=>{
  const a=projectPacketWorkAssignment(tx,{packet_ref:packetRef});
  return a.ok&&a.responsible_agent_ref===logicalAgent&&projectPacketTemperature(tx,{packet_ref:packetRef}).runnable;
 };
 return new COPScheduler(bus,{
  admissionResolver:()=>{
   if(!admitted(store))return {admitted:false,reason:'assignment_or_temperature'};
   const receipt=store.eventByIdempotency(key);
   if(receipt&&project().completed_claims.some(c=>c.result_ref===completionRef))
    return {admitted:false,reason:'already_completed'};
   return true;
  },
  coordinationResolver:()=>({mode:'MUTATE',packetRef,handlerRef,ttlMs:10000}),
  packetClaimCoordinatorResolver:createPrimaryPlacementPacketClaimResolver({
   resolveCoordinator:({storeId:id})=>available&&id===storeId?coordinator:null}),
  handlerResolver:async address=>{
   assert.equal(address,target);
   return async ({continuation,executionContext})=>{
    calls++;
    assert.equal(executionContext.packetClaimPlacement.store_id,storeId);
    const claim=executionContext.packetClaim,generation=project().generation;
    assert.equal(claim.handler_ref,handlerRef);
    const current=projectPacketWorkAssignment(store,{packet_ref:packetRef});
    if(transfer)assert.equal(assignPacketWork(store,{packet_ref:packetRef,assignment_id:'transfer',
     expected_revision:current.revision,responsible_agent_ref:'agent:fixture:other',
     commissioned_by_principal_ref:'principal:fixture'}).ok,true);
    const committed=store.transaction(tx=>{
     if(!admitted(tx)||projectPacketWorkAssignment(tx,{packet_ref:packetRef}).revision!==current.revision)
      throw Error('assignment_changed');
     const p=project(tx);
     if(p.generation!==generation||!validateCurrentPacketClaim(p,{claimId:claim.claim_id,
      handlerRef,epoch:claim.epoch}).ok)throw Error('stale_claim');
     const prior=tx.eventByIdempotency(key);
     if(prior){assert.equal(prior.payload.fingerprint,fingerprint);return {event:prior,replayed:true};}
     const vm=new ContinuationVM();
     thawContinuation(vm,continuation.state,artifacts);computations++;
     assert.equal(vm.run(),'complete');assert.deepEqual(vm.values(),[108]);
     const saved=tx.append({topic_id:packetRef,event_type:'fixture.inox.resume.completed',idempotency_key:key,
      actor_ref:handlerRef,correlation_id:continuation.correlationId,
      payload:{fingerprint,result:108,claim,assignment_revision:current.revision,agent:logicalAgent}});
     assert.equal(saved.ok,true);return {event:saved.event,replayed:false};
    });
    if(!committed.ok)throw Error(committed.error);
    if(interrupt)throw Error('fixture interruption after durable result');
    return {output:{value:committed.value.event.payload.result,receipt:committed.value.event.event_id,
     replayed:committed.value.replayed},continuations:[]};
   };
  }
 });
}
try{
 assert.equal((await scheduler('handler:unassigned',agent).execute(descriptor)).deferred,true);
 assert.equal(assignPacketWork(store,{packet_ref:packetRef,assignment_id:'initial',
  responsible_agent_ref:agent,commissioned_by_principal_ref:'principal:fixture'}).ok,true);
 assert.equal((await scheduler('handler:wrong','agent:fixture:other').execute(descriptor)).deferred,true);
 await assert.rejects(()=>scheduler('handler:unavailable',agent,{available:false}).execute(descriptor),e=>e.code==='PACKET_CLAIM_LOCALITY_UNAVAILABLE');
 assert.equal(calls,0);assert.equal(dispatches,0);
 await assert.rejects(()=>scheduler('handler:transferred',agent,{transfer:true}).execute(descriptor),/assignment_changed/);
 assert.equal(computations,0);assert.equal(store.eventByIdempotency(key),null);
 assert.equal(assignPacketWork(store,{packet_ref:packetRef,assignment_id:'return',
  expected_revision:2,responsible_agent_ref:agent,commissioned_by_principal_ref:'principal:fixture'}).ok,true);
 await assert.rejects(()=>scheduler('handler:first',agent,{interrupt:true}).execute(descriptor),/fixture interruption/);
 const receipt=store.eventByIdempotency(key);assert.ok(receipt);assert.equal(computations,1);
 assert.equal(project().generation,1);
 store.close();store=createSqliteCopEventStore(file);
 const resumed=await scheduler('handler:replacement',agent).execute(descriptor);
 assert.deepEqual(resumed.execution.result.output,{value:108,receipt:receipt.event_id,replayed:true});
 assert.equal(computations,1);assert.equal(project().generation,2);
 assert.equal(project().active_claim,null);
 const before={calls,dispatches};
 const replay=await scheduler('handler:later',agent).execute(descriptor);
 assert.equal(replay.deferred,true);assert.equal(replay.reason,'already_completed');
 assert.deepEqual({calls,dispatches},before);
 assert.equal(project().generation,2);
 assert.equal(store.listTopic(packetRef).filter(e=>e.event_type==='fixture.inox.resume.completed').length,1);
 assert.equal(store.auditCommitments().ok,true);
 console.log(JSON.stringify({value:108,receipt:receipt.event_id,computations,handlerCalls:calls,dispatches,
  assignmentRevision:projectPacketWorkAssignment(store,{packet_ref:packetRef}).revision,
  finalGeneration:project().generation,unassignedBlocked:true,wrongAgentBlocked:true,
  unavailablePrimaryBlocked:true,changedAssignmentBlocked:true,completedReplayDeferred:true,audit:true},null,2));
}finally{store.close();rmSync(dir,{recursive:true,force:true});}
