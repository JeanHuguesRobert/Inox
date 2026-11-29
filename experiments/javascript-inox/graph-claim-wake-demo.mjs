// GPT-6.2 under the Principal's direction, #41, 2026-11-29.
// Experimental integration of Inox continuations with the canonical COP
// placement, temperature, claim and transaction machinery. No production acts.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ContinuationVM,freezeContinuation,thawContinuation} from './graph-continuation.js';
const kernel=process.argv[2];
if(!kernel)throw Error('usage: node graph-claim-wake-demo.mjs /path/to/cop-kernel/src');
const core=resolve(kernel,'../../cop-core/src');
const load=path=>import(pathToFileURL(path).href);
const {primaryPacketPlacement}=await load(resolve(core,'packet-store.ts'));
const {createSqliteCopEventStore}=await load(resolve(core,'sqlite-cop-event-store.js'));
const {EventStorePacketClaimCoordinator}=await load(resolve(kernel,'packetCoordination.js'));
const {createContinuationDescriptor}=await load(resolve(kernel,'continuation.js'));
const {projectPacketCoordination,validateCurrentPacketClaim}=await load(resolve(core,'packet-coordination.js'));
const {changePacketTemperature,projectPacketTemperature}=await load(resolve(core,'packet-temperature.js'));
const {hashPayload}=await load(resolve(core,'cop-event-envelope.js'));
const dir=mkdtempSync(join(tmpdir(),'inox-claim-wake-'));
const file=join(dir,'events.sqlite');
const packetRef='packet:fixture:inox-claim',storeId='sqlite:fixture:primary';
const placement={store_id:storeId,store_kind:'sqlite',locator:storeId+'#'+packetRef,is_primary:true};
const replica={store_id:'sqlite:fixture:replica',store_kind:'sqlite',locator:'replica#'+packetRef,is_primary:false};
const src=new ContinuationVM();
src.evaluate('to inner $b dup at 1 + swap at! $b at. to outer 7 box >b 100 inner +.');
src.begin(src.words.get('outer'));
for(let i=0;i<100;i++){
 const instruction=src.cells[src.IP];
 assert.equal(src.run(1),'paused');
 if(instruction.type==='primitive'&&instruction.name==='at!')break;
}
assert.equal(src.findLocal('b').get('b').value.cell.value,8);
const {artifacts,...state}=freezeContinuation(src);
const descriptor=createContinuationDescriptor({resumeTo:'handler:fixture:inox',packetRef,
 packetPlacementWitness:[placement,replica],state});
