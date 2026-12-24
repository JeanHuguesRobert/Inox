// #42: terminal runtime failure must neither return nor depend on the Inox heap.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-hard-fatal-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
const run=(exe,args)=>spawnSync(exe,args,{cwd:tmp,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
function checked(r){assert.ifError(r.error);assert.equal(r.status,0,r.stdout+r.stderr);}
function terminal(r){
  assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
  assert.match(r.stdout+r.stderr,/FATAL: hard-fatal-probe/);
  assert.doesNotMatch(r.stdout+r.stderr,/RETURNED-FROM-FATAL|Assert failure|Assertion failed/);
}
const scenarios=[
  ['normal',''],
  ['bootstrap','bootstrapping=true;'],
  ['quiet','can_log=false;'],
  ['invalid-registers','TOS=0;CSP=0;IP=0;'],
];
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  const js=fs.readFileSync(path.join(root,'builds/inox.js'),'utf8');
  for(const [name,setup] of scenarios){
    fs.writeFileSync(path.join(tmp,'probe.mjs'),js+'\n'+setup+'\nFATAL("hard-fatal-probe");\nconsole.log("RETURNED-FROM-FATAL");\n');
    fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
    terminal(run(process.execPath,['driver.mjs']));console.log('PASS JS '+name);
  }
  checked(run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']));
  const source=path.join(tmp,'builds/inox.cpp'),cpp=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(cpp.split(marker).length,2);
  fs.writeFileSync(source,cpp.replace(marker,marker+scenarios.map(([name,setup])=>`
    if(strcmp(source,"hard-fatal-${name}")==0){
      ${setup}
      FATAL("hard-fatal-probe");
      printf("RETURNED-FROM-FATAL\\n");fflush(stdout);return 0;
    }`).join('\n')));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    checked(run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]));
    for(const [name] of scenarios){terminal(run(exe,['-e','hard-fatal-'+name]));console.log('PASS '+profile+' '+name);}
  }
  console.log('Hard FATAL: 12/12');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
