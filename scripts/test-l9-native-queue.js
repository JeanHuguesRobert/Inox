// Native blocking operations: no Promise allocation on the Task path.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ['direct typed get/put','to p 1 make.message-queue >q false $q .put out $q .get out _ $q .put nothing? out $q .get nothing? out. p','0011'],
 ['blocking get resumes original caller with its local','global: mq/ is: _; to worker 7 mq .put drop. to inner 40 >x mq .get $x +. to p 1 make.message-queue mq! l9 .spawn( worker/ as-verb definition ) >c $c .resume inner out l9 .join drop. p','47'],
 ['canceled getter cannot swallow a message even before unwind','global: mq/ is: _; to worker mq .get drop "BAD" out. to p 1 make.message-queue mq! l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next $c .cancel 7 mq .try-put out mq .length out l9 .join drop mq .get out mq getters/ object.@ queue.length out. p','1170'],
 ['canceled producer cannot reserve freed slot before unwind','global: mq/ is: _; to worker 8 mq .put drop "BAD" out. to p 1 make.message-queue mq! 7 mq .put drop l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next $c .cancel mq .get out mq .length out l9 .join drop mq putters/ object.@ queue.length out 9 mq .put drop mq .get out. p','7009'],
 ['withdraw unmatched getter on quiescence','to p 1 make.message-queue >q try: { $q .get drop } catch: { >e $e out }; $q getters/ object.@ queue.length out 7 $q .put drop $q .get out. p','wait-no-runnable-task07'],
 ['close wakes blocked native getter','global: mq/ is: _; to worker try: { mq .get drop } catch: { >e $e out };. to p 1 make.message-queue mq! l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next mq .close drop l9 .join drop. p','closed'],
 ['mixed native and detached waiters retain FIFO','global: mq/ is: _; to worker mq .get out. to p 2 make.message-queue mq! mq .get-promise >a l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next 7 mq .put drop 8 mq .put drop $a resolve-value/ object.@ out l9 .join drop. p','78'],
 ['native pending producer reserves slot for itself','global: mq/ is: _; to worker 8 mq .put out. to p 1 make.message-queue mq! 7 mq .put drop l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next mq .get out 9 mq .try-put out mq .get out l9 .join drop. p','7088'],
];
for(const [name,code,want] of cases){const r=spawnSync(process.execPath,['bin/inox.js','-e',code],{cwd,encoding:'utf8',timeout:15000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`);assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/);assert.equal(r.stdout,want,name);console.log('PASS '+name)}
console.log(`L9 native MessageQueue: ${cases.length}/${cases.length}`);
