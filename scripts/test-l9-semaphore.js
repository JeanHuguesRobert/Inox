// 2026-11-24: GPT-6 coding agent under Jean Hugues Noel Robert. Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ["initial count and acquisition", "2 make.semaphore >s $s .count out $s .acquire $s same? out $s .count out", "211"],
 ["FIFO", "0 make.semaphore >s { .acquire drop 1 } $s 1 partial start-task >a { .acquire drop 2 } $s 1 partial start-task >b l9-dispatch-next $s .release drop $a l9 .wait out $b .done? out $s .signal drop $b l9 .wait out $s .count out l9 .join drop", "1020"],
 ["accumulation", "0 make.semaphore >s $s .release drop $s .release drop $s .count out $s .acquire drop $s .count out", "21"],
 ["closure", "0 make.semaphore >s { .acquire } $s 1 partial start-task .promise >a { .acquire } $s 1 partial start-task .promise >b l9-dispatch-next $s .close drop l9 .join drop $a .rejected? out $b .rejected? out $s .closed? out try: { $s .acquire drop 0 out } catch: { >e 1 out }; $s .close drop $s .release drop $s .count out", "11110"],
 ["generic then and release", "0 make.semaphore >s { .acquire } $s 1 partial start-task >t { .count } _ $t .then >p l9-dispatch-next $s .release drop $p l9 .wait out l9 .join drop", "0"],
 ["release in completion callback preserves FIFO", "0 make.semaphore >s { .acquire } $s 1 partial start-task >t { >owner $owner .release drop 7 } _ $t .then >p { .acquire } $s 1 partial start-task >b l9-dispatch-next $s .release drop $p l9 .wait out $b l9 .wait drop $s .count out l9 .join drop", "70"],
 ["close in completion callback rejects second waiter", "0 make.semaphore >s { .acquire } $s 1 partial start-task >t { >owner $owner .close drop 7 } _ $t .then >p { .acquire } $s 1 partial start-task .promise >b l9-dispatch-next $s .release drop $p l9 .wait out l9 .join drop $b .rejected? out $s .closed? out", "711"],
 ["close callback sees closed state", "0 make.semaphore >s { .acquire } $s 1 partial start-task >t _ { >reason $reason /closed = } $t .then >p l9-dispatch-next $s .close drop $p l9 .wait out l9 .join drop", "1"]
];
for(const [name,body,expected] of cases){
 const r=spawnSync(process.execPath,['bin/inox.js','-e',`to probe ${body}. probe`],{cwd,encoding:'utf8',timeout:10000,env:{...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0'}});
 assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`); assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/); assert.equal(r.stdout,expected,name);
}
console.log(`L9 Semaphore: ${cases.length}/${cases.length}`);
