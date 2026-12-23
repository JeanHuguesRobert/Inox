// #42: missing control markers must fail, not hang or silently succeed.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const cases=[
  ['/absent-fbf-sentinel forget-control','forget-control, missing'],
  ['forget-locals','forget-locals, /with is missing'],
  ['forget-it',"forget-it, 'it' is missing"],
  ['forget-parameters','/with sentinel out of reach'],
  ['scope-close','Missing scope open sentinel'],
  ['clear-control drop-control','control stack underflow'],
];
const executables=[[process.execPath,['bin/inox.js']],...(process.argv[2]?[[process.argv[2],[]]]:[])];
for(const [exe,args] of executables)for(const mode of ['0','1']){
  for(const [source,expected] of cases){
    const r=spawnSync(exe,[...args,'-e',source],{encoding:'utf8',timeout:5000,env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
    assert.ifError(r.error);
    assert.equal(r.status,1,source+' '+r.stdout+r.stderr);
    assert.ok(r.stdout.includes('FATAL: '+expected),source+' '+r.stdout+r.stderr);
    assert.doesNotMatch(r.stdout+r.stderr,/Assertion failed|Assert failure|Control stack underflow, top/);
  }
  console.log('PASS '+exe+' L9='+mode+' '+cases.length+' boundary errors');
}
