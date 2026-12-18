// Same Inox sources, independent runtimes. Linux /usr/bin/time required.
// First build the reference (npm run build) and extract C++ from that build.
// Compile the same generated C++ with -O2, and with -O2 -DINOX_FAST.
// node scripts/bench-runtime-parity.js DYNAMIC_EXE STATIC_EXE [cold|loop|calls|collection|all]
// INOX_BENCH_NATIVE_BATCH=100 amortizes native clock granularity;
// INOX_BENCH_WARMUP=1 separates warmup from measured samples.
// No output files or dependencies: redirect JSON to a unique file if desired.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import os from 'node:os';
import {VM} from '../experiments/javascript-inox/toy-runner.js';
const root=fileURLToPath(new URL('..',import.meta.url));
const self=fileURLToPath(import.meta.url);
const samples=3;
function setting(name,fallback,max){
  const n=Number(process.env[name]??fallback);
  assert.ok(Number.isInteger(n)&&n>=0&&n<=max,name);
  return n;
}
const nativeBatch=setting('INOX_BENCH_NATIVE_BATCH',1,1000);
assert.ok(nativeBatch>0);
const warmup=setting('INOX_BENCH_WARMUP',0,3);
const cases={
  cold:{source:'42',expected:42,iterations:0},
  loop:{source:'to bench-work 0 while: { dup 10000 < } do: { 1 + };.',expected:10000,iterations:10000},
  calls:{source:'to add-one 1 + . to bench-work 0 while: { dup 5000 < } do: { add-one };.',expected:5000,iterations:5000},
  collection:{source:'to bench-work 0 :stack make.extensible-object >s 0 while: { dup 5000 < } do: { dup $s stack.push 1 + }; drop 4999 $s stack.fetch.',expected:4999,iterations:5000},
};
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const digest=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
if(process.argv[2]==='--js-worker'){
  const name=process.argv[3], c=cases[name];
  assert.ok(c);
  const vm=new VM({maxSteps:2000000});
  if(name==='cold'){
    assert.deepEqual(vm.evaluate(c.source),[c.expected]);
    console.log(JSON.stringify({result:c.expected}));
  }else{
    vm.evaluate(c.source);
    const measurements=[];
    for(let i=0;i<samples+warmup;i++){
      const before=vm.cells.length,t=performance.now();
      vm.invoke('bench-work');
      const ms=performance.now()-t;
      const result=vm.pop().value;
      assert.equal(result,c.expected);assert.equal(vm.DSP,0);assert.equal(vm.CSP,0);
      measurements.push({result,ms,retainedCells:vm.cells.length-before,instructions:vm.steps});
    }
    console.log(JSON.stringify(measurements));
  }
  process.exit(0);
}
const [dynamic,staticFast,selected='all']=process.argv.slice(2);
assert.ok(dynamic&&staticFast&&(selected==='all'||cases[selected]),'Expected DYNAMIC_EXE STATIC_EXE [cold|loop|calls|collection|all]');
const configs=[
  ['ts-normal',process.execPath,['bin/inox.js'],'false fast! drop ',0],
  ['ts-fast',process.execPath,['bin/inox.js'],'true fast! drop ',1],
  ['cpp-normal',resolve(dynamic),[],'false fast! drop ',0],
  ['cpp-fast',resolve(dynamic),[],'true fast! drop ',1],
  ['cpp-static',resolve(staticFast),[],'',1],
  ['javascript',process.execPath,[self,'--js-worker'],null,null],
];
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0',INOX_NATIVE_HOST_EVENTS:'0'};
function execute(config,name){
  const [id,cmd,args,prefix,mode]=config,c=cases[name];
  const batch=id.startsWith("cpp-")&&name!=="cold"?nativeBatch:1;
  let argv;
  if(prefix===null)argv=[...args,name];
  else{
    const state='fast? out "|" out ';
    const work=batch===1?'bench-work':'bench-batch';
    const definition=batch===1?'':' to bench-batch 0 '+Array(batch).fill('bench-work +').join(' ')+' .';
    const code=name==='cold'?prefix+state+c.source+' out':c.source+definition+' to measure now >start '+work+' now $start - >elapsed out "|" out $elapsed out "\\n" out. '+prefix+state+'"\\n" out '+Array(samples+warmup).fill('measure').join(' ');
    argv=[...args,'-e',code];
  }
  const t=performance.now();
  const p=spawnSync('/usr/bin/time',['-f','__INOX_TIME__ %M %U %S',cmd,...argv],{cwd:root,env,encoding:'utf8',timeout:25000,maxBuffer:1024*1024});
  const wallMs=performance.now()-t;
  assert.ifError(p.error);assert.equal(p.status,0,`${id}/${name}: ${p.stdout} ${p.stderr}`);
  const match=p.stderr.match(/__INOX_TIME__ (\d+) ([\d.]+) ([\d.]+)/);assert.ok(match,p.stderr);
  const memory={peakRssKiB:Number(match[1]),cpuUserS:Number(match[2]),cpuSystemS:Number(match[3])};
  const stdout=p.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,'').trim();
  let measurements;
  if(prefix===null){
    const output=JSON.parse(stdout);measurements=name==='cold'?[output]:output;
  }else if(name==='cold'){
    assert.equal(stdout,`${mode?1:""}|${c.expected}`,id);measurements=[{result:c.expected}];
  }else{
    const [state,...lines]=stdout.split('\n');assert.equal(state,`${mode?1:""}|`,id);
    measurements=lines.map(line=>{const [result,ms]=line.split('|').map(Number);assert.equal(result,c.expected*batch,id);assert.ok(Number.isFinite(ms)&&ms>=0,id);return {result,ms:ms/batch,batchMs:ms,batch};});
    assert.equal(measurements.length,samples+warmup,id);
  }
  return {wallMs,...memory,batch,warmupMeasurements:name==='cold'?[]:measurements.slice(0,warmup),measurements:name==='cold'?measurements:measurements.slice(warmup)};
}
const manifest={kind:'manifest',revision:spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim(),date:new Date().toISOString(),host:os.hostname(),arch:os.arch(),cpus:os.cpus().length,node:process.version,profile:'minimal; checked results; native optimization flags supplied by caller',hashes:{reference:digest(resolve(root,'builds/inox.js')),dynamic:digest(resolve(dynamic)),staticFast:digest(resolve(staticFast)),javascript:digest(resolve(root,'experiments/javascript-inox/toy-runner.js')),bootstrap:digest(resolve(root,'lib/bootstrap.nox')),runner:digest(self)},samples,warmup,nativeBatch,cases};
console.log(JSON.stringify(manifest));
for(const name of selected==='all'?Object.keys(cases):[selected]){
  for(const config of configs){
    const runs=Array.from({length:name==='cold'?samples:1},()=>execute(config,name));
    const values=name==='cold'?runs.map(r=>r.wallMs):runs[0].measurements.map(m=>m.ms);
    console.log(JSON.stringify({kind:'result',workload:name,runtime:config[0],medianMs:median(values),peakRssKiB:Math.max(...runs.map(r=>r.peakRssKiB)),runs}));
  }
}
