// Managed generator lifetime, Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ['A readiness observer may await the producer without holding its termination','global: gate/ is: _; to p make.promise gate! { drop gate l9 .wait drop 42 } start-generator >g $g producer-id/ object.@ 1 - l9-task-registry array.get >producer _ { >producer >reason $producer l9 .wait } $producer 1 partial $g .get .then >notice l9-dispatch-next 0 gate .resolve $notice l9 .wait out $g .terminal .value out l9 .join drop. p','4242'],
 ['Multiple waiting consumers receive the same typed terminal error','global: gate/ is: _; to p make.promise gate! { drop gate l9 .wait drop _ raise } start-generator >g { >g try: { 0 $g .next drop "BAD" out } catch: { >e $e nothing? out }; } $g 1 partial start-task >a { >g try: { 0 $g .next drop "BAD" out } catch: { >e $e nothing? out }; } $g 1 partial start-task >b l9-dispatch-next 0 gate .resolve l9 .join drop $g .terminal .failed? out $g .terminal .error nothing? out. p','1111'],
 ['Independent children may outlive owner but managed producer may not','to p { { 42 } start-task >other { >g 7 $g .yield drop "BAD" out } start-generator >g $g } start-task >owner $owner l9 .wait >g l9 .join drop $g .terminal .error out. p','canceled'],
 ['Readiness rejects with the same terminal reason','global: gate/ is: _; to p make.promise gate! { drop gate l9 .wait drop /bad raise } start-generator >g $g .get >a $g .put >b l9-dispatch-next 0 gate .resolve l9 .join drop $a .rejected? out $a reject-reason/ object.@ out $b .rejected? out $b reject-reason/ object.@ out. p','1bad1bad'],
 ['Producer returns and closes waiting consumer','to p { >g 7 $g .yield drop 9 $g .yield drop 42 } start-generator >g 0 $g .next out 0 $g .next out try: { 0 $g .next drop } catch: { >e $e out }; $g .closed? out $g .terminal .value out l9 .join drop. p','79closed142'],
 ['Producer raises original typed reason including false','to p { drop false raise } start-generator >g try: { 0 $g .next drop "BAD" out } catch: { >e $e out }; $g .terminal .failed? out $g .terminal .error out $g .get .rejected? out l9 .join drop. p','0101'],
 ['Close cancels producer before first dispatch','to p { drop "BAD" out } start-generator >g $g .close drop l9 .join drop $g .closed? out $g .terminal .failed? out $g .terminal .error out. p','11canceled'],
 ['Close runs producer scope finalizer','to p { >g try: { 7 $g .yield drop 9 $g .yield drop } finally: { "F" out }; } start-generator >g 0 $g .next out $g .close drop l9 .join drop $g .terminal .error out. p','7Fcanceled'],
 ['Bidirectional exchange inside ordinary function','to p { >g 7 $g .yield >v $v 2 * $g .yield drop } start-generator >g 3 $g .next out 4 $g .next out try: { 0 $g .next drop } catch: { >e $e out }; l9 .join drop. p','76closed'],
 ['Owner scope termination closes its live producer','to p { { >g 7 $g .yield drop "BAD" out } start-generator >g l9-dispatch-next $g } start-task >owner $owner l9 .wait >g l9 .join drop $g .closed? out $g .terminal .error out. p','1canceled'],
 ['Unrelated actor cannot yield on managed generator','to p { >g 7 $g .yield drop } start-generator >g try: { 9 $g .yield drop "BAD" out } catch: { >e $e out }; 0 $g .next out l9 .join drop. p','generator-not-producer7'],
 ['Failure after user cleanup is terminal reason','to p { >g l9 .defer( { /cleanup raise } ) 7 $g .yield drop 42 } start-generator >g 0 $g .next out try: { 0 $g .next drop } catch: { >e $e out }; $g .terminal .error out l9 .join drop. p','7cleanupcleanup'],
];
for(const [name,code,want] of cases){const r=spawnSync(process.execPath,['bin/inox.js','-e',code],{cwd,encoding:'utf8',timeout:15000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`);assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return|missing-method/);assert.equal(r.stdout,want,name);console.log('PASS '+name)}
console.log(`L9 managed generator: ${cases.length}/${cases.length}`);
