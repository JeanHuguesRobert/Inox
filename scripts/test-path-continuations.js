// 2026-12-25 — GPT-6.2 under Jean Hugues Noel Robert.
// The path suffix is an ordinary sequence of control-stack continuations.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const depth = 55;
const replay = (fail) => `
  ${fail?'to integer.path-test >v if: $v 2 = then: { "reject" raise }; $v 1 + .':''}
  to replay-path-tail >control >control return .
  to branch-path-tail >member >next >xs
    0 $xs stack.fetch $next $member replay-path-tail out
    ${fail?'try: { 1 $xs stack.fetch $next $member replay-path-tail out } catch: { out };':'1 $xs stack.fetch $next $member replay-path-tail out'}
    2 $xs stack.fetch $next $member replay-path-tail out .
  to path.step control> object.@ control> control> branch-path-tail .
  to p
    aa/class{ thing/superclass relay/it-method{ @choices.${fail?'path-test':'succ'}() } }
    stack.new >xs 1 $xs stack.push 2 $xs stack.push 3 $xs stack.push
    aa/make{ $xs :choices } .relay .
`;
const cases = [
  ['replace the native step with an Inox verb',
    'to path.step control> top out object.@ . to p aa/class{ thing/superclass relay/it-method{ @child.it.succ() } } aa/make{ aa/make{ 41 :it } :child } .relay out .',
    'childit42'],
  ['capture and replay the same terminal continuation three times',replay(false),'234'],
  ['a failed replay does not destroy the next alternative',replay(true),'2reject4'],
  ['55 selectors and control-stack relocation',
    `to p aa/class{ thing/superclass relay/it-method{ @${'child.'.repeat(depth)}succ() } } 41 >o 1 ${depth} { aa/make{ $o :child } >o! } from:to:do: $o .relay out .`,
    '42'],
];
const args=process.argv.slice(2);
assert.equal(args.length,2,'Usage: node scripts/test-path-continuations.js --native EXECUTABLE');
assert.equal(args[0],'--native');
const modes=[['native',args[1],[]]];
const features=spawnSync(args[1],['--features'],{cwd,encoding:'utf8',timeout:15000});
assert.equal(features.status,0,features.stderr);
assert.match(features.stdout,/^experimental\.path-continuations=1$/m);
let passed=0;
for(const [label,cmd,argv] of modes) for(const [name,source,expected] of cases){
  const program=source+'\nto t control-depth p "|" out control-depth = out "|" out data-depth out . '+'t';
  const r=spawnSync(cmd,[...argv,'-e',program],{cwd,encoding:'utf8',timeout:15000,env:{...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0'}});
  assert.equal(r.status,0,name+' '+r.stdout+' '+r.stderr);
  assert.equal(r.stdout.trim(),expected+'|1|0',name);
  assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|Assert failure|Assertion failed|missing-verb|Invalid return/);
  console.log('PASS '+label+' '+name);
  passed++;
}
console.log('Path continuations: '+passed+'/'+passed);
