import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../..',import.meta.url));
function probe(source,body,expected){
 const script=`const write=process.stdout.write.bind(process.stdout);process.stdout.write=()=>true;
 const {inox}=await import('./builds/inox.js');process.stdout.write=write;
 const {createCompiledHostRunner}=await import('./experiments/javascript-inox/host-vm.mjs');
 const I=inox(),f=I.fun,runner=createCompiledHostRunner(I);
 try{${body.replaceAll('SOURCE',JSON.stringify(source))}}finally{runner.close();}`;
 const r=spawnSync(process.execPath,['--input-type=module','-e',script],{cwd,encoding:'utf8',timeout:15000,
 env:{...process.env,INOX_WITH_L9:'1',INOX_L9:'0',INOX_FULL:'0'}});
 assert.equal(r.status,0,r.stdout+' '+r.stderr);assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|Assert failure/);
 assert.equal(r.stdout.trim(),expected);
}
test('full compiled runtime parks twice inside a nested ordinary function',()=>{
 probe('to inner 7 >x 10 host-timer drop host-await-event drop drop drop 10 host-timer drop host-await-event drop drop drop $x. to outer 100 >y inner $y +.','let tick=false;setImmediate(()=>tick=true);await runner.run(SOURCE,"outer");console.log(f.pop_integer(),tick,runner.events.pendingCount);','107 true 0');
});
test('host message wakes full runtime, preserves typed false and zero',()=>{
 probe('to entry host-await-event.','const id=runner.events.register();setImmediate(()=>runner.events.reject(id,false));await runner.run(SOURCE,"entry");console.log(f.pop_boolean(),f.pop_boolean(),f.pop_integer());','0 1 1');
});
test('native Task wait token receives timer completion inside same compiled actor',()=>{
 probe('to entry l9 .id false make.task-wait >token 10 host-timer >id host-await-event >v >failed >received $received $id = out $v $token .resolve $token l9 .wait-on nothing? out.','await runner.run(SOURCE,"entry");','11');
});
test('quiescence returns zero id, and cancellation removes long timer',()=>{
 probe('to entry 60000 host-timer host-cancel-event host-await-event >v >failed >id $id $failed $v nothing?.','await runner.run(SOURCE,"entry");console.log(f.pop_boolean(),f.pop_boolean(),f.pop_integer(),f.pop_boolean(),runner.events.pendingCount);','1 0 0 1 0');
});
test('host event wakes a genuinely suspended child Task through its native wait token',()=>{
 probe('global: waiting-token/ is: _; to entry { l9 .id false make.task-wait dup waiting-token! l9 .wait-on 5 + } start-task >child l9-dispatch-next $child .done? out host-await-event >v >failed >id $v waiting-token .resolve $child l9 .wait out l9 .join drop.','const id=runner.events.register();setTimeout(()=>runner.events.resolve(id,37),20);await runner.run(SOURCE,"entry");','042');
});
test('nonblocking poll drains events already queued before compiled execution',()=>{
 probe('to entry host-poll-event.','const id=runner.events.register();runner.events.resolve(id,0);await runner.run(SOURCE,"entry");console.log(f.pop_integer(),f.pop_boolean(),f.pop_integer());','0 0 1');
});
test('VM parks in child actor while parent is suspended in ordinary Task.wait',()=>{
 probe('to entry { 10 host-timer drop host-await-event drop drop drop 42 } start-task >child $child l9 .wait out l9 .join drop.','await runner.run(SOURCE,"entry");','42');
});
test('cancel withdraws a queued event already buffered by the host adapter',()=>{
 probe('to entry host-poll-event drop drop drop 2 host-cancel-event out host-await-event >v >failed >id $id out $v nothing? out.','const a=runner.events.register(),b=runner.events.register();runner.events.resolve(a,7);runner.events.resolve(b,9);await runner.run(SOURCE,"entry");','101');
});
test('scheduler sleep parks root and returns to nested ordinary function',()=>{
 probe('to inner 7 >x 20 l9 .sleep $x. to entry 100 inner +.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(f.pop_integer(),runner.events.pendingCount);','107 0');
});
test('sleep only suspends calling Task; sibling can run before timer',()=>{
 probe('to entry { "A" out 30 l9 .sleep "C" out 42 } start-task >a { "B" out } start-task drop $a l9 .wait out l9 .join drop.','await runner.run(SOURCE,"entry",{scheduler:true});','ABC42');
});
test('join waits for timer even when every actor is suspended',()=>{
 probe('to entry { 10 l9 .sleep 7 out } start-task drop l9 .join drop 9 out.','await runner.run(SOURCE,"entry",{scheduler:true});','79');
});
test('canceling sleeper disarms long timer and runs cleanup',()=>{
 probe('to entry { try: { 60000 l9 .sleep "BAD" out } finally: { "F" out }; } start-task >a l9-dispatch-next $a .cancel l9 .join drop $a .canceled? out l9-host-waits queue.length out.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(runner.events.pendingCount);','F100');
});
test('scheduler resolves external typed event via native wait token',()=>{
 probe('to entry 1 l9-host-wait out.','const id=runner.events.register();setTimeout(()=>runner.events.resolve(id,42),20);await runner.run(SOURCE,"entry",{scheduler:true});','42');
});
test('early host event survives unrelated scheduler turns before claim',()=>{
 probe('to entry { 7 } start-task >a $a l9 .wait drop 1 l9-host-wait out l9 .join drop.','const id=runner.events.register();runner.events.resolve(id,42);await runner.run(SOURCE,"entry",{scheduler:true});','42');
});
test('duplicate active event wait is rejected without stealing original claim',()=>{
 probe('to entry { 1 l9-host-wait } start-task >a l9-dispatch-next try: { 1 l9-host-wait drop "BAD" out } catch: { >e $e out }; $a l9 .wait out l9 .join drop.','const id=runner.events.register();setTimeout(()=>runner.events.resolve(id,42),100);await runner.run(SOURCE,"entry",{scheduler:true});','host-event-unavailable42');
});
test('unclaimed pending external source does not hide genuine deadlock',()=>{
 probe('to entry try: { _ l9 .wait drop "BAD" out } catch: { >e $e out };.','runner.events.register();await runner.run(SOURCE,"entry",{scheduler:true});','wait-no-runnable-task');
});
test('standalone timeout is a generic Task and Promise observer',()=>{
 probe('to entry 10 start-timeout >t $t .promise l9 .wait nothing? out $t .done? out l9 .join drop.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(runner.events.pendingCount);','110');
});
test('cancel timeout before dispatch disarms already registered deadline',()=>{
 probe('to entry 60000 start-timeout >t $t .cancel l9 .join drop $t .canceled? out.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(runner.events.pendingCount);','10');
});
test('scoped timeout raises in calling actor and runs its finally',()=>{
 probe('to entry try: { 10 { try: { 60000 l9 .sleep "BAD" out } finally: { "F" out }; } with-timeout } catch: { >e $e out }; l9 .join drop l9-host-waits queue.length out.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(runner.events.pendingCount);','Ftimeout00');
});
test('early success disarms watchdog without altering result vector',()=>{
 probe('to entry 60000 { 7 9 } with-timeout out out l9 .join drop.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(runner.events.pendingCount);','970');
});
test('early exception keeps original typed reason and disarms watchdog',()=>{
 probe('to entry try: { 60000 { false raise } with-timeout } catch: { >e $e false = out }; l9 .join drop.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(runner.events.pendingCount);','10');
});
test('invalid timeout rejected without creating a host event',()=>{
 probe('to entry try: { -1 l9 .sleep } catch: { >e $e out }; try: { "bad" { 7 } with-timeout drop } catch: { >e $e out };.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(runner.events.pendingCount);','invalid-timeoutinvalid-timeout0');
});
test('cancel last claimed source externally wakes VM despite unrelated pending source',()=>{
 probe('to entry try: { 1 l9-host-wait drop "BAD" out } catch: { >e $e out };.','const a=runner.events.register(),b=runner.events.register();setTimeout(()=>runner.events.cancel(a),20);await runner.run(SOURCE,"entry",{scheduler:true});','wait-no-runnable-task');
});
test('timer registration failure is a language exception, not host abort',()=>{
 probe('to entry try: { 1 l9 .sleep "BAD" out } catch: { >e $e out };.','runner.events.close();await runner.run(SOURCE,"entry",{scheduler:true});','host-timer-failed');
});
test('host failure preserves boolean false and unsupported payload becomes typed error',()=>{
 probe('to entry try: { 1 l9-host-wait drop "BAD" out } catch: { >e $e }; try: { 2 l9-host-wait drop "BAD" out } catch: { >e $e };.','const a=runner.events.register(),b=runner.events.register();runner.events.reject(a,false);runner.events.resolve(b,{unsupported:1});await runner.run(SOURCE,"entry",{scheduler:true});console.log(f.pop_as_text(),f.pop_boolean());','host-unsupported-value 0');
});
test('nested timeout unwinds both deadlines and leaves no host wait',()=>{
 probe('to entry try: { 10 { 60000 { 60000 l9 .sleep "BAD" out } with-timeout } with-timeout } catch: { >e $e out }; l9 .join drop l9-host-waits queue.length out.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(runner.events.pendingCount);','timeout00');
});
test('cancel owner of scoped timeout cancels watchdog and preserves cleanup',()=>{
 probe('to entry { try: { 60000 { 60000 l9 .sleep "BAD" out } with-timeout } finally: { "F" out }; } start-task >a l9-dispatch-next $a .cancel l9 .join drop $a .error out l9-host-waits queue.length out.','await runner.run(SOURCE,"entry",{scheduler:true});console.log(runner.events.pendingCount);','Fcanceled00');
});
