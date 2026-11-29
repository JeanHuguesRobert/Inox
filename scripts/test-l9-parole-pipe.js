// 2026-11-27 — GPT-6.2 under JHR, Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ["sequential submissions and idle state", "to p make.parole-template >t { 2 * } $t .map drop $t .pipe >q 7 $q .start >a 9 $q .start >b $a l9 .wait .value out $b l9 .wait .value out $q .active? out $q .pending-count out l9 .join drop. p", "141800"],
 ["pending input waits for previous completion", "global: saved/ is: _; to p make.parole-template >t { >next >v $v out if: ( $v 1 = ) then: { $next saved! } else: { $v $next .resolve drop }; } $t .may drop $t .pipe >q 1 $q .start >a 2 $q .start >b 3 $q .start >c l9-dispatch-next $q .pending-count out $b .done? out 7 saved .resolve drop $a l9 .wait .value >av $b l9 .wait .value >bv $c l9 .wait .value >cv $av out $bv out $cv out $q .pending-count out l9 .join drop. p", "120237230"],
 ["failed run does not stop queued runs", "global: saved/ is: _; to p make.parole-template >t { >next >v if: ( $v 1 = ) then: { $next saved! } else: { $v $next .resolve drop }; } $t .may drop $t .pipe >q 1 $q .start >a 2 $q .start >b l9-dispatch-next false saved .reject drop $a l9 .wait >event $event .failed? out $event .error out $b l9 .wait .value out $q .active? out l9 .join drop. p", "1020"],
 ["reentrant submission stays behind already queued input", "global: saved/ is: _; global: pq/ is: _; to p make.parole-template >t { >next >v $v out if: ( $v 1 = ) then: { $next saved! } else: { $v $next .resolve drop }; } $t .may drop $t .pipe pq! 1 pq .start >a 2 pq .start >b { >event \"R\" out 3 pq .start drop _ } _ $a .then drop l9-dispatch-next 7 saved .resolve drop l9 .join drop $b .result .value out pq .pending-count out. p", "12R320"],
 ["100 queued synchronous completions preserve order", "global: saved/ is: _; global: sum/ is: 0; to p make.parole-template >t { >next >v if: ( $v 0 = ) then: { $next saved! } else: { sum $v + sum! $v $next .resolve drop }; } $t .may drop $t .pipe >q 0 $q .start drop from: 1 to: 99 do: { ii $q .start drop }; 100 $q .start >last l9-dispatch-next $q .pending-count out 0 saved .resolve drop $last l9 .wait .value out sum out $q .pending-count out l9 .join drop. p", "10010050500"],
 ["throwing result observer does not stall subsequent input", "global: saved/ is: _; to p make.parole-template >t { >next >v if: ( $v 1 = ) then: { $next saved! } else: { $v $next .resolve drop }; } $t .may drop $t .pipe >q 1 $q .start >a 2 $q .start >b 3 $q .start >c { drop /observer-failure raise } _ $b .then >notice l9-dispatch-next 7 saved .resolve drop $a l9 .wait .value out $b l9 .wait .value out $c l9 .wait .value out $q .active? out try: { $notice l9 .wait drop } catch: { >e $e out }; l9 .join drop. p", "7230observer-failure"],
 ["typed multiple values survive queue", "to p make.parole-template >t { >next >event $event $next .settle drop } $t .will drop $t .pipe >q array[] >xs $xs 7 array.push $xs 9 array.push false _ $xs make.outcome $q .start-event l9 .wait .values >v 0 $v array.get out 1 $v array.get out l9 .join drop. p", "79"],
 ["queued invocation captures current template steps", "global: saved/ is: _; to p make.parole-template >t { >next >v if: ( $v 1 = ) then: { $next saved! } else: { $v $next .resolve drop }; } $t .may drop $t .pipe >q 1 $q .start >a 2 $q .start >b { 10 * } $t .map drop 3 $q .start >c l9-dispatch-next 7 saved .resolve drop $a l9 .wait .value out \",\" out $b l9 .wait .value out \",\" out $c l9 .wait .value out l9 .join drop. p", "7,2,30"],
 ["another actor may complete an active run", "global: saved/ is: _; to p make.parole-template >t { >next >v if: ( $v 1 = ) then: { $next saved! } else: { $v $next .resolve drop }; } $t .may drop $t .pipe >q 1 $q .start >a 2 $q .start >b l9-dispatch-next { 9 saved .resolve drop } start-task drop $a l9 .wait .value out $b l9 .wait .value out $q .active? out l9 .join drop. p", "920"]
];
for(const [name,source,expected] of cases){
 const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});
 assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`);
 assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/);
 assert.equal(r.stdout,expected,name);console.log('PASS '+name);
}
console.log(`L9 Parole pipe: ${cases.length}/${cases.length}`);
