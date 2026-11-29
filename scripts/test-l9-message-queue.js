// 2026-11-29 — GPT-6.2 under JHR, Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ['Readiness tracks empty/full transitions','to p 1 make.message-queue >q $q .empty? out $q .full? out $q .in >a $q .out >b $a .resolved? out $b .resolved? out false $q .try-put out $a .resolved? out $q .out .resolved? out $q .full? out $q .out >c $q .try-get >r 0 $r array.get out 1 $r array.get out $c .resolved? out $q .in .resolved? out $q .empty? out. p','1001110110101'],
 ['Bounded queue, FIFO, pending producers and reserved slots','to p 1 make.message-queue >q 7 $q .put-promise >a 8 $q .put-promise >b 9 $q .put-promise >c $a .resolved? out $b .resolved? out $c .resolved? out $q .length out $q .get-promise resolve-value/ object.@ out $b .resolved? out $c .resolved? out $q .length out $q .get-promise resolve-value/ object.@ out $c .resolved? out $q .get-promise resolve-value/ object.@ out $q .length out. p','100171018190'],
 ['Waiting consumers receive one message each','to p 2 make.message-queue >q $q .get-promise >a $q .get-promise >b $q .get-promise >c false $q .try-put out $a .resolved? out $a resolve-value/ object.@ out $b .resolved? out 0 $q .put-promise .resolved? out $b resolve-value/ object.@ out _ $q .put-promise .resolved? out $c .resolved? out $c resolve-value/ object.@ nothing? out $q .length out. p','1100101110'],
 ['Void is a real queued value','to p 2 make.message-queue >q _ $q .try-put out $q .length out $q .try-get >r $r array.length out 0 $r array.get out 1 $r array.get nothing? out $q .try-get array.length out. p','112111'],
 ['Close detaches pending producers before callbacks','global: mq/ is: _; to p 1 make.message-queue mq! 7 mq .put-promise drop 8 mq .put-promise >a 9 mq .put-promise >b mq .out >r _ { >reason 10 mq .put-promise .rejected? out 11 mq .try-put out 7 } $a .then >n mq .close drop $a .rejected? out $b .rejected? out $r .rejected? out $n resolve-value/ object.@ out mq .length out mq .empty? out mq .full? out mq .in .rejected? out. p','1011171101'],
 ['Close pending getters, future operations and readiness','to p 1 make.message-queue >q $q .get-promise >a $q .get-promise >b $q .in >r $q .close drop $a .rejected? out $b .rejected? out $r .rejected? out $q .in .rejected? out $q .out .rejected? out $q .get-promise .rejected? out $q .try-get array.length out $q .closed? out. p','11111111'],
 ['Reentrant producer cannot overtake queued producer','global: mq/ is: _; to p 1 make.message-queue mq! 7 mq .put-promise drop 8 mq .put-promise >b 9 mq .put-promise >c { >v 99 mq .try-put out 5 } _ $b .then >n mq .get-promise resolve-value/ object.@ out $b .resolved? out $c .resolved? out mq .get-promise resolve-value/ object.@ out mq .get-promise resolve-value/ object.@ out $n resolve-value/ object.@ out mq .length out. p','07108950'],
 ['Reentrant input notification consumes installed message','global: mq/ is: _; to p 1 make.message-queue mq! { >v mq .try-get >r 0 $r array.get out 1 $r array.get out 3 } _ mq .in .then >n 7 mq .try-put out $n resolve-value/ object.@ out mq .length out mq .in .resolved? out mq .out .resolved? out. p','1713001'],
 ['Child actor can fill pending queue read','global: mq/ is: _; to worker 8 mq .put-promise drop. to p 1 make.message-queue mq! mq .get-promise >a l9-root .spawn( worker/ as-verb definition ) >w $w .resume l9-root .join drop $a .resolved? out $a resolve-value/ object.@ out mq .length out. p','180'],
];
for(const [name,source,expected] of cases){
 const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});
 assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`); assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/); assert.equal(r.stdout,expected,name);console.log('PASS '+name);
}
console.log(`L9 MessageQueue: ${cases.length}/${cases.length}`);
