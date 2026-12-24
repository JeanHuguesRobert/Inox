// #42: a returning death-reporting hook cannot revive the failed execution.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
const native=process.argv[2]&&path.resolve(process.argv[2]);
const exe=native||process.execPath,args=native?[]:['bin/inox.js'];
let count=0;
function run(mode,source){
  const r=spawnSync(exe,[...args,'-e',source],{encoding:'utf8',timeout:12000,env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
  assert.ifError(r.error);return {...r,output:r.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,'')};
}
for(const mode of ['0','1']){
  for(const [name,source,report] of [
    ['default','to p "original-fatal-reason" FATAL "BAD-" out "TAIL" out. p',''],
    ['returning hook','to p "original-fatal-reason" FATAL "BAD-" out "TAIL" out. to FATAL-hook drop "REPORT" out. p','REPORT'],
    ['guarded fatal','to p { "original-fatal-reason" FATAL } { drop "BAD-" out "TAIL" out } run-guarded "BAD-" out "TAIL" out. p',''],
    ['guarded hook exception','to FATAL-hook drop { "hook-error" raise } { drop "REPORT" out } run-guarded. to p { "original-fatal-reason" FATAL } { drop "BAD-" out "TAIL" out } run-guarded. p','REPORT'],
    ['recursive hook','to FATAL-hook drop "REPORT" out "secondary" FATAL. to p "original-fatal-reason" FATAL. p','REPORT'],
    ['unhandled hook exception','to FATAL-hook drop "hook-error" raise. to p { "original-fatal-reason" FATAL } { drop "BAD-" out "TAIL" out } run-guarded. p',''],
  ]){
    const r=run(mode,source);
    assert.equal(r.status,1,name+' '+r.stdout+r.stderr);
    assert.match(r.output,/FATAL: original-fatal-reason/,name);
    assert.match(r.output,/Original fatal context at/,name);
    assert.match(r.output,/#p#/,name);
    assert.doesNotMatch(r.output,/BAD-TAIL|Assert failure|Assertion failed/,name);
    if(report)assert.ok(r.output.startsWith(report),name+' '+r.output);
    count++;
  }
  const r=run(mode,'to p { "ordinary-error" raise } { drop "RECOVER" out } run-guarded "AFTER" out. p');
  assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(r.output,'RECOVERAFTER');count++;
}
for(const source of [
  'to a { "original-fatal-reason" FATAL } { drop "BAD-" out "TAIL" out } run-guarded "BAD-" out "TAIL" out. to b "GOOD" out. to p l9-root .spawn( a/ as-verb definition ) >bad l9-root .spawn( b/ as-verb definition ) >good $bad .resume $good .resume l9-dispatch-next "R" out $bad .failure? out $good .done? out $bad .error out. p',
  'to FATAL-hook drop. to a "original-fatal-reason" FATAL "BAD-" out "TAIL" out. to b "GOOD" out. to p l9-root .spawn( a/ as-verb definition ) >bad l9-root .spawn( b/ as-verb definition ) >good $bad .resume $good .resume l9-dispatch-next "R" out $bad .failure? out $good .done? out $bad .error out. p'
]){
  const r=run('1',source);assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(r.output,'GOODR11original-fatal-reason');count++;
}
console.log('Fatal hook contract: '+count+'/'+count);
