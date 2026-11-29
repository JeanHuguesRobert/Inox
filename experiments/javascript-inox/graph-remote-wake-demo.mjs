// GPT-6.2 under the Principal's direction, #41, 2026-11-29.
// Loopback fixture: only local VM state changes, committed result is a COP
// event. No production authority, external side effects or distributed claim.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fork,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,mkdirSync,readdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {ContinuationVM,thawContinuation} from './graph-continuation.js';
import {planGraph,putArtifact} from './graph-cache.js';

const [kernel,mode,dir,fault]=process.argv.slice(2);
if(!kernel)throw Error('usage: node graph-remote-wake-demo.mjs /path/to/cop-kernel/src');
const core=resolve(kernel,'../../cop-core/src');
const load=(path)=>import(pathToFileURL(path).href);
const {resumeContinuationAndSend}=await load(resolve(kernel,'call.js'));
const {validateCopMessage}=await load(resolve(kernel,'validation.js'));
const {postCopMessage}=await load(resolve(kernel,'transport.js'));
const {createSqliteCopEventStore}=await load(resolve(core,'sqlite-cop-event-store.js'));
const {hashPayload}=await load(resolve(core,'cop-event-envelope.js'));
const source='cop://fixture/source/1/inox',target='cop://fixture/wake/1/inox';
const topic='fixture:inox:remote-wake';
const dbPath=d=>join(d,'events.sqlite');
const cachePath=d=>join(d,'cache');
const readCache=d=>{
 const cache=new Map();
 for(const name of readdirSync(cachePath(d)))
  putArtifact(cache,name,readFileSync(join(cachePath(d),name),'utf8'));
 return cache;
};
const reply=(res,status,body)=>{
 res.writeHead(status,{'Content-Type':'application/json'});
 res.end(JSON.stringify(body));
};
if(mode==='receive'){
 const store=createSqliteCopEventStore(dbPath(dir));
 let executions=0;
 const server=createServer(async(req,res)=>{
  try{
   if(req.method!=='POST'||req.url!=='/cop')return reply(res,404,{error:'not found'});
   let raw='';
   for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>65536)throw Error('body limit');}
   const m=JSON.parse(raw);validateCopMessage(m);
   const p=m.payload;
   if(!process.env.INOX_FIXTURE_TOKEN||p.fixtureToken!==process.env.INOX_FIXTURE_TOKEN||
     m.from!==source||m.to!==target||m.intent!=='fixture.inox.wake')
    return reply(res,403,{error:'fixture admission denied'});
   const id=p.resumedContinuationId;
   assert.equal(typeof id,'string');assert.equal(m.metadata.continuation.continuationId,id);
   assert.equal(m.metadata.continuation.isResumption,true);
   const key='fixture:resume:'+id;
   // A fresh COP message_id on retry must not create a second execution.
   // Transport artifacts and ephemeral admission token are not the logical operation.
   const fingerprint=hashPayload({id,state:p.state,from:m.from,to:m.to,intent:m.intent,
    correlation:m.correlation_id,trigger:p.triggeringEvent});
   const prior=store.eventByIdempotency(key);
   if(prior){
    if(prior.payload.fingerprint!==fingerprint)return reply(res,409,{error:'continuation conflict'});
    return reply(res,200,{receipt:prior.event_id,result:prior.payload.result,replayed:true,executions,pid:process.pid});
   }
   const cache=readCache(dir),missing=planGraph(p.state.manifest,p.state.digest,cache);
   assert.ok(Array.isArray(p.artifacts),'expected artifacts');
   const supplied=new Map(p.artifacts);
   assert.equal(supplied.size,p.artifacts.length,'duplicate artifact');
   assert.equal(supplied.size,missing.length,'missing or unexpected artifacts');
   for(const digest of missing)putArtifact(cache,digest,supplied.get(digest));
   // Only immutable verified bytes are persisted ahead of the result transaction.
   for(const digest of missing)writeFileSync(join(cachePath(dir),digest),cache.get(digest),{flag:'wx',flush:true});
   const result=store.transaction(tx=>{
    const existing=tx.eventByIdempotency(key);
    if(existing){
     assert.equal(existing.payload.fingerprint,fingerprint,'continuation conflict');
     return {event:existing,replayed:true};
    }
    const vm=new ContinuationVM();
    vm.evaluate('to filler 1 2 3 4 5 6 7 8 9. to inner 999.');
    thawContinuation(vm,p.state,cache);
    assert.equal(vm.findLocal('b').get('b').value.cell.value,8);
    assert.deepEqual(vm.values(),[100]);
    const restoredIP=vm.IP,restoredSteps=vm.steps;
    executions++;
    assert.equal(vm.run(),'complete');assert.deepEqual(vm.values(),[108]);
    assert.equal(vm.CSP,0);assert.equal(vm.IP,null);
    const appended=tx.append({topic_id:topic,event_type:'fixture.inox.resume.completed',
     actor_ref:target,subject_ref:id,correlation_id:m.correlation_id,idempotency_key:key,
     epistemic_status:'observed',payload:{fingerprint,result:{value:108,restoredIP,restoredSteps,finalSteps:vm.steps}}});
    assert.equal(appended.ok,true,appended.error);assert.equal(appended.duplicate,false);
    if(fault==='before-commit')process.exit(76);
    return {event:appended.event,replayed:false};
   });
   if(!result.ok)return reply(res,400,{error:result.error});
   // Simulate lost response after durable commit, not a reported failure.
   if(fault==='after-commit')process.exit(77);
   const {event,replayed}=result.value;
   reply(res,200,{receipt:event.event_id,result:event.payload.result,replayed,executions,pid:process.pid});
  }catch(e){reply(res,400,{error:e.message});}
 });
 server.listen(0,'127.0.0.1',()=>process.send({port:server.address().port,pid:process.pid}));
 process.on('disconnect',()=>server.close(()=>{store.close();process.exit(0);}));
}else{
 const root=mkdtempSync(join(tmpdir(),'inox-remote-wake-'));
 const src=join(root,'source'),dst=join(root,'target');
 mkdirSync(src);mkdirSync(dst);mkdirSync(cachePath(dst));
 const secret=randomUUID();
 let child;
 const stop=async()=>{
  if(!child)return;
  if(child.exitCode===null&&child.signalCode===null){
   const done=once(child,'exit');child.kill();await done;
  }
  child=null;
 };
 try{
  const frozen=spawnSync(process.execPath,[join(dirname(fileURLToPath(import.meta.url)),'graph-hibernate-demo.mjs'),kernel,'freeze',src],{encoding:'utf8',timeout:10000});
  assert.equal(frozen.status,0,frozen.stderr);
  const before=JSON.parse(frozen.stdout);
  const continuation=JSON.parse(readFileSync(join(src,'continuation.json'),'utf8'));
  const artifacts=[...readCache(src)];
  const start=async fault=>{
   child=fork(fileURLToPath(import.meta.url),[kernel,'receive',dst,fault],{
    env:{...process.env,INOX_FIXTURE_TOKEN:secret},stdio:['ignore','inherit','inherit','ipc']});
   const [ready]=await Promise.race([once(child,'message'),once(child,'exit').then(()=>{throw Error('receiver exited before readiness');})]);
   assert.notEqual(ready.pid,before.pid);
   return ready;
  };
  const send=(ready,code,descriptor=continuation,token=secret)=>resumeContinuationAndSend({
   continuation:descriptor,from:source,baseUrl:'http://127.0.0.1:'+ready.port,
   payload:{artifacts:code,fixtureToken:token}});
  const inspect=()=>{
   const store=createSqliteCopEventStore(dbPath(dst));
   try{return {events:store.listTopic(topic),audit:store.auditCommitments()};}
   finally{store.close();}
  };
  const a=await start('before-commit');
  const refused=await send(a,[]);assert.equal(refused.ok,false);assert.match(refused.error,/missing/);
  const corrupt=artifacts.map(([d,b],i)=>[d,i===0?b+' ':b]);
  const bad=await send(a,corrupt);assert.equal(bad.ok,false);assert.match(bad.error,/hash mismatch/);
  assert.equal(readdirSync(cachePath(dst)).length,0);
  const exitA=once(child,'exit');
  await assert.rejects(()=>send(a,artifacts));
  assert.deepEqual(await exitA,[76,null]);child=null;
  assert.equal(inspect().events.length,0);
  assert.equal(planGraph(continuation.state.manifest,continuation.state.digest,readCache(dst)).length,0);
  const b=await start('after-commit'),exitB=once(child,'exit');
  await assert.rejects(()=>send(b,[]));
  assert.deepEqual(await exitB,[77,null]);child=null;
  const committed=inspect();assert.equal(committed.events.length,1);
  const event=committed.events[0];assert.equal(event.payload.result.value,108);
  const c=await start('normal');
  const retry=await send(c,[]);
  assert.equal(retry.ok,true,retry.error);assert.equal(retry.message.cop_version,'0.2.0');
  assert.equal(retry.response.receipt,event.event_id);assert.equal(retry.response.replayed,true);
  assert.equal(retry.response.executions,0);assert.equal(retry.response.result.value,108);
  const again=await send(c,[]);
  assert.notEqual(again.message.message_id,retry.message.message_id);
  assert.deepEqual(again.response,retry.response);
  const altered=structuredClone(continuation);altered.state.state+=' ';
  const conflict=await send(c,[],altered);assert.equal(conflict.ok,false);assert.equal(conflict.error,'continuation conflict');
  const denied=await send(c,[],continuation,'wrong');assert.equal(denied.ok,false);assert.equal(denied.error,'fixture admission denied');
  const status=message=>postCopMessage({message,baseUrl:'http://127.0.0.1:'+c.port});
  const conflictHttp=await status(conflict.message),deniedHttp=await status(denied.message);
  assert.equal(conflictHttp.status,409);assert.equal(deniedHttp.status,403);
  await stop();
  const final=inspect();assert.equal(final.events.length,1);assert.deepEqual(final.events[0],event);
  assert.equal(final.audit.ok,true);
  console.log(JSON.stringify({sourcePid:before.pid,rollbackPid:a.pid,commitPid:b.pid,replayPid:c.pid,
   continuationId:continuation.continuationId,receipt:event.event_id,protocol:retry.message.cop_version,
   codeBytesCold:artifacts.reduce((n,[,v])=>n+Buffer.byteLength(v),0),codeBytesRetry:0,
   afterRollbackEvents:0,afterCommitEvents:final.events.length,replayExecutions:retry.response.executions,
   result:event.payload.result,commitmentAudit:final.audit.ok,conflictStatus:conflictHttp.status,
   deniedStatus:deniedHttp.status,sourceExitedBeforeWake:true},null,2));
 }finally{await stop();rmSync(root,{recursive:true,force:true});}
}
