// Explicit backward destinations and counted branches, existing cactus flag.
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
 ['availability','to p /branch-begin verb.exist? value-of out "|" out /compile.mark verb.exist? value-of out "|" out /branch-next verb.exist? value-of out . p',flag+'|'+flag+'|'+flag],
 ['ordinary while unchanged','to p 0 while: { dup 42 < } do: { 1 + }; out . p','42'],
 ['conditional selection','to p {| /experimental.cactus-stacks feature? |} compile-if 0 branch-begin 1 + dup 42 = branch-until compile-else 42 compile-end out . p','42'],
];
if(enabled)cases.push(
 ['post-test','to p 0 branch-begin 1 + dup 42 = branch-until out . p','42'],
 ['pre-test','to p 0 branch-begin dup 42 < branch-while 1 + branch-repeat out . p','42'],
 ['zero-trip pre-test','to p 42 branch-begin dup 42 < branch-while 1 + branch-repeat out . p','42'],
 ['unconditional backward jump with explicit return','to p 0 branch-begin 1 + dup 42 = branch-if return branch-end branch-again . p out','42'],
 ['nested loops','to p 0 >sum 0 branch-begin 0 branch-begin 1 + $sum 1 + >sum! dup 3 = branch-until drop 1 + dup 4 = branch-until drop $sum out . p','12'],
 ['loop in literal block','to p { 0 branch-begin 1 + dup 42 = branch-until } run out . p','42'],
 ['outer destination and inner literal block','to p 0 branch-begin { 1 + } run dup 42 = branch-until out . p','42'],
 ['inlined relative loop','to p inline 0 branch-begin 1 + dup 42 = branch-until . to q p 1 + out . q','43'],
 ['new immediate words','to start immediate compile.mark . to stop immediate /branch.unless compile.back . to p 0 start 1 + dup 42 = stop out . p','42'],
 ['buffer growth','to p 0 branch-begin '+ '1 drop '.repeat(1500)+'1 + dup 3 = branch-until out . p','3'],
 ['counted loop keeps zero','to p 42 branch-begin branch-next out . p','0'],
 ['counted useful body','to p 0 42 branch-begin swap 1 + swap branch-next drop out . p','42'],
 ['single iteration','to p 0 1 branch-begin swap 1 + swap branch-next drop out . p','1'],
 ['explicit zero guard','to p 0 0 dup 0 > branch-if branch-begin swap 1 + swap branch-next branch-end drop out . p','0'],
 ['counted loop in inline body','to count inline 0 swap branch-begin swap 1 + swap branch-next drop . to p 42 count out . p','42'],
 ['negative displacement in actual Cell','void/debug-info-file! to p branch-begin 1 - dup 0 = branch-until . to q /p definition >d $d 5 + peek name-of out "|" out $d 5 + peek value-of out . q','branch.unless|-6'],
 ['fused counted instruction in actual Cell','void/debug-info-file! to p branch-begin branch-next . to q /p definition peek name-of out "|" out /p definition peek value-of out . q','branch.next|-1'],
);
for(const [label,source,expected] of cases){
 const r=run(['-e',source]);assert.ifError(r.error);assert.equal(r.status,0,label+' '+r.stdout+r.stderr);
 assert.equal(r.stdout,expected,label);console.log('PASS '+label);
}
let count=cases.length;
if(enabled){
 const bad=[
 ['to p branch-begin 42 . p',/unresolved construction branch/],
 ['to p { branch-begin 42 } run branch-again . p',/unresolved branch at block end/],
 ['to p branch-begin { branch-again } run . p',/destination outside current block/],
 ['to p branch-again . p',/expected destination and branch tag/],
 ['to p {| 0 |} branch-again . p',/unknown or resolved destination/],
 ['to p branch-begin branch-end . p',/branch outside current block|unknown or resolved branch/],
 ];
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-loop-context-'));
 try{
  const file=path.join(tmp,'outside.nox');fs.writeFileSync(file,'branch-begin\n');
  const r=run([file]);assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
  assert.match(r.stdout+r.stderr,/expected definition under construction/);count++;
  for(const [source,message] of bad){
   const r=run(['-e',source]);assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
   assert.match(r.stdout+r.stderr,message);count++;
  }
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
console.log('Loop construction: '+count+'/'+count+' (cactus='+flag+')');
