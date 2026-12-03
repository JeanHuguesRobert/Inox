// Real coordinator death at transaction/claim boundaries, isolated Linux fixture.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const kernel=process.argv[2];if(!kernel)throw Error('kernel path required');
const demo=fileURLToPath(new URL('./graph-event-cop-demo.mjs',import.meta.url));
const reports=[];
for(const fault of ['before-commit','after-commit','after-settlement']){
 const dir=mkdtempSync(join(tmpdir(),'inox-real-crash-')),start=Date.now();
 try{
  const run=(phase,id='-',clock=start,boundary='-')=>{
   const p=spawnSync(process.execPath,[demo,resolve(kernel),'--crash-fixture',phase,dir,id,String(clock),boundary],{encoding:'utf8',timeout:15000});
   if(boundary!=='-'){
    assert.equal(p.signal,'SIGKILL',p.stderr+p.stdout);assert.match(p.stdout,new RegExp('CRASH '+boundary+' dispatches=1 pid='));
    return Number(p.stdout.match(/CRASH .* pid=(\d+)/)[1]);
   }
   assert.equal(p.status,0,p.stderr+p.stdout);const line=p.stdout.split('\n').find(l=>l.startsWith('FIXTURE_JSON '));assert(line,p.stdout);return JSON.parse(line.slice(13));
  };
  const init=run('init'),root=init.outcome.root,wait=init.outcome.frontier.id;
  assert.equal(init.outcome.frontier.status,'waiting');assert.equal(init.dispatches,1);
  assert.equal(run('drive',root).dispatches,0);
  const returned=run('return',wait);assert(returned.outcome.returned);
  const dead=run('drive',root,start,fault);const state=run('inspect',wait);
  assert.notEqual(state.pid,dead);assert(state.outcome.audit);
  const before=fault==='before-commit',settled=fault==='after-settlement';
  assert.equal(!!state.outcome.receipt,!before);assert.equal(state.outcome.declarations,before?2:3);
  assert.equal(!!state.outcome.claim,!settled);
  if(!settled){const busy=run('drive',root);assert.equal(busy.outcome.status,'busy');assert.equal(busy.dispatches,0);}
  // No real sleeps: expire the dead owner's lease on the same injected clock.
  const recovered=run('drive',root,start+60001);assert.notEqual(recovered.pid,dead);
  assert.equal(recovered.outcome.status,'waiting');assert.equal(recovered.dispatches,before?1:0);
  const second=recovered.outcome.id;assert.notEqual(second,wait);
  if(!before)assert.equal(second,state.outcome.next);
  const committed=run('inspect',wait,start+60001);assert(committed.outcome.receipt);assert.equal(committed.outcome.declarations,3);assert.equal(committed.outcome.claim,null);
  if(!before)assert.equal(committed.outcome.receipt,state.outcome.receipt);
  assert.equal(committed.outcome.completed.filter(x=>x===`continuation:${wait}:execution`).length,1);
  run('return',second,start+60001);const done=run('drive',root,start+60001);
  assert.equal(done.outcome.status,'complete');assert.equal(done.outcome.receipt.final[0].value,59);assert.equal(done.dispatches,1);
  const replay=run('drive',root,start+60001);assert.equal(replay.dispatches,0);assert.equal(replay.outcome.status,'complete');
  assert(run('inspect',second,start+60001).outcome.audit);
  reports.push({fault,deadPid:dead,recoveryPid:recovered.pid,rollback:before,recomputed:recovered.dispatches,result:59,replayDispatches:0,audit:true});
 }finally{rmSync(dir,{recursive:true,force:true});}
}
console.log(JSON.stringify({scenarios:reports},null,2));
