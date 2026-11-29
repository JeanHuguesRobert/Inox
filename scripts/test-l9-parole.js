// 2026-11-26 — GPT-6.2 under JHR, Inox #42.
// One-shot step chains, explicit continuation and local Whisper adapter.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ["will and may compose", "to p make.parole-template >p { >next >event 7 $next .resolve drop } $p .will drop { >next >v $v 2 * $next .resolve drop } $p .may drop 0 $p .call .value out. p", "14"],
 ["deferred input starts first step only when resolved", "to p make.parole-template >p { >next >v \"W\" out $v 1 + $next .resolve drop } $p .may drop $p .instantiate >a l9-dispatch-next $a .task .done? out 7 $a .resolve drop $a .task l9 .wait .value out l9 .join drop. p", "0W8"],
 ["returning a value does not advance explicit continuation", "global: saved/ is: _; to p data-depth >before make.parole-template >p { >next >event $next saved! 123 } $p .will drop { >next >event \"BAD\" out } $p .will drop 0 $p .start >a l9-dispatch-next $a .done? out $a .cancel l9 .join drop data-depth $before - out saved outcome-waiters/ object.@ queue.length out. p", "000"],
 ["saved continuation settles later exactly once", "global: saved/ is: _; to p make.parole-template >p { >next >event $next saved! } $p .will drop { >next >v \"M\" out $v 2 * $next .resolve drop } $p .may drop 0 $p .start >a l9-dispatch-next $a .done? out 7 saved .resolve drop 9 saved .resolve drop $a l9 .wait .value out l9 .join drop. p", "0M14"],
 ["may skips error and will recovers", "to p make.parole-template >p { >next >v \"BAD\" out } $p .may drop { >next >event $event .error out 42 $next .resolve drop } $p .will drop true /bad array[] make.outcome $p .run .value out. p", "bad42"],
 ["step exception reaches recovery", "to p make.parole-template >p { >next >event /bad raise } $p .will drop { >next >event $event .error out 17 $next .resolve drop } $p .will drop 0 $p .call .value out. p", "bad17"],
 ["then observes task termination and transforms outcome", "to p make.parole-template >p { 2 * } $p .map drop $p .instantiate >a { .value 1 + } _ $a .task .then >q $q .resolved? out 7 $a .resolve drop $q l9 .wait out l9 .join drop. p", "015"],
 ["whisper adopts pending promise as callback boundary", "to p make.promise >source $source parole-whisper >p $p .settled? out 7 $source .resolve $p .settled? out $p .value 2 * out. p", "0114"],
 ["whisper preserves typed rejection", "to p make.boxon >b $b parole-whisper >p false $b .reject drop $p .outcome .failed? out $p .outcome .error out. p", "10"],
 ["whisper preserves an existing parole", "to p make.parole >p $p parole-whisper >q 8 $p .resolve drop $q .value out. p", "8"],
 ["empty completion is typed outcome", "to p make.parole-template >p { >next >event $event .values array.length out $next .complete drop } $p .will drop false _ array[] make.outcome $p .run .values array.length out. p", "00"],
 ["late callback observes settled input", "to p make.parole >p 9 $p .resolve drop { >ctx >event $event .value out } $p .on drop. p", "9"],
 ["200 explicit continuation steps keep constant depth", "global: fd/ is: _; global: ld/ is: _; to p make.parole-template >p from: 1 to: 200 do: { { >next >v control-depth >d if: ( $v 0 = ) then: { $d fd! }; $d ld! $v 1 + $next .resolve drop } $p .may drop }; 0 $p .call .value out fd ld = out. p", "2001"],
 ["continuation settled by another actor", "global: pp/ is: _; to p make.parole-template >p { >next >v $next pp! } $p .may drop { 2 * } $p .map drop 0 $p .start >a l9-dispatch-next { 7 pp .resolve drop } start-task drop $a l9 .wait .value out l9 .join drop. p", "14"]
];
let passed=0;
for(const [name,source,expected] of cases){
 const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});
 assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`);
 assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/);
 assert.equal(r.stdout,expected,name); console.log('PASS '+name); passed++;
}
console.log(`L9 Parole: ${passed}/${cases.length}`);
