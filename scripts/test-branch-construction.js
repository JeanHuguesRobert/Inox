// Explicit compiler construction, not automatic lowering of block calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const [exe,flag='1']=process.argv.slice(2),enabled=flag==='1';
const cmd=exe||process.execPath,prefix=exe?[]:['bin/inox.js'];
const env={...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
const run=args=>spawnSync(cmd,[...prefix,...args],{env,encoding:'utf8',timeout:15000,maxBuffer:2*1024*1024});
const cases=[
 ['availability','to p /branch-if verb.exist? value-of out "|" out /compile.branch verb.exist? value-of out . p',flag+'|'+flag],
 ['ordinary dynamic blocks unchanged','to p 1 2 = { 99 } { 42 } if-else out . p','42'],
 ['source selection','to p {| /experimental.cactus-stacks feature? |} compile-if 1 2 = branch-if 99 branch-else 42 branch-end compile-else 42 compile-end out . p','42'],
];
if(enabled)cases.push(
 ['true alternative','to p 1 1 = branch-if 42 branch-else 99 branch-end out . p','42'],
 ['false alternative','to p 1 2 = branch-if 99 branch-else 42 branch-end out . p','42'],
 ['no else','to p 1 2 = branch-if 99 branch-end 42 out . p','42'],
 ['empty then','to p 1 2 = branch-if branch-else 42 branch-end out . p','42'],
 ['empty else','to p 1 2 = branch-if 99 branch-else branch-end 42 out . p','42'],
 ['zero distance branch','to p 1 2 = branch-if branch-end 42 out . p','42'],
 ['nested alternatives','to p 1 1 = branch-if 1 2 = branch-if 99 branch-else 42 branch-end branch-else 98 branch-end out . p','42'],
 ['nested literal block with outer pending origin','to p 1 1 = branch-if { 1 2 = branch-if 99 branch-else 42 branch-end } run branch-else 98 branch-end out . p','42'],
 ['inlined relative branches','to p inline 1 2 = branch-if 99 branch-else 42 branch-end . to q p 1 + out . q','43'],
 ['return belongs to containing activation','to p 1 1 = branch-if 42 return branch-end 99 . p out','42'],
 ['selected finalizer belongs to containing activation','to p 1 1 = branch-if { "F" out } on-return branch-end "B" out . p','BF'],
 ['skipped finalizer is not installed','to p 1 2 = branch-if { "F" out } on-return branch-end "B" out . p','B'],
 ['existing local binding','to flat >x $x 0 > branch-if $x 2 * branch-else 0 branch-end . to p 4 flat out "|" out -1 flat out . p','8|0'],
 ['recurse and flat alternatives','to f dup 1 <= branch-if drop 1 branch-else dup 1 - recurse * branch-end . to p 5 f out . p','120'],
 ['new immediate directive in Inox','to my-if /branch.unless compile.branch . immediate to my-end compile.resolve . immediate to p 1 2 = my-if 99 my-end 42 out . p','42'],
 ['many pending branches','to p '+ '1 1 = branch-if '.repeat(12)+'42 '+'branch-end '.repeat(12)+'out . p','42'],
 ['relocation of growable code buffer','to p 1 2 = branch-if '+ '1 drop '.repeat(1500)+'99 branch-else 42 branch-end out . p','42'],
 ['actual single-cell branches and code length','void/debug-info-file! to flat 1 1 = branch-if 42 branch-else 99 branch-end . to blocks 1 1 = { 42 } { 99 } if-else . to p /flat definition >d $d 3 + peek name-of out "|" out $d 3 + peek value-of out "|" out $d 5 + peek name-of out "|" out $d 5 + peek value-of out "|" out $d 1 - peek value-of out "|" out /blocks definition 1 - peek value-of out . p','branch.unless|2|branch.jump|1|8|13'],
 ['one less control cell','to flat 1 1 = branch-if control-depth branch-else 0 branch-end . to blocks 1 1 = { control-depth } { 0 } if-else . to p blocks flat - out . p','1'],
);
for(const [label,source,expected] of cases){
 const r=run(['-e',source]);assert.ifError(r.error);assert.equal(r.status,0,label+' '+r.stdout+r.stderr);
 assert.equal(r.stdout,expected,label);console.log('PASS '+label);
}
let count=cases.length;
if(enabled){
 const bad=[
 ['to p 1 1 = branch-if 42 . p',/unresolved construction branch/],
 ['to p { 1 1 = branch-if 42 } run branch-end . p',/unresolved branch at block end/],
 ['to p 1 1 = branch-if { branch-end 42 } run . p',/branch outside current block/],
 ['to p branch-end 42 . p',/expected pending branch origin/],
 ['to twice /branch.jump compile.branch dup compile.resolve compile.resolve . immediate to p twice 1 . p',/unknown or resolved branch/],
 ['to bad /missing compile.branch . immediate to p bad 42 . p',/unknown branch kind/],
 ];
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-branch-context-'));
 try{
  const file=path.join(tmp,'outside.nox');fs.writeFileSync(file,'branch-if\n');
  const r=run([file]);assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
  assert.match(r.stdout+r.stderr,/expected definition and branch tag/);count++;
  for(const [source,message] of bad){
   const r=run(['-e',source]);assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
   assert.match(r.stdout+r.stderr,message);count++;
  }
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
console.log('Branch construction: '+count+'/'+count+' (cactus='+flag+')');
