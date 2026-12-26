// Definition construction under the existing cactus experiment.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const [exe,flag='1']=process.argv.slice(2);
const enabled=flag==='1';
const cmd=exe||process.execPath,prefix=exe?[]:['bin/inox.js'];
const env={...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
const run=args=>spawnSync(cmd,[...prefix,...args],{env,encoding:'utf8',timeout:15000,maxBuffer:2*1024*1024});
const flagProbe='to flag-of definition 1 - peek value-of 8388608 >= value-of out . ';
const cases=[
 ['availability','to p /recurse verb.exist? value-of out . p',flag],
 ['legacy postfix inline',flagProbe+'to a 1 2 + . inline to b 3 4 + . to p /a flag-of "|" out /b flag-of "|" out a out . p','1|0|3'],
 ['legacy postfix immediate','to macro 42 literal . immediate to p macro out . p','42'],
 ['legacy immediate alias','to macro 42 literal . immediate! to p macro out . p','42'],
 ['legacy postfix operator','to plus2 + . operator to p ( 3 plus2 4 ) out . p','7'],
 ['legacy postfix hidden bit','to h 42 . hidden to p /h definition 1 - peek value-of 67108864 >= value-of out "|" out h out . p','1|42'],
 ['implicit self-reference remains early-bound','to f if: dup 1 <= then: { drop 1 } else: { dup 1 - f * }; . to old-f f . to f f 100 + . 5 f out "|" out 5 old-f out','220|120'],
 ['named call in redefinition remains previous','to f if: dup 1 <= then: { drop 1 } else: { dup 1 - f * }; . to f if: dup 1 <= then: { drop 2 } else: { dup 1 - f * }; . 5 f out','120'],
];
if(enabled)cases.push(
 ['immediate targets current definition and resets','to normal 1 2 + . to macro immediate 42 literal . to plain 3 4 + . to flag definition 1 - peek value-of 134217728 >= value-of out . to p /normal flag "|" out /macro flag "|" out /plain flag "|" out macro out . p','0|1|0|42'],
 ['immediate and inline compose','to macro immediate inline 42 literal . to p /macro definition 1 - peek value-of 142606336 >= value-of out "|" out macro out . p','1|42'],
 ['immediate helper marks another construction','to marker immediate /immediate tag.run . to macro marker 42 literal . to p macro out . p','42'],
 ['immediate inside immediate mode','to macro {| immediate |} 42 literal . to p macro out . p','42'],
 ['macro redefinition does not change compiled callers','to m immediate 42 literal . to p m out . to m immediate 99 literal . to q m out . p "|" out q','42|99'],
 ['operator targets construction','to plus2 operator + . to p ( 3 plus2 4 ) out . p','7'],
 ['operator does not mark neighbors','to a 1 2 + . to b operator + . to c 3 4 + . to flag definition 1 - peek value-of 33554432 >= value-of out . to p /a flag "|" out /b flag "|" out /c flag . p','0|1|0'],
 ['hidden metadata targets construction','to a 1 2 + . to h hidden 42 . to b 3 4 + . to flag definition 1 - peek value-of 67108864 >= value-of out . to p /a flag "|" out /h flag "|" out /b flag "|" out h out . p','0|1|0|42'],
 ['inline targets current definition and resets',flagProbe+'to a 1 2 + . to b inline 3 4 + . to c 5 6 + . inline to d 7 8 + . to p /a flag-of "|" out /b flag-of "|" out /c flag-of "|" out /d flag-of "|" out b out . p','0|1|1|0|7'],
 ['inline inside immediate mode',flagProbe+'to a 1 2 + . to b {| inline |} 3 4 + . to p /a flag-of "|" out /b flag-of . p','0|1'],
 ['nested block contributes to containing definition',flagProbe+'to a 1 2 + . to b { inline 42 } run . to p /a flag-of "|" out /b flag-of "|" out b out . p','0|1|42'],
 ['user-defined immediate helper marks construction',flagProbe+'to mark-inline /inline tag.run . immediate to b mark-inline 3 4 + . to p /b flag-of "|" out b out . p','1|7'],
 ['explicit recurse in redefinition and old calls','to f if: dup 1 <= then: { drop 1 } else: { dup 1 - recurse * }; . to old-f f . to f if: dup 1 <= then: { drop 2 } else: { dup 1 - recurse * }; . 5 f out "|" out 5 old-f out','240|120'],
 ['recurse early-bound after another redefinition','to f if: dup 1 <= then: { drop 1 } else: { dup 1 - recurse * }; . to f if: dup 1 <= then: { drop 2 } else: { dup 1 - recurse * }; . to saved f . to f 999 . 5 saved out "|" out 5 f out','240|999'],
 ['explicit recursion and previous named call coexist','to f 1 . to f if: dup 0 <= then: { drop 2 } else: { 1 - recurse f + }; . 4 f out','6'],
 ['several fixups and nested blocks','to fib if: dup 2 < then: { } else: { dup 1 - recurse swap 2 - recurse + }; . 8 fib out','21'],
 ['inlined recursive word retains fixed target','to f inline if: dup 1 <= then: { drop 1 } else: { dup 1 - recurse * }; . to saved f . to f 99 . 5 saved out','120'],
 ['feature selection compiles experimental source only','to f {| /experimental.cactus-stacks feature? |} compile-if inline compile-end if: dup 1 <= then: { drop 1 } else: { dup 1 - recurse * }; . 5 f out','120'],
 ['cactus segment can execute recursive definition','to f if: dup 0 <= then: { drop 42 } else: { 1 - recurse }; . to p 2000 { 40 f } control-stack.with out . p','42']
);
else cases.push(['conditional source excludes absent recurse','to f {| /experimental.cactus-stacks feature? |} compile-if recurse compile-else 42 compile-end . f out','42']);
for(const [label,source,expected] of cases){
 const r=run(['-e',source]);assert.ifError(r.error);assert.equal(r.status,0,label+' '+r.stdout+r.stderr);
 assert.equal(r.stdout,expected,label);console.log('PASS '+label);
}
let count=cases.length;
{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-forth-immediate-'));
 try{
  const file=path.join(tmp,'forth.nox');fs.writeFileSync(file,'forth-dialect\n: magic 42 literal ; IMMEDIATE\n: p magic forth-dot ;\np\n');
  const r=run([file]);assert.ifError(r.error);assert.equal(r.status,0,r.stdout+r.stderr);
  assert.equal(r.stdout,'42');count++;
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

if(enabled){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-recurse-context-'));
 try{
  const file=path.join(tmp,'outside.nox');fs.writeFileSync(file,'recurse 1 out\n');
  for(const args of [[file],['-e','to p 1 . recurse 1 out'],['-e','to p /recurse tag.run . p']]){
   const r=run(args);assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
   assert.match(r.stdout+r.stderr,/recurse: expected a definition under construction/);count++;
  }
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
console.log('Construction context: '+count+'/'+count+' (cactus='+flag+')');
