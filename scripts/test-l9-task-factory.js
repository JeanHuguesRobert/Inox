// Generic async composition, Inox #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ['Cancel one observer preserves other waiter and callback','to p make.promise >a { l9 .wait } $a 1 partial start-task >t { l9 .wait } $a 1 partial start-task >u { 1 + } _ $a .then >n l9-dispatch-next $a handlers/ object.@ stack.length out $t .cancel l9-dispatch-next $a handlers/ object.@ stack.length out 7 $a .resolve $u l9 .wait out $n l9 .wait out l9 .join drop $a handlers/ object.@ stack.length out. p','32780'],
 ['Quiescent wait unsubscribes from unresolved Promise','to p make.promise >a try: { $a l9 .wait drop } catch: { >e $e out }; $a handlers/ object.@ stack.length out. p','wait-no-runnable-task0'],
 ['Cancel removes pending Promise observer without settling source','to p make.promise >a { l9 .wait } $a 1 partial start-task >t l9-dispatch-next $a handlers/ object.@ stack.length out $t .cancel l9 .join drop $a handlers/ object.@ stack.length out $a .resolved? out $a .rejected? out. p','1000'],
 ['Completion notification survives cancellation before dispatch','to p { 7 } start-task >t { 1 + } _ $t .then >n l9-dispatch-next l9 .cancel l9 .join drop $n .resolved? out $n resolve-value/ object.@ out. p','18'],
 ['Waiting on settled Promise does not execute unrelated suspended callback','global: gate/ is: _; global: hits/ is: 0; to p make.promise gate! { 7 } start-task >t { >v hits ++ hits! gate l9 .wait drop $v } _ $t .then >n l9-dispatch-next $t .promise l9 .wait out hits out 9 gate .resolve $n l9 .wait out hits out l9 .join drop. p','7071'],
 ['No result becomes void','to p { 7 drop } start-task l9 .wait nothing? out. p','1'],
 ['Multiple results preserved in stack-pop order','to p { 7 8 } start-task l9 .wait >a $a array.length out 0 $a array.get out 1 $a array.get out. p','287'],
 ['Completion callback can suspend in a live actor','global: pp/ is: _; to p make.promise pp! { 6 } start-task >t { >v pp l9 .wait $v + } _ $t .then >n l9-dispatch-next $t .done? out l9-dispatch-next $n .resolved? out 7 pp .resolve $n l9 .wait out l9 .join drop. p','1013'],
 ['Promise created after completion has correct settled result','to p { 42 } start-task >t $t l9 .wait drop $t .promise >a $a .resolved? out $a resolve-value/ object.@ out. p','142'],
 ['Generic task cancellation withdraws pending queue request','to p 1 make.message-queue >q { .get } $q 1 partial start-task >t $t .promise >a l9-dispatch-next $t .cancel 7 $q .try-put out $q .get out l9 .join drop $a .rejected? out. p','171'],
 ['Reentrant Promise registration does not replay original handler','global: pp/ is: _; global: once/ is: false; to p make.promise pp! { >v "A" out if: once not then: { true once! { >w "B" out $w } _ pp .then drop }; $v } _ pp .then >n 7 pp .resolve $n resolve-value/ object.@ out pp handlers/ object.@ stack.length out. p','AB70'],
 ['Task runs arbitrary block and returns typed result','to p { 42 } start-task >t $t .done? out $t l9 .wait out $t .done? out. p','0421'],
 ['Explicit captures cross actor boundary','to p 7 >v { 2 * } $v 1 partial start-task l9 .wait out. p','14'],
 ['Promise created lazily and shared','to p { false } start-task >t $t promise/ object.@ nothing? out $t .promise >a $t .promise >b $a $b same? out $a .resolved? out $t l9 .wait out $b .resolved? out $b resolve-value/ object.@ out. p','110010'],
 ['Task completion observed after failure','to p { _ raise } start-task >t $t .promise >a try: { $t l9 .wait drop } catch: { >e $e nothing? out }; $a .rejected? out $a reject-reason/ object.@ nothing? out. p','111'],
 ['Thenable observes completion','to p { 6 } start-task >t { 7 * } _ $t .then >a $a l9 .wait out. p','42'],
 ['Generic start-task canceled before start','to p { "BAD" out 42 } start-task >t $t .promise >a $t .cancel try: { $t l9 .wait drop } catch: { >e $e out }; $a .rejected? out $t body/ object.@ nothing? out. p','canceled11'],
 ['Generic Promise factory','to p { 42 } start-task .promise l9 .wait out. p','42'],
];
for(const [name,code,want] of cases){const r=spawnSync(process.execPath,['bin/inox.js','-e',code],{cwd,encoding:'utf8',timeout:15000,env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});assert.equal(r.status,0,`${name}: ${r.stdout} ${r.stderr}`);assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-verb|Assert failure|Invalid return/);assert.equal(r.stdout,want,name);console.log('PASS '+name)}
console.log(`L9 generic start-task factory: ${cases.length}/${cases.length}`);
