// 2026-11-24: GPT-6 under Jean Hugues Noel Robert, Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ["free acquisition and recursive rejection", "to p false make.mutex >m $m .acquire $m same? out $m .owner-id out try: { $m .acquire drop 0 out } catch: { >e $e /mutex-already-entered = out }; $m .release drop $m .entered? out $m .owner-id out. p", "11100"],
 ["initially entered FIFO", "to p true make.mutex >m { .acquire >mx 1 out $mx .release drop _ } $m 1 partial start-task >a { .acquire >mx 2 out $mx .release drop _ } $m 1 partial start-task >b l9-dispatch-next $m .release drop l9 .join drop $m .entered? out. p", "120"],
 ["closed rejection", "to p true make.mutex >m { .acquire } $m 1 partial start-task .promise >a l9-dispatch-next $m .close drop l9 .join drop $a .rejected? out try: { $m .acquire drop 0 out } catch: { >e $e /closed = out }; $m .closed? out $m .owner-id out $m .close drop $m .release drop. p", "1110"],
 ["actual actor FIFO ownership", "to p false make.mutex >m $m .acquire drop { .acquire >mx $mx .owner-id out try: { $mx .acquire drop 0 out } catch: { >e $e /mutex-already-entered = out }; $mx .release drop _ } $m 1 partial start-task >a { .acquire >mx $mx .owner-id out $mx .release drop _ } $m 1 partial start-task >b l9-dispatch-next $m .owner-id out $m .release drop l9 .join drop $m .entered? out $m .owner-id out. p", "121300"]
];
for(const [name,source,expected] of cases){const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd,encoding:'utf8',timeout:10000,env:{...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0'}});assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`);assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/);assert.equal(r.stdout,expected,name);}
console.log(`L9 Mutex: ${cases.length}/${cases.length}`);
