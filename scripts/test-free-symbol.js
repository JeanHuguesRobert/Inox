// GPT-6.2 under Jean Hugues Noel Robert, 2026-12-25.
// ? is an ordinary inline symbol literal, not a variable allocation.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const native = args.includes('--native');
const cmd = native ? args[args.indexOf('--native')+1] : process.execPath;
const prefix = native ? [] : ['bin/inox.js'];
const cases = [
  ['top-level symbol','? out','free'],
  ['compiled symbol type and identity','to p ? a-tag? out ? /free identical? out . p','11'],
  ['push preserves previous value','to p 7 ? out out . p','free7'],
  ['ordinary named locals','to p ? >x ? >y $x /free = out $y /free = out . p','11'],
  ['ordinary stack storage','to p stack.new >s ? $s stack.push 0 $s stack.fetch out . p','free'],
  ['old boolean conversion','to p 0 truth? not out 1 truth? out true a-boolean? out . p','111'],
];
let passed=0;
for(const mode of ['0','1']) for(const [name,source,expected] of cases){
  const r=spawnSync(cmd,[...prefix,'-e',(args.includes('--fast')?'true fast! drop ':'')+source],{
    cwd,encoding:'utf8',timeout:15000,
    env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0'}});
  assert.equal(r.status,0,name+' '+r.stdout+' '+r.stderr);
  assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|Assert failure|Assertion failed|missing-verb|Invalid return/);
  assert.equal(r.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,'').trim(),expected,name);
  passed++;
}
console.log('Free symbol: '+passed+'/'+passed);
