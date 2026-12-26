// Shared compiler source selection, checked against actual native feature values.
// Run after npm run build; without arguments, exercise TypeScript.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const [exe,p='0',c='0']=process.argv.slice(2);
const cmd=exe||process.execPath;
const prefix=exe?[]:[path.join(root,'bin/inox.js')];
const env={...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
const run=(args)=>spawnSync(cmd,[...prefix,...args],{cwd:root,env,encoding:'utf8',timeout:20000,maxBuffer:2*1024*1024});
function success(r,expected,label){
  assert.ifError(r.error);
  assert.equal(r.status,0,label+': '+r.stdout+r.stderr);
  assert.equal(r.stdout,expected,label);
}
const cases=[
 ['known flag values and unknown false','to p /experimental.path-continuations feature? value-of out "|" out "experimental.cactus-stacks" feature? value-of out "|" out /unknown feature? value-of out . p',p+'|'+c+'|0'],
 ['known off versus unknown','to p /experimental.path-continuations feature.state type-of out "|" out /experimental.cactus-stacks feature.state type-of out "|" out /unknown feature.state type-of out . p','boolean|boolean|void'],
 ['catalogue and named boolean values','to p feature.flags >s $s stack.length out "|" out 0 $s stack.fetch dup name-of out "|" out value-of out "|" out 1 $s stack.fetch dup name-of out "|" out value-of out . p','2|experimental.path-continuations|'+p+'|experimental.cactus-stacks|'+c],
 ['snapshot is independent','to p feature.flags stack.clear feature.flags stack.length out . p','2'],
 ['conditional alternative for first flag','to p {| /experimental.path-continuations feature? |} compile-if 41 compile-else 42 compile-end out . p',p==='1'?'41':'42'],
 ['cactus primitive emitted only when enabled','to p {| /experimental.cactus-stacks feature? |} compile-if 2000 { 42 } control-stack.with compile-else 42 compile-end out . p','42'],
 ['both flags queried at compile time','to p {| /experimental.path-continuations feature? /experimental.cactus-stacks feature? and |} compile-if 1 compile-else 0 compile-end out . p',p==='1'&&c==='1'?'1':'0'],
 ['unselected nested directives not executed','to p {| 1 2 = |} compile-if {| 1 1 = |} compile-if missing-feature-verb compile-else missing-feature-verb compile-end compile-else 42 compile-end out . p','42'],
 ['selected nested conditional','to p {| 1 1 = |} compile-if {| 1 2 = |} compile-if 99 compile-else 42 compile-end compile-else 98 compile-end out . p','42'],
 ['false branch without else','to p {| /unknown feature? |} compile-if missing-feature-verb compile-end 42 out . p','42'],
 ['strings and comments are not directives','to p {| 1 2 = |} compile-if "compile-end" ~~ compile-else\n  1\n  compile-else 42 compile-end out . p','42'],
 ['condition executes once at compilation','to p {| "C" out 1 1 = |} compile-if 42 compile-else 99 compile-end out . p p','C4242'],
 ['selection within a nested block','to p { {| /experimental.cactus-stacks feature? |} compile-if 1 compile-else 2 compile-end } run out . p',c==='1'?'1':'2'],
];
for(const [label,source,expected] of cases){
  success(run(['-e',source]),expected,label);
  console.log('PASS '+label);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-feature-source-'));
try{
  const file=path.join(tmp,'conditional.nox');
  fs.writeFileSync(file,[
    '~| feature gated entire definitions |~',
    '/experimental.cactus-stacks feature? compile-if',
    'to selected 42 .',
    'compile-else',
    'to skipped 99 .',
    'compile-end',
    'to test /selected verb.exist? value-of out "|" out /skipped verb.exist? value-of out .',
    'test',''
  ].join('\n'));
  success(run([file]),c==='1'?'1|0':'0|1','whole definitions');
  console.log('PASS whole definitions');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
const refusals=[
 ['unmatched else','to p compile-else 42 . p',/compile-else without compile-if/],
 ['unmatched end','to p compile-end 42 . p',/compile-end without compile-if/],
 ['unterminated active conditional','to p {| 1 1 = |} compile-if 42 . p',/unterminated compile-if/],
 ['unterminated skipped conditional','to p {| 1 2 = |} compile-if 42 . p',/unterminated compile-if/],
 ['duplicate else','to p {| 1 2 = |} compile-if 1 compile-else 2 compile-else 3 compile-end . p',/duplicate compile-else/],
];
for(const [label,source,message] of refusals){
  const r=run(['-e',source]);assert.ifError(r.error);assert.notEqual(r.status,0,label);
  assert.match(r.stdout+r.stderr,message,label);console.log('PASS refusal '+label);
}
console.log('Feature introspection and source conditionals: '+(cases.length+1+refusals.length)+'/'+(cases.length+1+refusals.length));