const fingerprint=hashPayload({packetRef,continuation:descriptor});
const key='fixture:resume:'+descriptor.continuationId;
const topic='packet-coordination:'+packetRef;
let now=Date.now(),store=createSqliteCopEventStore(file),coordinator;
let computations=0;
const open=()=>{coordinator=new EventStorePacketClaimCoordinator({store,now:()=>now});};
open();
// The supplied placement is fixture-authoritative, not a production registry.
// No coordinator is ever opened at a replica.
function resolvePrimary(packet,available){
 const primary=primaryPacketPlacement(packet,{required:true});
 if(primary.store_id!==available)throw Error('PACKET_CLAIM_LOCALITY_UNAVAILABLE');
 return coordinator;
}
const packet={packet_id:packetRef,placements:descriptor.packetPlacementWitness};
function claim(handlerRef){
 return resolvePrimary(packet,storeId).tryClaim({packetRef,handlerRef,ttlMs:1000});
}
const witness=c=>({claimId:c.claim_id,handlerRef:c.handler_ref,epoch:c.epoch});
function compute(){
 computations++;
 const vm=new ContinuationVM();
 thawContinuation(vm,descriptor.state,artifacts);
 assert.equal(vm.run(),'complete');
 assert.deepEqual(vm.values(),[108]);
 return {value:108,steps:vm.steps};
}
// The same transaction guards the result and the live claim. The result is
// immutable; coordinator.complete remains a separate, recoverable transition.
function accept(c,generation,result,submittedFingerprint=fingerprint){
 return store.transaction(tx=>{
  const previous=tx.eventByIdempotency(key);
  if(previous){
   assert.equal(previous.payload.fingerprint,submittedFingerprint,'continuation conflict');
   if(result!==null)assert.deepEqual(previous.payload.result,result,'result conflict');
   return {event:previous,replayed:true};
  }
  assert.equal(submittedFingerprint,fingerprint,'continuation conflict');
  assert.ok(result!==null,'no committed result to recover');
  const projection=projectPacketCoordination(tx.listTopic(topic)
   .map(e=>e.payload?.packet_coordination_event).filter(Boolean));
  if(projection.generation!==generation)throw Error('stale_packet_generation');
  if(!validateCurrentPacketClaim(projection,{...witness(c),now:new Date(now)}).ok)
   throw Error('stale_claim');
  if(!projectPacketTemperature(tx,{packet_ref:packetRef}).runnable)throw Error('packet_cold');
  const appended=tx.append({topic_id:packetRef,event_type:'fixture.inox.resume.completed',
   actor_ref:c.handler_ref,idempotency_key:key,correlation_id:descriptor.correlationId,
   payload:{fingerprint,result,claim:c,expected_generation:generation}});
  assert.equal(appended.ok,true,appended.error);
  return {event:appended.event,replayed:false};
 });
}
try{
 assert.throws(()=>resolvePrimary(packet,replica.store_id),/LOCALITY_UNAVAILABLE/);
 assert.throws(()=>resolvePrimary({...packet,placements:[placement,{...replica,is_primary:true}]},storeId),/ambiguous/);
 assert.equal(changePacketTemperature(store,{packet_ref:packetRef,temperature:'suspended',transition_id:'cold'}).ok,true);
 assert.equal((await claim('handler:cold')).code,'PACKET_TEMPERATURE_BLOCKED');
 assert.equal(computations,0);
 assert.equal(changePacketTemperature(store,{packet_ref:packetRef,temperature:'active',transition_id:'warm'}).ok,true);
 const a=await claim('handler:A');assert.equal(a.ok,true);
 assert.equal((await claim('handler:B')).code,'PACKET_BUSY');
 const late=compute();
 now+=1001;
 const b=await claim('handler:B');assert.equal(b.code,'CLAIM_RECLAIMED');
 assert.equal(accept(a.claim,1,late).error,'stale_claim');
 assert.equal(store.eventByIdempotency(key),null);
 const result=compute();
 assert.equal(accept(b.claim,2,result).error,'stale_packet_generation');
 assert.equal(store.eventByIdempotency(key),null);
 assert.equal(changePacketTemperature(store,{packet_ref:packetRef,temperature:'suspended',transition_id:'cool-before-result'}).ok,true);
 assert.equal(accept(b.claim,1,result).error,'packet_cold');
 assert.equal(store.eventByIdempotency(key),null);
 assert.equal(changePacketTemperature(store,{packet_ref:packetRef,temperature:'active',transition_id:'warm-again'}).ok,true);
 const saved=accept(b.claim,1,result);assert.equal(saved.ok,true);
 const event=saved.value.event;
 // Simulate receiver shutdown between receipt commit and claim completion.
 store.close();now+=1001;store=createSqliteCopEventStore(file);open();
 const c=await claim('handler:C');assert.equal(c.code,'CLAIM_RECLAIMED');
 const recovered=accept(c.claim,1,null);assert.equal(recovered.value.replayed,true);
 assert.equal(recovered.value.event.event_id,event.event_id);
 assert.equal(computations,2);
 const complete=await coordinator.complete({packetRef,...witness(c.claim),resultRef:'cop:event:'+event.event_id});
 assert.equal(complete.generation,2);
 assert.equal(coordinator.inspect(packetRef).active_claim,null);
 assert.equal(accept(a.claim,1,null).value.replayed,true);
 assert.equal(accept(a.claim,1,{value:999}).ok,false);
 assert.equal(accept(a.claim,1,null,'wrong-fingerprint').ok,false);
 assert.equal(store.listTopic(packetRef).filter(e=>e.event_type==='fixture.inox.resume.completed').length,1);
 assert.equal(store.auditCommitments().ok,true);
 console.log(JSON.stringify({placement:storeId,replicaRejected:true,ambiguousRejected:true,coldBlocked:true,
  staleResultRejected:true,staleGenerationRejected:true,cooledResultRejected:true,conflictingReplayRejected:true,epochs:[a.claim.epoch,b.claim.epoch,c.claim.epoch],
  computations,receipt:event.event_id,result:event.payload.result,finalGeneration:complete.generation,
  recoveredWithoutCompute:true,audit:true},null,2));
}finally{store.close();rmSync(dir,{recursive:true,force:true});}
