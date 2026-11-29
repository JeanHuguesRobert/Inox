// 2026-11-26: GPT-6.2 under Jean Hugues Noel Robert, Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ["release of unheld Lock and Mutex is a no-op", "to p 0 make.lock >m $m .release drop $m .count out false make.mutex >x $x .release drop $x .entered? out. p", "00"],
 ["recursive acquisition and balanced release", "to p 0 make.lock >m $m .acquire $m same? out $m .count out $m .acquire $m same? out $m .count out $m .release drop $m .count out $m .release drop $m .entered? out $m .owner-id out. p", "1112100"],
 ["initial depth owned by creator", "to p 2 make.lock >m $m .owner-id out $m .count out $m .acquire $m same? out $m .count out $m .release drop $m .release drop $m .release drop $m .entered? out. p", "12130"],
 ["closure resets state and rejects future acquisition", "to p 2 make.lock >m $m .close drop $m .count out $m .owner-id out $m .entered? out try: { $m .acquire drop 0 out } catch: { >e $e /closed = out }; $m .closed? out $m .release drop $m .close drop. p", "00011"],
 ["signal aliases release", "to p 1 make.lock >m $m .signal drop $m .count out $m .entered? out. p", "00"],
 ["FIFO transfer waits for last release and new owner can reenter", "to p 2 make.lock >m { .acquire >mx $mx .owner-id out $mx .count out $mx .acquire drop $mx .count out $mx .release drop $mx .count out $mx .release drop _ } $m 1 partial start-task >a { .acquire >mx $mx .owner-id out $mx .count out $mx .release drop _ } $m 1 partial start-task >b l9-dispatch-next $m .release drop $m .owner-id out $m .count out $m .release drop l9 .join drop $m .entered? out $m .owner-id out $m .count out. p", "11212131000"],
 ["queued acquisitions rejected on closure", "to p 1 make.lock >m { .acquire } $m 1 partial start-task .promise >a l9-dispatch-next $m .close drop l9 .join drop $a .rejected? out $a reject-reason/ object.@ out $m .count out $m .owner-id out. p", "1closed00"],
 ["grant state established before return and reentrant acquire", "to p 0 make.lock >m $m .acquire >lock $lock .count out $lock .owner-id out $lock .acquire $lock same? out $lock .count out $lock .release drop $lock .release drop $lock .count out. p", "11120"]
];
let passed=0;
for(const [name,source,expected] of cases){
 const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd,encoding:'utf8',timeout:15000,env:{...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0'}});
 assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`);
 assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/);
 assert.equal(r.stdout,expected,name); console.log('PASS '+name); passed++;
}
console.log(`L9 Lock: ${passed}/${cases.length}`);
