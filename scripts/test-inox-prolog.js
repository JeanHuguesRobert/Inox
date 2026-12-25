// 2026-12-25 — GPT-6.2 under Jean Hugues Noel Robert.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const lib = ['search','logic','prolog'].map(name=>fs.readFileSync(new URL('../lib/'+name+'.nox', import.meta.url), 'utf8')).join('\n');
const cases = [
  ['generic choices without logical data', `
    stack.new >xs 1 $xs stack.push 2 $xs stack.push 3 $xs stack.push
    stack.new >ys 1 $ys stack.push 2 $ys stack.push 3 $ys stack.push
    stack.new >journal
    choose: $xs do: {
      >a
      choose: $ys do: {
        >b
        $a $b + >sum
        $sum 4 = search.require
        $a out $b out "," out
      };
    };
    $journal stack.length out
  `, '13,22,31,0'],
  ['ordinary break stops choice and restores bindings', `
    stack.new >values 1 $values stack.push 2 $values stack.push 3 $values stack.push
    stack.new >trail logic.var >x
    choose: $values using: $trail undo: { logic.rewind } do: {
      >candidate $x $candidate $trail logic.unify search.require
      $x logic.deref out
      if: $candidate 2 = then: { break };
    };
    $x range.logic-free? bit $trail stack.length out
  `, '1210'],
  ['nonlocal jump unwinds choice and restores bindings', `
    stack.new >values 1 $values stack.push 2 $values stack.push
    stack.new >trail logic.var >x 0 >once
    /done sentinel
    if: $once 0 = then: {
      1 >once!
      choose: $values using: $trail undo: { logic.rewind } do: {
        >candidate $x $candidate $trail logic.unify search.require
        $x logic.deref out /done long-jump
      };
      "BAD" out
    };
    $x range.logic-free? bit $trail stack.length out
  `, '110'],
  ['custom reversible state and nonlocal failure restore data frontier', `
    stack.new >xs 1 $xs stack.push 2 $xs stack.push 3 $xs stack.push
    stack.new >journal 0 >counter
    99
    $xs $journal {
      >j >m
      while: { $j stack.length $m > } do: { $j stack.pop >counter! };
    } {
      >choice
      $counter $journal stack.push $choice >counter!
      if: $choice 2 = then: { 123 456 search.fail };
      $counter out
    } search.each
    "|" out out $counter out $journal stack.length out
  `, '13|9900'],
  ['choice rolls back on ordinary exception without swallowing it', `
    stack.new >xs 1 $xs stack.push 2 $xs stack.push
    stack.new >journal 0 >counter
    try: {
      $xs $journal {
        >j >m
        while: { $j stack.length $m > } do: { $j stack.pop >counter! };
      } {
        >choice $counter $journal stack.push $choice >counter!
        "E" raise
      } search.each
    } catch: { out };
    $counter out $journal stack.length out
  `, 'E00'],
  ['unification of ordinary stacks including empty and first position', `
    stack.new >trail stack.new >a stack.new >b
    $a $b $trail logic.unify bit
    logic.var >x $x $a stack.push 7 $b stack.push
    $a $b $trail logic.unify bit $x logic.deref out
    0 $trail logic.rewind
    $x $a $trail logic.unify bit
    $x range.logic-free? bit
  `, '11701'],
  ['stack reserve preserves length and owned cells', `
    stack.new >s "kept" $s stack.push 19 $s stack.push
    100 $s stack.reserve
    $s stack.length out $s stack.capacity 102 >= bit
    0 $s stack.fetch out 1 $s stack.fetch out
    0 $s stack.reserve $s stack.length out
  `, '21kept192'],
  ['bound void is distinct from a free range and dereference retains alias result', `
    logic.var >x
    _ $x range.logic-bind bit
    $x range.logic-free? bit $x logic.deref a-void? bit
    $x range.logic-unbind
    logic.var >y "word" $y range.logic-bind bit
    $y $x range.logic-bind bit
    $x logic.deref out
    $x range.logic-unbind
    logic.var dup "sole" swap range.logic-bind drop logic.deref out
  `, '10111wordsole'],
  ['Range slices retain existing behavior', `
    "hello" 1 4 range-but range.over out
    logic.var >x 7 $x range.logic-bind bit
    $x as-text out $x logic.deref out
    $x range.logic-unbind $x as-text out
  `, 'ell1<bound-logic-range>7_'],
  ['invalid checkpoint rejected without changing trail', `
    stack.new >trail logic.var >x
    $x 7 $trail logic.unify bit
    try: { 2 $trail logic.rewind } catch: { drop "invalid" out };
    $trail stack.length out $x logic.deref out
    0 $trail logic.rewind
  `, '1invalid17'],
  ['built-in equality, true and fail share the logical trail', `
    stack.new >db stack.new >trail logic.var >q
    "=" $q 7 prolog.term2 "true" 0 prolog.pair prolog.pair
    $db $trail $q { logic.deref out } prolog.solve
    $q range.logic-free? bit
    "=" $q 8 prolog.term2 "fail" 0 prolog.pair prolog.pair
    $db $trail $q { drop "BAD" out } prolog.solve
    $q range.logic-free? bit $trail stack.length out
  `, '7110'],

  ['Range identity, aliases, zero and rewind', `
    stack.new >trail logic.var >x logic.var >y
    $x a-range? bit $x $y identical? bit
    $x $y $trail logic.unify bit $y 0 $trail logic.unify bit
    $x logic.deref out $x range.logic-free? bit
    0 $trail logic.rewind
    $x range.logic-free? bit $y range.logic-free? bit $trail stack.length out
  `, '101100110'],
  ['binding a reference with no other owner', `
    logic.var >x "retained text" $x range.logic-bind bit
    $x logic.deref out $x range.logic-unbind $x range.logic-free? bit
    logic.var "word" swap range.logic-bind bit
  `, '1retained text11'],
  ['direct alias cycles and rebinding rejected', `
    logic.var >x logic.var >y
    $x $x range.logic-bind bit
    $x $y range.logic-bind bit
    $y $x range.logic-bind bit
    1 $y range.logic-bind bit
    $y range.logic-unbind
  `, '0100'],
  ['atomic failure and occurs check', `
    stack.new >trail logic.var >x logic.var >y
    "f" $x 2 prolog.term2 "f" 1 3 prolog.term2 $trail logic.unify bit
    $x range.logic-free? bit
    $x "f" $x prolog.term1 $trail logic.unify bit
    $x $y $trail logic.unify bit
    $y "f" $x prolog.term1 $trail logic.unify bit
    $trail stack.length out
    0 $trail logic.rewind $x range.logic-free? bit $y range.logic-free? bit
  `, '01010111'],
  ['repeated variable and distinct structures', `
    stack.new >trail logic.var >x
    "f" $x $x prolog.term2 "f" 1 2 prolog.term2 $trail logic.unify bit
    $x range.logic-free? bit
    "f" $x $x prolog.term2 "f" 7 7 prolog.term2 $trail logic.unify bit
    $x logic.deref out 0 $trail logic.rewind
    "f" 7 prolog.term1 "g" 7 prolog.term1 $trail logic.unify bit
    "f" 7 prolog.term1 "f" 7 8 prolog.term2 $trail logic.unify bit
  `, '011700'],
  ['freshening preserves sharing only within an activation', `
    logic.var >x "f" $x $x prolog.term2 >t
    $t stack.new logic.fresh >a $t stack.new logic.fresh >b
    1 $a stack.fetch 2 $a stack.fetch identical? bit
    1 $a stack.fetch 1 $b stack.fetch identical? bit
    1 $a stack.fetch $x identical? bit
  `, '100'],
  ['trail adoption over several growth boundaries and nonzero checkpoint', `
    stack.new >trail logic.var >keep
    $keep 9 $trail logic.unify drop
    stack.new >vars
    1 65 { logic.var >v $v $vars stack.push $v ii $trail logic.unify drop } from:to:do:
    1 $trail logic.rewind
    $trail stack.length out $keep logic.deref out
    0 >free-count
    0 64 { ii $vars stack.fetch range.logic-free? if: { $free-count 1 + >free-count! }; } from:to:do:
    $free-count out 0 $trail logic.rewind $keep range.logic-free? bit
  `, '19651'],
  ['recursive clauses, source order, conjunction and rollback', `
    stack.new >db stack.new >trail
    "parent" "anne" "bob" prolog.term2 0 prolog.pair $db stack.push
    "parent" "bob" "cam" prolog.term2 0 prolog.pair $db stack.push
    "parent" "anne" "dan" prolog.term2 0 prolog.pair $db stack.push
    logic.var >a logic.var >b logic.var >c
    "ancestor" $a $b prolog.term2
    "parent" $a $b prolog.term2 0 prolog.pair prolog.pair $db stack.push
    "ancestor" $a $b prolog.term2
    "parent" $a $c prolog.term2 "ancestor" $c $b prolog.term2 0 prolog.pair prolog.pair
    prolog.pair $db stack.push
    logic.var >q
    "ancestor" "anne" $q prolog.term2 0 prolog.pair
    $db $trail $q { logic.deref out "," out } prolog.solve
    "|" out $q range.logic-free? bit $trail stack.length out
    $a range.logic-free? bit $b range.logic-free? bit
  `, 'bob,dan,cam,|1011'],
  ['failed goal and exception unwind', `
    stack.new >db stack.new >trail
    "p" 1 prolog.term1 0 prolog.pair $db stack.push
    logic.var >q
    "missing" $q prolog.term1 0 prolog.pair
    $db $trail $q { drop "BAD" out } prolog.solve
    try: {
      "p" $q prolog.term1 0 prolog.pair
      $db $trail $q { logic.deref out "STOP" raise } prolog.solve
    } catch: { out };
    $q range.logic-free? bit $trail stack.length out
  `, '1STOP10'],
];
const args=process.argv.slice(2);
const modes=args.includes('--native')?[['native',args[args.indexOf('--native')+1],[],'0']]:
  (args.includes('--mode')?[args[args.indexOf('--mode')+1]]:['0','1']).map(mode=>[mode,process.execPath,['bin/inox.js'],mode]);
let passed=0;
for (const [label,cmd,argv,mode] of modes) for (const [name,body,expected] of cases) {
  const src=lib+'\nto bit >flag if: $flag then: { "1" } else: { "0" }; out . to prolog-case '+body+' . to prolog-test control-depth prolog-case "|" out control-depth = bit "|" out data-depth out . '+(args.includes('--fast')?'true fast! drop ':'')+'prolog-test';
  const r=spawnSync(cmd,[...argv,'-e',src],{
    cwd,encoding:'utf8',timeout:12000,maxBuffer:1024*1024,
    env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0'}});
  assert.equal(r.status,0,name+' mode='+label+' '+r.stdout+' '+r.stderr);
  assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|Assert failure|AssertionError|missing-verb|Invalid return/);
  const stdout=r.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,'').trim();
  assert.equal(stdout,expected+'|1|0',name+' mode='+label);
  console.log('PASS '+label+' '+name);
  passed++;
}
console.log('InoxProlog: '+passed+'/'+passed);
