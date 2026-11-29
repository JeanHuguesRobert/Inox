// Native synchronization: Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ['Nonblocking acquisition consumes only available permit','to p 1 make.semaphore >s $s .try-acquire out $s .try-acquire out $s .count out $s .release drop $s .count out. p','1001'],
 ['Owner cancellation inside critical section runs release and wakes successor','global: lk/ is: _; to p 0 make.lock lk! { lk .acquire drop try: { _ l9 .wait drop } finally: { lk .release drop }; } start-task >a { lk .acquire drop lk .release drop 7 } start-task >b l9-dispatch-next $a .cancel $b l9 .wait out lk .count out lk .owner-id out l9 .join drop. p','700'],
 ['Close after lock reservation revokes ownership','to p 1 make.lock >m { .acquire } $m 1 partial start-task >t l9-dispatch-next $m .release drop $m .close drop try: { $t l9 .wait drop "BAD" out } catch: { >e $e out }; $m .count out $m .owner-id out l9 .join drop. p','closed00'],
 ['Semaphore skips canceled waiter before unwind','to p 0 make.semaphore >s { .acquire drop "BAD" out } $s 1 partial start-task >t l9-dispatch-next $t .cancel $s .release drop $s .count out l9 .join drop $s waiters/ object.@ queue.length out. p','10'],
 ['Semaphore returns granted permit on cancellation before delivery','to p 0 make.semaphore >s { .acquire drop "BAD" out } $s 1 partial start-task >t l9-dispatch-next $s .release drop $s .count out $t .cancel l9 .join drop $s .count out. p','01'],
 ['Semaphore refund passes grant to next live waiter','to p 0 make.semaphore >s { .acquire drop "BAD" out } $s 1 partial start-task >a { .acquire drop 7 } $s 1 partial start-task >b l9-dispatch-next $s .release drop $a .cancel $b l9 .wait out $s .count out l9 .join drop. p','70'],
 ['Mutex canceled queued waiter cannot become owner','to p false make.mutex >m $m .acquire drop { .acquire drop "BAD" out } $m 1 partial start-task >t l9-dispatch-next $t .cancel $m .release drop $m .entered? out $m .owner-id out l9 .join drop. p','00'],
 ['Mutex canceled reserved owner transfers to next waiter','to p false make.mutex >m $m .acquire drop { .acquire drop "BAD" out } $m 1 partial start-task >a { .acquire >m $m .owner-id out $m .release drop 7 } $m 1 partial start-task >b l9-dispatch-next $m .release drop $m .owner-id out $a .cancel $b l9 .wait out $m .owner-id out l9 .join drop. p','2370'],
 ['Lock canceled reserved owner resets depth','to p 1 make.lock >m { .acquire drop "BAD" out } $m 1 partial start-task >t l9-dispatch-next $m .release drop $m .count out $t .cancel l9 .join drop $m .count out $m .owner-id out. p','100'],
 ['Close after reservation rejects acquisition','to p 0 make.semaphore >s { .acquire } $s 1 partial start-task >t l9-dispatch-next $s .release drop $s .close drop try: { $t l9 .wait drop "BAD" out } catch: { >e $e out }; l9 .join drop. p','closed'],
 ['Quiescence removes wait token','to p 0 make.semaphore >s try: { $s .acquire drop } catch: { >e $e out }; $s waiters/ object.@ queue.length out $s .release drop $s .count out. p','wait-no-runnable-task01'],
 ['Native lock owner may use finally around body','global: lk/ is: _; to p 0 make.lock lk! { lk .acquire drop try: { /bad raise } finally: { lk .release drop }; } start-task >t try: { $t l9 .wait drop } catch: { >e $e out }; lk .count out lk .owner-id out l9 .join drop. p','bad00'],
 ['Non-owner cannot release active mutex','to p false make.mutex >m $m .acquire drop { .release drop } $m 1 partial start-task >t try: { $t l9 .wait drop "BAD" out } catch: { >e $e out }; $m .owner-id out $m .release drop l9 .join drop. p','mutex-not-owner1'],
];
for(const [name,code,want] of cases){const r=spawnSync(process.execPath,['bin/inox.js','-e',code],{cwd,encoding:'utf8',timeout:15000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`);assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/);assert.equal(r.stdout,want,name);console.log('PASS '+name)}
console.log(`L9 native synchronization: ${cases.length}/${cases.length}`);
