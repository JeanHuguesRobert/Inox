// #41/#42 isolated COP integration fixture, not a production ingress or scheduler.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {ContinuationVM,freezeContinuation} from './graph-continuation.js';
import {composeGraph,putArtifact} from './graph-cache.js';
import {createHostEvents} from './host-events.mjs';
import {driveGraphChain} from './graph-chain.mjs';
const kernel=process.argv[2];
if(!kernel)throw Error('usage: node graph-event-cop-demo.mjs /path/to/cop-kernel/src');
const core=resolve(kernel,'../../cop-core/src'),load=p=>import(pathToFileURL(p).href);
const {COPScheduler}=await load(resolve(kernel,'scheduler.js'));
const {COPBus}=await load(resolve(kernel,'bus.js'));
const {createContinuationDescriptor}=await load(resolve(kernel,'continuation.js'));
const {createPrimaryPlacementPacketClaimResolver}=await load(resolve(kernel,'packetClaimLocality.js'));
const {EventStorePacketClaimCoordinator}=await load(resolve(kernel,'packetCoordination.js'));
const {createSqliteCopEventStore}=await load(resolve(core,'sqlite-cop-event-store.js'));
const {declaredContinuationRecord}=await load(resolve(core,'continuation-result.js'));
const {createFsArtifactStore,hashArtifactBody}=await load(resolve(core,'cop-event-artifacts.js'));
const {assignPacketWork,projectPacketWorkAssignment}=await load(resolve(core,'packet-work-assignment.js'));
const {changePacketTemperature,projectPacketTemperature}=await load(resolve(core,'packet-temperature.js'));
const {projectPacketCoordination,validateCurrentPacketClaim,isClaimExpired}=await load(resolve(core,'packet-coordination.js'));
const {hashPayload}=await load(resolve(core,'cop-event-envelope.js'));
// Child mode is invoked only by the disposable crash-test driver. The
// injected lease clock keeps real process-death tests deterministic.
const child=process.argv[3]==='--crash-fixture';
const [phase,childDir,rootId,clock,fault]=child?process.argv.slice(4):[];
if(child&&(!['init','return','drive','inspect'].includes(phase)||!childDir||!Number.isSafeInteger(Number(clock))))throw Error('invalid fixture arguments');
const now=child?()=>Number(clock):()=>Date.now();
const dir=child?childDir:mkdtempSync(join(tmpdir(),'inox-cop-event-'));
function crash(boundary){
 if(child&&fault===boundary){writeSync(1,`CRASH ${boundary} dispatches=${dispatches} pid=${process.pid}\n`);process.kill(process.pid,'SIGKILL');}
}
const db=join(dir,'events.sqlite'),blobs=join(dir,'artifacts');
const packetRef='packet:fixture:inox-event',agent='agent:fixture:worker',handlerRef='handler:fixture:inox';
const storeId='sqlite:fixture:primary';
const placement=[{store_id:storeId,store_kind:'sqlite',locator:storeId+'#'+packetRef,is_primary:true}];
const worker=fileURLToPath(new URL('./graph-handler-worker.mjs',import.meta.url));
let store,artifacts,scheduler,dispatches=0,loseReply=false,transfer=false,slice=1000;
const declKey=id=>'continuation:'+id+':declared';
const returnedKey=id=>'fixture:returned:'+id;
const resultKey=id=>'fixture:resume:'+id;
const getDecl=(s,id)=>s.eventByIdempotency(declKey(id))?.payload?.continuation;
const getReturn=(s,id)=>s.eventByIdempotency(returnedKey(id));
const assignment=s=>projectPacketWorkAssignment(s,{packet_ref:packetRef});
const coordination=s=>projectPacketCoordination(s.listTopic('packet-coordination:'+packetRef).map(e=>e.payload?.packet_coordination_event).filter(Boolean));
const warm=s=>projectPacketTemperature(s,{packet_ref:packetRef}).runnable;
const assign=(who,revision,id)=>assignPacketWork(store,{packet_ref:packetRef,responsible_agent_ref:who,expected_revision:revision,assignment_id:id,commissioned_by_principal_ref:'principal:fixture'});
function append(tx,event){const r=tx.append(event);assert(r.ok,r.error);return r.event;}
function saveRequest(request){return artifacts.put(JSON.stringify(request),{content_type:'application/json'});}
function readRequest(ref){
 const a=artifacts.get(ref.artifact_ref);assert(a,'artifact absent');
 assert.equal(hashArtifactBody(a.body),ref.payload_hash,'artifact corrupted');return JSON.parse(a.body);
}
function declaration(request,wait=null){
 const descriptor=createContinuationDescriptor({resumeTo:handlerRef,packetRef,packetPlacementWitness:placement,state:request.snapshot});
 return declaredContinuationRecord({continuation_id:descriptor.continuationId,descriptor,wait,request:saveRequest(request)});
}
// Trusted fixture adapter: not a general authentication or result-recognition API.
// A normalized returned event is committed once for the exact continuation.
function deliver(id,event){
 const d=getDecl(store,id);assert(d&&d.wait,'not a declared wait');
 assert.equal(event.id,d.wait.id,'wrong wait name');assert.equal(event.inputDigest,d.descriptor.state.stateDigest,'stale event');
 const payload={profile:'cop.continuation-result/v1',phase:'returned',continuation_id:id,candidate_result:{result:event}};
 const key=returnedKey(id);
 const t=store.transaction(tx=>{
  const old=tx.eventByIdempotency(key);
  if(old){assert.equal(old.payload_hash,hashPayload(payload),'conflicting return');return old;}
  assert(!tx.eventByIdempotency(resultKey(id)),'already consumed');
  return append(tx,{topic_id:'continuation:'+id,event_type:'cop.event/v1',subject_ref:'continuation:'+id,actor_ref:'handler:fixture:trusted-ingress',idempotency_key:key,payload,causal_refs:[declKey(id)]});
 });
 if(!t.ok)throw Error(t.error);return t.value;
}
function compute(request){
 dispatches++;
 const r=spawnSync(process.execPath,[worker],{input:JSON.stringify({request:{...request,slice},policy:{maxSteps:1000,maxSlice:1000}}),encoding:'utf8',timeout:5000});
 assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
}
function open(){
 store=createSqliteCopEventStore(db);artifacts=createFsArtifactStore({rootDir:blobs});
 const coordinator=new EventStorePacketClaimCoordinator({store,now});
 scheduler=new COPScheduler(new COPBus({name:'fixture-event'}),{
  admissionResolver:()=>assignment(store).responsible_agent_ref===agent&&warm(store),
  coordinationResolver:()=>({mode:'MUTATE',packetRef,handlerRef,ttlMs:60000}),
  packetClaimCoordinatorResolver:createPrimaryPlacementPacketClaimResolver({resolveCoordinator:({storeId:id})=>id===storeId?coordinator:null}),
  handlerResolver:async()=>async({continuation,triggeringEvent,executionContext})=>{
   const id=continuation.continuationId,d=getDecl(store,id),key=resultKey(id);
   assert(d);assert.deepEqual(continuation,d.descriptor);
   const returned=getReturn(store,id);
   if(d.wait){assert(returned&&triggeringEvent?.event_id===returned.event_id,'missing canonical return');}
   else assert(!triggeringEvent,'unexpected return');
   const fingerprint=hashPayload({descriptor:d.descriptor,returned:returned?.event_id??null});
   const revision=assignment(store).revision,generation=coordination(store).generation,c=executionContext.packetClaim;
   assert.equal(executionContext.packetClaimPlacement.store_id,storeId);
   let computed=null,next=null,final=null;
   if(!store.eventByIdempotency(key)){
    const request=readRequest(d.request),cache=new Map(request.artifacts);
    computed=compute({...request,...(returned?{event:returned.payload.candidate_result.result}:{})});
    assert.equal(computed.inputDigest,continuation.state.stateDigest);
    for(const [h,b] of computed.artifacts)putArtifact(cache,h,b);
    const graph=composeGraph(computed.output.manifest,computed.output.digest,cache);
    if(computed.status==='complete')final=graph.roots;
    else{
     assert(['paused','waiting'].includes(computed.status));
     const snapshot=computed.output,needed=new Set(JSON.parse(snapshot.manifest).nodes.filter(n=>n.kind==='code').map(n=>n.digest));
     next=declaration({snapshot,artifacts:[...cache].filter(([h])=>needed.has(h))},computed.wait??null);
    }
    if(transfer){transfer=false;assert(assign('agent:fixture:other',revision,'transfer').ok);}
   }
   const accepted=store.transaction(tx=>{
    if(assignment(tx).revision!==revision||assignment(tx).responsible_agent_ref!==agent||!warm(tx))throw Error('assignment_or_temperature_changed');
    const p=coordination(tx);
    if(p.generation!==generation||!validateCurrentPacketClaim(p,{claimId:c.claim_id,handlerRef,epoch:c.epoch,now:new Date(now())}).ok)throw Error('stale_claim');
    const old=tx.eventByIdempotency(key);
    if(old){assert.equal(old.payload.fingerprint,fingerprint,'resume conflict');return old;}
    assert(computed);assert.equal(getReturn(tx,id)?.event_id,returned?.event_id);
    if(next)append(tx,next);
    const saved=append(tx,{topic_id:packetRef,event_type:'fixture.inox.handler.result',idempotency_key:key,actor_ref:handlerRef,
      causal_refs:[declKey(id),...(returned?[returnedKey(id)]:[])],payload:{fingerprint,continuation_id:id,returned_id:returned?.event_id??null,status:computed.status,steps:computed.steps,next_id:next?.payload.continuation.continuation_id??null,final,claim:c}});
    crash('before-commit');return saved;
   });
   if(!accepted.ok)throw Error(accepted.error);
   crash('after-commit');
   if(loseReply){loseReply=false;throw Error('fixture_lost_reply_after_commit');}
   return {output:accepted.value.payload,continuations:[]};
  }
 });
}
// The fixture projects persisted readiness; existing scheduler owns execution.
async function advance(id){
 const d=getDecl(store,id);assert(d,'missing declaration');const returned=getReturn(store,id);
 if(d.wait&&!returned)return {status:'waiting',id};
 const r=await scheduler.execute(d.descriptor,{triggeringEvent:returned??null,reason:returned?'external_result_returned':'manual'});
 if(!r.deferred)crash('after-settlement');
 return r.deferred?{status:'deferred',id}:r.execution.result.output;
}
// Only canonical projections and the existing scheduler drive the chain.
function readChain(id){
 const d=getDecl(store,id);if(!d)return null;
 assert.equal(d.descriptor.packetRef,packetRef);assert.equal(d.descriptor.resumeTo,handlerRef);
 const receipt=store.eventByIdempotency(resultKey(id))?.payload??null;
 const p=coordination(store),temperature=projectPacketTemperature(store,{packet_ref:packetRef});
 return {id,admitted:temperature.runnable&&assignment(store).responsible_agent_ref===agent,
  cancelled:temperature.deleted,waiting:!!d.wait,returned:!!getReturn(store,id),receipt,
  settled:!!receipt&&p.completed_claims.some(c=>c.result_ref===`continuation:${id}:execution`),
  busy:!!p.active_claim&&!isClaimExpired(p.active_claim,new Date(now()))};
}
const drive=(root,maxSlices=16)=>driveGraphChain({root,maxSlices,read:readChain,execute:advance});
function restart(){store.close();open();}
try{
 if(child){
  open();let outcome;
  if(phase==='init'){
   assert(assign(agent,0,'initial').ok);
   const vm=new ContinuationVM({maxSteps:1000});vm.evaluate('to main 7 box >b $b dup at 1 + swap at! "io:crash" await-event swap drop $b at + "io:second" await-event swap drop +.');vm.begin(vm.words.get('main'));assert.equal(vm.run(1),'paused');
   const {artifacts:code,...snapshot}=freezeContinuation(vm),d=declaration({snapshot,artifacts:[...code]});assert(store.append(d).ok);
   const root=d.payload.continuation.continuation_id;
   outcome={root,frontier:await drive(root)};
  }else if(phase==='return'){
   const d=getDecl(store,rootId);assert(d?.wait);
   const event={id:d.wait.id,inputDigest:d.descriptor.state.stateDigest,failed:false,kind:'literal',value:d.wait.id==='io:crash'?42:9};
   outcome={returned:deliver(rootId,event).event_id};
  }else if(phase==='drive')outcome=await drive(rootId);
  else{
   const p=coordination(store),r=store.eventByIdempotency(resultKey(rootId));
   outcome={receipt:r?.event_id??null,next:r?.payload.next_id??null,claim:p.active_claim,generation:p.generation,
    declarations:store.replay().filter(e=>e.payload?.profile==='cop/continuation').length,
    completed:p.completed_claims.map(c=>c.result_ref),audit:store.auditCommitments().ok};
  }
  console.log('FIXTURE_JSON '+JSON.stringify({pid:process.pid,dispatches,outcome}));
 }else{
 open();assert(assign(agent,0,'initial').ok);
 const vm=new ContinuationVM({maxSteps:1000});vm.evaluate('to main 7 box >b $b dup at 1 + swap at! "io:repeat" await-event swap drop $b at + "io:repeat" await-event swap drop +.');vm.begin(vm.words.get('main'));assert.equal(vm.run(1),'paused');
 const {artifacts:code,...snapshot}=freezeContinuation(vm),first=declaration({snapshot,artifacts:[...code]});
 assert(store.append(first).ok);const initial=first.payload.continuation.continuation_id;
 const a=await advance(initial);assert.equal(a.status,'waiting');const id1=a.next_id;
 assert.equal((await advance(id1)).status,'waiting');assert.equal(dispatches,1);
 const w=getDecl(store,id1),events=createHostEvents();let event;
 try{const local=events.register();events.resolve(local,42);const [e]=await events.wait();event={id:w.wait.id,inputDigest:w.descriptor.state.stateDigest,failed:e.failed,kind:'literal',value:e.value};}finally{events.close();}
 const receipt=deliver(id1,event);assert.equal(deliver(id1,event).event_id,receipt.event_id);assert.throws(()=>deliver(id1,{...event,value:99}),/conflicting return/);
 // No scheduler memory is necessary to recover the returned event.
 restart();assert(changePacketTemperature(store,{packet_ref:packetRef,temperature:'suspended',transition_id:'cold'}).ok);
 assert.equal((await advance(id1)).status,'deferred');assert.equal(dispatches,1);
 assert(changePacketTemperature(store,{packet_ref:packetRef,temperature:'active',transition_id:'warm'}).ok);
 loseReply=true;await assert.rejects(()=>advance(id1),/lost_reply/);assert.equal(dispatches,2);
 restart();const b=await advance(id1);assert.equal(dispatches,2);assert.equal(b.status,'waiting');const id2=b.next_id;
 assert.notEqual(id1,id2);assert.equal(getDecl(store,id2).wait.id,w.wait.id);assert.throws(()=>deliver(id2,event),/stale event/);
 const second={...event,inputDigest:getDecl(store,id2).descriptor.state.stateDigest,value:9};deliver(id2,second);
 transfer=true;await assert.rejects(()=>advance(id2),/assignment_or_temperature_changed/);assert.equal(dispatches,3);assert.equal(store.eventByIdempotency(resultKey(id2)),null);
 assert(assign(agent,2,'return').ok);const done=await advance(id2);assert.equal(done.status,'complete');assert.equal(done.final[0].value,59);
 assert.equal(dispatches,4);restart();const replay=await advance(id2);assert.deepEqual(replay,done);assert.equal(dispatches,4);
 const results=store.listTopic(packetRef).filter(e=>e.event_type==='fixture.inox.handler.result');assert.equal(results.length,3);assert(store.auditCommitments().ok);
 const manualDispatches=dispatches;
 // A separate computation exercises automatic instruction-budget chaining.
 // Force several runnable slices before and after the event. No successor
 // identity is passed in from the test driver: it starts again at the root.
 slice=3;
 const autoVM=new ContinuationVM({maxSteps:1000});autoVM.evaluate('to main 1 2 + 3 + 4 + "io:auto" await-event swap drop + 5 + 6 +.');
 autoVM.begin(autoVM.words.get('main'));assert.equal(autoVM.run(1),'paused');
 const {artifacts:autoCode,...autoState}=freezeContinuation(autoVM);
 const autoDecl=declaration({snapshot:autoState,artifacts:[...autoCode]});assert(store.append(autoDecl).ok);
 const autoRoot=autoDecl.payload.continuation.continuation_id;
 const limited=await drive(autoRoot,1);assert.equal(limited.status,'budget');assert.equal(limited.dispatched,1);
 const halted=await drive(autoRoot);assert.equal(halted.status,'waiting');assert(halted.dispatched>=1);
 const autoWait=getDecl(store,halted.id),beforeEvent=dispatches;
 assert.equal((await drive(autoRoot)).dispatched,0);assert.equal(dispatches,beforeEvent);
 const returned=deliver(halted.id,{id:autoWait.wait.id,inputDigest:autoWait.descriptor.state.stateDigest,failed:false,kind:'literal',value:42});
 restart();assert(changePacketTemperature(store,{packet_ref:packetRef,temperature:'suspended',transition_id:'auto-cold'}).ok);
 assert.equal((await drive(autoRoot)).status,'deferred');assert.equal(dispatches,beforeEvent);
 assert(changePacketTemperature(store,{packet_ref:packetRef,temperature:'active',transition_id:'auto-warm'}).ok);
 loseReply=true;await assert.rejects(()=>drive(autoRoot),/lost_reply/);assert.equal(dispatches,beforeEvent+1);
 restart();const automatic=await drive(autoRoot);assert.equal(automatic.status,'complete');assert.equal(automatic.receipt.final[0].value,63);
 const afterAutomatic=dispatches;restart();const autoReplay=await drive(autoRoot);assert.equal(autoReplay.status,'complete');assert.equal(autoReplay.dispatched,0);assert.equal(dispatches,afterAutomatic);
 assert.equal(getReturn(store,halted.id).event_id,returned.event_id);
 const automaticSlices=store.listTopic(packetRef).filter(e=>e.event_type==='fixture.inox.handler.result').length-results.length;
 assert.equal(dispatches-manualDispatches,automaticSlices);assert(store.auditCommitments().ok);
 console.log(JSON.stringify({result:59,dispatches:manualDispatches,acceptedSlices:results.length,restarts:3,coldBlocked:true,staleEventRejected:true,conflictingReturnRejected:true,assignmentChangeRejected:true,recoveredWithoutCompute:true,automatic:{result:63,acceptedSlices:automaticSlices,workerDispatches:dispatches-manualDispatches,bounded:true,replayDispatches:autoReplay.dispatched,stoppedWithoutEvent:true,recoveredAfterLostReply:true},audit:true},null,2));
 }
}finally{store?.close();if(!child)rmSync(dir,{recursive:true,force:true});}
