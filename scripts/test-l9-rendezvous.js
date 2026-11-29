// 2026-11-29 — GPT-6.2 under JHR, Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ['Port: pending until consumption, false payload','to p make.port >p false $p .put >a $a .resolved? out $p .in .resolved? out $p .try-get >r 0 $r array.get out 1 $r array.get out $a .resolved? out $p .in .resolved? out. p','011010'],
 ['Port: waiting consumer, nonblocking put, readiness rearms','to p make.port >p $p .get >a $a .resolved? out $p .out .resolved? out 9 $p .try-put out $a resolve-value/ object.@ out $p .out .resolved? out 7 $p .try-put out. p','011900'],
 ['Port: FIFO and unbuffered producers','to p make.port >p 1 $p .put >a 2 $p .put >b 3 $p .put >c $a .resolved? out $b .resolved? out $c .resolved? out $p .get resolve-value/ object.@ out $a .resolved? out $b .resolved? out $p .get resolve-value/ object.@ out $p .get resolve-value/ object.@ out $c .resolved? out. p','000110231'],
 ['Port: FIFO waiting consumers','to p make.port >p $p .get >a $p .get >b $p .get >c 7 $p .put .resolved? out $a resolve-value/ object.@ out $b .resolved? out 8 $p .try-put out $b resolve-value/ object.@ out 9 $p .try-put out $c resolve-value/ object.@ out. p','1701819'],
 ['Port: void is a payload not absence','to p make.port >p _ $p .put >a $p .try-get >r $r array.length out 0 $r array.get out 1 $r array.get nothing? out $a .resolved? out $p .try-get array.length out. p','21111'],
 ['Generator: fresh try operations fail without throwing','to p make.generator >g 0 $g .try-next >a false $g .try-yield >b 0 $a array.get out 0 $b array.get out $g .get .resolved? out $g .put .resolved? out. p','0000'],
 ['Generator: producer first','to p make.generator >g false $g .yield >a $a .resolved? out $g .get .resolved? out 9 $g .try-next >r 0 $r array.get out 1 $r array.get out $a resolve-value/ object.@ out $g .get .resolved? out. p','011090'],
 ['Generator: consumer first','to p make.generator >g 7 $g .next >a $g .put .resolved? out 9 $g .yield >b $a resolve-value/ object.@ out $b resolve-value/ object.@ out $g .put .resolved? out. p','1970'],
 ['Generator: close pending exchanges and future readiness','to p make.generator >g 7 $g .next >a 8 $g .next >b $g .get >r $g .close drop $a .rejected? out $b .rejected? out $r .rejected? out $g .get .rejected? out $g .put .rejected? out $g .closed? out 9 $g .yield .rejected? out. p','1111111'],
 ['Reentrant readiness observer claims installed offer','global: rp/ is: _; to p make.port rp! { >value rp .try-get >r 0 $r array.get out 1 $r array.get out 7 } _ rp .in .then >notice 9 rp .put >a $a .resolved? out $notice resolve-value/ object.@ out rp .in .resolved? out. p','19170'],
 ['Reentrant producer notification cannot consume the same offer','global: rp/ is: _; to p make.port rp! 4 rp .put >a { >ack rp .try-get >r 0 $r array.get out 8 } _ $a .then >n rp .get resolve-value/ object.@ out $n resolve-value/ object.@ out. p','048'],
 ['Child actor may rendezvous with root','global: rp/ is: _; to worker 8 rp .put drop. to p make.port rp! rp .get >a l9-root .spawn( worker/ as-verb definition ) >w $w .resume l9-root .join drop $a .resolved? out $a resolve-value/ object.@ out. p','18'],
];
for(const [name,source,expected] of cases){
 const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});
 assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`); assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/); assert.equal(r.stdout,expected,name); console.log('PASS '+name);
}
console.log(`L9 Rendezvous: ${cases.length}/${cases.length}`);
