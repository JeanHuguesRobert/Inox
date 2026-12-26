// GPT-6.2 under Jean Hugues Noel Robert, Inox #42, 2026-12-26.
// First native-only scoped control-stack capacity experiment.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const exe=process.argv[2];
assert.ok(exe,'Usage: node scripts/test-cactus-stacks.js NATIVE_EXE');
const env={...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
const run=(args)=>spawnSync(exe,args,{cwd,env,encoding:'utf8',timeout:20000});
assert.match(run(['--features']).stdout,/^experimental\.cactus-stacks=1$/m);
const cases=[
 ['spare already available','to p control-stack-base >old 0 { $old control-stack-base = out } control-stack.with . p','1'],
 ['parent Cell address remains live','to p 42 >x /x control-stack-base control-stack-base control-depth + 0 lookup >addr 2000 { $addr peek out 43 >x! $addr peek out } control-stack.with $addr peek out . p','424343'],
 ['actor-owned root unchanged, restore base and limit','to p control-stack-base >old control-stack-limit >lim 2000 { $old control-stack-base not= out 1 actor stack.fetch value-of $old = out } control-stack.with $old control-stack-base = out $lim control-stack-limit = out . p','1111'],
 ['deep non-tail recursion','to descend >n if: ( $n > 0 ) then: { $n 1 - descend $n drop };. to p control-stack-base >old 6000 { 500 descend "D" out } control-stack.with $old control-stack-base = out . p','D1'],
 ['nested extensions and inherited local','to p control-stack-base >old 42 >x 2000 { control-stack-base >mid 4000 { $x out $mid control-stack-base not= out 44 >x! } control-stack.with $mid control-stack-base = out } control-stack.with $old control-stack-base = out $x out . p','4211144'],
 ['shadowing and upper-local','to p 42 >x 2000 { 43 >x /x 1 upper-local out $x out } control-stack.with $x out . p','424342'],
 ['exception crosses segment','to p 17 try: { 2000 { /boom raise } control-stack.with "BAD" out } catch: { out }; out . p','boom17'],
 ['parent guard survives data relocation','to p 17 try: { 2000 { 2000 reserve-data-stack /boom raise } control-stack.with "BAD" out } catch: { out }; out . p','boom17'],
 ['nested finalizers LIFO across segments','to p 17 try: { 2000 { scope finally{ "F" out } 4000 { scope finally{ "G" out } /boom raise } control-stack.with } control-stack.with } catch: { out }; out . p','GFboom17'],
 ['local catch does not release segment','to p control-stack-base >old 2000 { try: { /boom raise } catch: { out }; "C" out } control-stack.with $old control-stack-base = out . p','boomC1'],
 ['break crosses segment and inherits it','to p from: 1 to: 5 do: { 2000 { ii out break } control-stack.with "BAD" out }; "B" out . p','1B'],
 ['nonlocal jump crosses segment with finally','to p 0 >tries /repeat sentinel if: $tries 0 = then: { 1 >tries! 2000 { scope finally{ "F" out } "A" out /repeat long-jump "BAD" out } control-stack.with }; "B" out . p','AFB'],
 ['inherited it can be read and assigned','to p 42 it{ 2000 { it out 43 it! } control-stack.with it out } . p','4243'],
 ['uncaught child raise restores parent and sibling','to a 2000 { /boom raise } control-stack.with . to b "GOOD" out. to t l9-root .spawn( a/ as-verb definition ) >bad l9-root .spawn( b/ as-verb definition ) >good $bad .resume $good .resume l9-dispatch-next "R" out $bad .failure? out $good .done? out $bad .error out . t','GOODR11boom'],
 ['terminal child failure abandons segment','to a 2000 { "BOOM" vm-fatal } control-stack.with . to b "GOOD" out. to t l9-root .spawn( a/ as-verb definition ) >bad l9-root .spawn( b/ as-verb definition ) >good $bad .resume $good .resume l9-dispatch-next "R" out $bad .failure? out $good .done? out $bad .error out . t','GOODR11BOOM'],
 ['100 repeated acquisitions and returns','to p 0 >count from: 1 to: 100 do: { 2000 { $count 1 + >count! } control-stack.with }; $count out . p','100'],
];
for(const [name,source,expected] of cases){
 const r=run(['-e',source]);assert.ifError(r.error);
 assert.equal(r.status,0,name+': '+r.stdout+r.stderr);assert.equal(r.stdout,expected,name);
 console.log('PASS '+name);
}
const refusals=[
 ['actor switch during scope','to p 2000 { actor switch-actor } control-stack.with . p',/cactus: switch-actor not supported/],
 ['borrowed data scope refused','to p stack.enter 2000 { 42 } control-stack.with . to t stack.new p . t',/control-stack.with: borrowed data stack not supported/],
 ['actor halt during scope','to p 2000 { halt-actor } control-stack.with . p',/cactus: halt-actor not supported/],
 ['unscoped relocation of active segment','to p 2000 { 10000 reserve-control-stack } control-stack.with . p',/cactus: scoped reservation exhausted/],
 ['clear-control cannot discard segment','to p 2000 { clear-control } control-stack.with . p',/cactus: clear-control not supported/],
];
for(const [name,source,expected] of refusals){
 const r=run(['-e',source]);assert.ifError(r.error);assert.notEqual(r.status,0,name);assert.match(r.stdout+r.stderr,expected,name);
 console.log('PASS refusal '+name);
}
console.log('Cactus stacks: '+(cases.length+refusals.length)+'/'+(cases.length+refusals.length));
