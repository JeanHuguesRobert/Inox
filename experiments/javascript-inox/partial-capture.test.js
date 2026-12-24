// GPT-6.2 under Jean Hugues Noël Robert's direction, #41, 2026-11-29.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {VM} from './toy-runner.js';
import {captureDefinitions,loadDefinitions} from './definition-image.js';
const root=fileURLToPath(new URL('../..',import.meta.url));
function fresh(imageReader){
 const vm=new VM({bootstrapCompiler:!imageReader});
 if(imageReader){
  for(const file of ['compiler-image.json','lexer-image.json'])
   loadDefinitions(vm,JSON.parse(readFileSync(new URL(file,import.meta.url))));
  vm.lexWithInox=true;
 }
 return vm;
}
const source='to q 7. to p { } 11 22 2 partial run out out "|" out 11 22 2 { } block.partial run out out "|" out { 7 } 0 partial run out "|" out 99 { 1 + } 3 1 partial run out out "|" out { 2 + } /q as-verb 1 partial run out "|" out { 2 + } /q tag.to-verb 1 partial run out "|" out { } 11 22 2 partial >b $b run out out $b run out out "|" out 7 >x { $x } 0 partial >d 9 >x! $d run out. p';
const expected='1122|1122|7|499|9|9|11221122|9';
test('block partial uses the historical pop order, including reuse and dynamic scope',()=>{
 const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd:root,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0'}});
 assert.equal(r.status,0,r.error?.message||r.stdout+r.stderr);
 assert.equal(r.stdout,'cli-stdlib.nox (basic old-school) loaded'+expected);
 for(const reader of [false,true]){
  const vm=fresh(reader),out=[];
  vm.primitive('out',v=>out.push(String(v.pop().value)));
  vm.evaluate(source);
  assert.equal(out.join(''),expected);
  assert.equal(vm.DSP,0);assert.equal(vm.CSP,0);assert.equal(vm.control.filter(f=>f.scopes!==undefined).length,0);
  const target=fresh(reader),replay=[];
  target.primitive('out',v=>replay.push(String(v.pop().value)));
  loadDefinitions(target,JSON.parse(JSON.stringify(captureDefinitions(vm,['q','p']))));
  target.invoke('p');assert.equal(replay.join(''),expected);
  assert.equal(target.DSP,0);assert.equal(target.CSP,0);
 }
});
test('partial shares reference identity and preserves captured Cell metadata',()=>{
 for(const reader of [false,true]){
  const vm=fresh(reader),obj={value:1};
  vm.evaluate('to target .');
  vm.evaluate('to p { } . p');
  const block=vm.pop();
  vm.push(block);vm.push({name:'shared',type:'literal',value:obj});
  vm.push({name:'',type:'literal',value:1});vm.invoke('partial');
  const captured=vm.pop();obj.value=2;
  for(let i=0;i<2;i++){
   vm.push(captured);vm.invoke('run');
   const value=vm.pop();assert.equal(value.name,'shared');assert.equal(value.value,obj);assert.equal(value.value.value,2);
  }
  assert.equal(vm.CSP,0);assert.equal(vm.DSP,0);
 }
});
test('invalid partial inputs do not allocate capture code or consume operands',()=>{
 for(const [src,error] of [['{ } -1',/invalid capture count/],['{ } 2',/insufficient capture/],['7 0',/expected runnable target/],['{ } 1.5',/invalid capture count/]]){
  const vm=fresh(false);vm.evaluate('to p '+src+' . p');
  const before=vm.values(),cells=vm.cells.length;
  assert.throws(()=>vm.invoke('partial'),error);
  assert.deepEqual(vm.values(),before);assert.equal(vm.CSP,0);assert.equal(vm.control.filter(f=>f.scopes!==undefined).length,0);
  // invoke itself allocates two boundary Cells and a return-frame Cell; no capture instructions.
  assert.ok(vm.cells.length<=cells+3);
 }
});

