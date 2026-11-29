// Native actor rendezvous, Inox #42, 2026-11-29.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ['Port producer first, typed payload','global: pp/ is: _; to worker false pp .put nothing? out. to p make.port pp! l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next pp .get out l9 .join drop. p','01'],
 ['Port consumer first, void payload','global: pp/ is: _; to worker pp .get nothing? out. to p make.port pp! l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next _ pp .put nothing? out l9 .join drop. p','11'],
 ['canceled consumer does not claim put before unwind','global: pp/ is: _; to worker pp .get drop "BAD" out. to p make.port pp! l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next $c .cancel 7 pp .try-put out pp .out .resolved? out l9 .join drop. p','00'],
 ['canceled producer does not deliver before unwind','global: pp/ is: _; to worker 7 pp .put drop "BAD" out. to p make.port pp! l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next $c .cancel 0 pp .try-get array.get out pp .in .resolved? out l9 .join drop. p','00'],
 ['quiescence withdraws offer','to p make.port >pp try: { 7 $pp .put drop } catch: { >e $e out }; $pp .in .resolved? out 0 $pp .try-get array.get out. p','wait-no-runnable-task00'],
 ['Generator producer resumes inside ordinary function','global: gg/ is: _; to inner 40 >x 7 gg .yield $x +. to worker inner gg .yield drop. to p make.generator gg! l9 .spawn( worker/ as-verb definition ) >c $c .resume 2 gg .next out 3 gg .next out l9 .join drop. p','742'],
 ['Generator close rejects suspended operation','global: gg/ is: _; to worker try: { 7 gg .next drop } catch: { >e $e out };. to p make.generator gg! l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next gg .close drop l9 .join drop. p','closed'],
 ['Generator canceled producer is not a peer','global: gg/ is: _; to worker 7 gg .yield drop "BAD" out. to p make.generator gg! l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next $c .cancel 8 gg .try-next >r 0 $r array.get out gg .get .resolved? out l9 .join drop. p','00'],
 ["generic Task and direct Port producers share FIFO","global: pp/ is: _; to worker 8 pp .put drop. to p make.port pp! { 7 pp .put } start-task .promise >a l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next pp .get out $a l9 .wait drop $a .resolved? out pp .get out l9 .join drop. p","718"],
 ['readiness callback claims native offer before wait','global: pp/ is: _; to p make.port pp! { >v pp .try-get >r 1 $r array.get out 9 } _ pp .in .then drop 7 pp .put nothing? out. p','71'],
 ['readiness callback yields; cancel before peer claim','global: pp/ is: _; to worker 7 pp .put drop "BAD" out. to p make.port pp! { >v l9-dispatch-next _ } _ pp .in .then drop l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next $c .cancel 0 pp .try-get array.get out l9 .join drop pp .in .resolved? out. p','00'],
 ['nested readiness wait must not hide outer offer from cancellation','global: pp/ is: _; global: pending/ is: _; to worker 7 pp .put drop "BAD" out. to p make.port pp! make.promise pending! { >v pending l9 .wait drop _ } _ pp .in .then drop l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next $c .cancel 0 pp .try-get array.get out l9 .join drop pp .in .resolved? out. p','00'],
 ["canceled head does not hide later FIFO offer","global: pp/ is: _; to worker 7 pp .put drop \"BAD\" out. to p make.port pp! l9 .spawn( worker/ as-verb definition ) >c $c .resume l9-dispatch-next { 8 pp .put } start-task .promise >a l9-dispatch-next $c .cancel pp .in resolve-value/ object.@ out pp .get out $a l9 .wait drop $a .resolved? out l9 .join drop. p","881"],
];
for(const [name,code,want] of cases){const r=spawnSync(process.execPath,['bin/inox.js','-e',code],{cwd,encoding:'utf8',timeout:15000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`);assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/);assert.equal(r.stdout,want,name);console.log('PASS '+name)}
console.log(`L9 native rendezvous: ${cases.length}/${cases.length}`);
