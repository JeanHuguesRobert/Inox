// #42: checked execution diagnoses invalid frames; fast execution assumes valid code.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const cases=[
  ['/absent-fbf-sentinel forget-control','forget-control, missing'],
  ['forget-locals','forget-locals, /with is missing'],
  ['forget-it',"forget-it, 'it' is missing"],
  ['forget-parameters','/with sentinel out of reach'],
  ['scope-close','Missing scope open sentinel'],
  ['clear-control drop-control','control stack underflow'],
  ['clear-control control>','control stack underflow'],
  ['clear-control fetch-control','control stack underflow'],
  ['{ 42 } run-with-parameters','run-with-parameters, missing /with sentinel'],
  ['with /x { $x } run-with-parameters','run-with-parameters, insufficient arguments'],
  ['with 7 { 42 } run-with-parameters','run-with-parameters, expected formal tag'],
  ['run-with-parameters','run-with-parameters, missing block'],
  ['to p parameters. p','parameters, missing /with sentinel'],
  ['to p with /x parameters. p','parameters, insufficient arguments'],
  ['to p with 7 parameters. p','parameters, expected formal tag'],
];
const staticFast=process.argv.includes('--static-fast');
const executable=process.argv.slice(2).find(a=>a!=='--static-fast');
const executables=executable?[[executable,[]]]:[[process.execPath,['bin/inox.js']]];
const valid=[
  ['to p with /a /b parameters $a out $b out. 7 8 p 9 out','789'],
  ['to p with /code /name parameters $code out $name out. 7 8 p 9 out','789'],
  ['to p with parameters 7 out. p 9 out','79'],
  ['to q with /a parameters $a out. to p with /a parameters $a out 8 q $a out. 7 p 9 out','7879'],
  ['to p with /x parameters $x out return 8 out. 7 p 9 out','79'],
  ['7 8 with /a /b /{ $a out $b out } 9 out','789'],
  ['with /{ 7 out } 9 out','79'],
  ['7 with /a /{ $a out return 8 out } 9 out','79'],
  ['4 7 8 with /a /b /{ $a $b + } + out','19'],
  ['7 >{ it out } 9 out','79'],
];
for(const [exe,args] of executables)for(const mode of ['0','1']){
  for(const [source,expected] of staticFast?[]:cases){
    const r=spawnSync(exe,[...args,'-e',source],{encoding:'utf8',timeout:5000,env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
    assert.ifError(r.error);
    assert.equal(r.status,1,source+' '+r.stdout+r.stderr);
    assert.ok(r.stdout.includes('FATAL: '+expected),source+' '+r.stdout+r.stderr);
    assert.doesNotMatch(r.stdout+r.stderr,/Assertion failed|Assert failure|Control stack underflow, top/);
  }
  for(const [source,expected] of valid){
    const r=spawnSync(exe,[...args,'-e',source],{encoding:'utf8',timeout:5000,env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
    assert.ifError(r.error);
    assert.equal(r.status,0,r.stdout+r.stderr);
    assert.equal(r.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,''),expected);
  }
  console.log('PASS '+exe+' L9='+mode+' '+(staticFast?0:cases.length)+' checked errors, '+valid.length+' valid computations');
}
