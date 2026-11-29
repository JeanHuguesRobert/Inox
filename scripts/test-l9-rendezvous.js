// 2026-11-29 — GPT-6.2 under JHR, Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ["Port: pending until consumption, false payload","to begin-async start-task .promise l9-dispatch-next. to p make.port >p { false swap .put } $p 1 partial begin-async >a $a .resolved? out $p .in .resolved? out $p .try-get >r 0 $r array.get out 1 $r array.get out l9-dispatch-next $a .resolved? out $p .in .resolved? out l9 .join drop. p","011010"],
 ["Port: waiting consumer, nonblocking put, readiness rearms","to begin-async start-task .promise l9-dispatch-next. to p make.port >p { .get } $p 1 partial begin-async >a $a .resolved? out $p .out .resolved? out 9 $p .try-put out $a l9 .wait out $p .out .resolved? out 7 $p .try-put out l9 .join drop. p","011900"],
 ["Port: FIFO and unbuffered producers","to begin-async start-task .promise l9-dispatch-next. to p make.port >p { >pp 1 $pp .put } $p 1 partial begin-async >a { >pp 2 $pp .put } $p 1 partial begin-async >b { >pp 3 $pp .put } $p 1 partial begin-async >c $a .resolved? out $b .resolved? out $c .resolved? out $p .get out l9-dispatch-next $a .resolved? out $b .resolved? out $p .get out $p .get out l9-dispatch-next $c .resolved? out l9 .join drop. p","000110231"],
 ["Port: FIFO waiting consumers","to begin-async start-task .promise l9-dispatch-next. to p make.port >p { .get } $p 1 partial begin-async >a { .get } $p 1 partial begin-async >b { .get } $p 1 partial begin-async >c 7 $p .put nothing? out $a l9 .wait out $b .resolved? out 8 $p .try-put out $b l9 .wait out 9 $p .try-put out $c l9 .wait out l9 .join drop. p","1701819"],
 ["Port: void is a payload not absence","to begin-async start-task .promise l9-dispatch-next. to p make.port >p { >pp _ $pp .put } $p 1 partial begin-async >a $p .try-get >r $r array.length out 0 $r array.get out 1 $r array.get nothing? out l9-dispatch-next $a .resolved? out $p .try-get array.length out l9 .join drop. p","21111"],
 ['Generator: fresh try operations fail without throwing','to p make.generator >g 0 $g .try-next >a false $g .try-yield >b 0 $a array.get out 0 $b array.get out $g .get .resolved? out $g .put .resolved? out. p','0000'],
 ["Generator: producer first","to begin-async start-task .promise l9-dispatch-next. to p make.generator >g { >gg false $gg .yield } $g 1 partial begin-async >a $a .resolved? out $g .get .resolved? out 9 $g .try-next >r 0 $r array.get out 1 $r array.get out $a l9 .wait out $g .get .resolved? out l9 .join drop. p","011090"],
 ["Generator: consumer first","to begin-async start-task .promise l9-dispatch-next. to p make.generator >g { >gg 7 $gg .next } $g 1 partial begin-async >a $g .put .resolved? out 9 $g .yield >b $a l9 .wait out $b out $g .put .resolved? out l9 .join drop. p","1970"],
 ["Generator: close pending exchanges and future readiness","to begin-async start-task .promise l9-dispatch-next. to p make.generator >g { >gg 7 $gg .next } $g 1 partial begin-async >a { >gg 8 $gg .next } $g 1 partial begin-async >b $g .get >r $g .close drop l9-dispatch-next $a .rejected? out $b .rejected? out $r .rejected? out $g .get .rejected? out $g .put .rejected? out $g .closed? out { >gg 9 $gg .yield } $g 1 partial begin-async .rejected? out l9 .join drop. p","1111111"],
 ["Reentrant readiness observer claims installed offer","to begin-async start-task .promise l9-dispatch-next. global: rp/ is: _; to p make.port rp! { >value rp .try-get >r 0 $r array.get out 1 $r array.get out 7 } _ rp .in .then >notice { 9 rp .put } begin-async >a $a .resolved? out $notice resolve-value/ object.@ out rp .in .resolved? out l9 .join drop. p","19170"],
 ["Producer completion callback cannot consume same offer","to begin-async start-task .promise l9-dispatch-next. global: rp/ is: _; to p make.port rp! { 4 rp .put } begin-async >a { >ack rp .try-get >r 0 $r array.get out 8 } _ $a .then >n rp .get out $n l9 .wait out l9 .join drop. p","408"],
 ["Child actor may rendezvous with root","to begin-async start-task .promise l9-dispatch-next. global: rp/ is: _; to p make.port rp! { rp .get } begin-async >a { 8 rp .put } start-task drop l9-root .join drop $a .resolved? out $a resolve-value/ object.@ out. p","18"],
];
for(const [name,source,expected] of cases){
 const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});
 assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`); assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/); assert.equal(r.stdout,expected,name); console.log('PASS '+name);
}
console.log(`L9 Rendezvous: ${cases.length}/${cases.length}`);