// A heap block must release its control-stack ownership before caller code
// starts, including nested run and reentrant/local scope. The baseline leaked
// two control Cells per nested heap block and could fail at the destructor.
test('historical heap block run cleans control stack before continuation',()=>{
 const source='to p 7 { 1 + } attach >b control-depth out "|" out $b run out "|" out control-depth out "|" out 7 >x { $x } >d 9 >x! $d run out. p';
 for(const l9 of ['0','1']){
  const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd:root,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:l9,INOX_FULL:'0',INOX_L9:'0'}});
  assert.equal(r.status,0,r.error?.message||r.stdout+r.stderr);
  const output=r.stdout.replace('cli-stdlib.nox (basic old-school) loaded','').split('|');
  assert.equal(output.length,4);assert.equal(output[1],'8');
  assert.equal(output[0],output[2]);assert.equal(output[3],'9');
 }
});

// Executable targets run exactly once; late and bound handles remain distinct.
test('partial invokes symbolic, bound and tag targets exactly once',()=>{
 const sources=[
  ['to q 2 +. to p /q as-verb 3 1 partial run out. p','5'],
  ['to q 2 +. to p /q tag.to-verb 3 1 partial run out. p','5'],
  ['to q 2 +. to p /q 3 1 partial run out. p','5'],
  ['to q 7. to save /q as-verb 0 partial. save to q 8. to p run out. p','8'],
  ['to q 7. to save /q tag.to-verb 0 partial. save to q 8. to p run out. p','7'],
  ['to q 2 +. to p 3 1 /q tag.to-verb block.partial run out. p','5'],
  ['to q 2 +. to p /q as-verb 3 1 partial >b $b run out $b run out. p','55'],
  ['to p /dup as-verb 3 1 partial run + out. p','6'],
 ];
 for(const [source,expected] of sources){
  for(const l9 of ['0','1']){
   const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd:root,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:l9,INOX_FULL:'0',INOX_L9:'0'}});
   assert.equal(r.status,0,source+' '+r.stdout+r.stderr);
   assert.equal(r.stdout.replace('cli-stdlib.nox (basic old-school) loaded',''),expected,source);
  }
  for(const reader of [false,true]){
   const vm=fresh(reader),out=[];vm.primitive('out',v=>out.push(String(v.pop().value)));
   vm.evaluate(source);assert.equal(out.join(''),expected,source);
   assert.equal(vm.DSP,0);assert.equal(vm.CSP,0);assert.equal(vm.control.filter(f=>f.scopes!==undefined).length,0);
  }
 }
});
test('box reads, mutation and captures preserve shared mutable Cell identity',()=>{
 const cases=[
  ['7 box at out','7'],
  ['"hello" box at out','hello'],
  ['7 box >b $b >a 9 $b at! $a at out $b at out','99'],
  ['7 box >b "new" $b at! $b at out','new'],
  ['7 box >b $b { at } attach >read $b { dup at 1 + swap at! } attach >inc $read run out $inc run $read run out $inc run $read run out','789'],
  ['7 box >b { at } $b 1 partial >read 12 $b at! $read run out','12'],
  ['7 :value box at name-of out','value'],
  ['7 box >b $b class-of out if: $b a-box? then: { 1 } else: { 0 }; out','box1'],
  ['7 box drop 9 out','9'],
 ];
 for(const [body,expected] of cases){
  const source='to p '+body+'. p';
  for(const l9 of ['0','1']){
   const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd:root,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:l9,INOX_FULL:'0',INOX_L9:'0'}});
   assert.equal(r.status,0,source+' '+r.stdout+r.stderr);
   assert.equal(r.stdout.replace('cli-stdlib.nox (basic old-school) loaded',''),expected,source);
  }
  for(const reader of [false,true]){
   const vm=fresh(reader),out=[];vm.primitive('out',v=>out.push(String(v.pop().value)));
   vm.evaluate(source);assert.equal(out.join(''),expected,source);
   assert.equal(vm.DSP,0);assert.equal(vm.CSP,0);assert.equal(vm.control.filter(f=>f.scopes!==undefined).length,0);
  }
 }
});

// Historical fast mode must resolve zero-address verb instructions too.
test('historical fast partial preserves late and bound verb targets',()=>{
 for(const [conversion,expected] of [['as-verb','8'],['tag.to-verb','7']]){
  const source='to q 7. to save /q '+conversion+' 0 partial. save to q 8. to p true fast! drop run out. p';
  for(const l9 of ['0','1']){
   const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd:root,encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:l9,INOX_FULL:'0',INOX_L9:'0'}});
   assert.equal(r.status,0,r.stdout+r.stderr);
   assert.equal(r.stdout.replace('cli-stdlib.nox (basic old-school) loaded',''),expected);
  }
 }
});
