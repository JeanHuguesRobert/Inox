// #42 — LeanString assignment ownership regression in a disposable native VM.
// Run after npm run build; Linux, C++17 compiler. No production test hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-lean-regression-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args,timeout=45000){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp');
  const original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  // Test actual LeanString ownership in the generated native runtime.
  const probe=`
  if( strcmp(source,"lean-assignment-probe")==0 ){
    auto require = [](bool ok,const char* name){
      if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}
      printf("PASS %s\\n",name);
    };
    {
      LeanString x("abcdef"); x=x;
      require(strcmp(x.c_str(),"abcdef")==0,"self assignment");
    }
    {
      LeanString x("abcdef"); const char* p=x.c_str()+2; x=p;
      require(strcmp(x.c_str(),"cdef")==0,"interior pointer assignment");
    }
    {
      LeanString x("abc"); x=x.c_str();
      require(strcmp(x.c_str(),"abc")==0,"same native pointer assignment");
    }
    {
      LeanString x("abc"); LeanString y(x); x=y;
      require(strcmp(x.c_str(),"abc")==0 && strcmp(y.c_str(),"abc")==0,"shared source");
    }
    {
      LeanString x("abc"); LeanString y("def"); x=y;
      require(strcmp(x.c_str(),"def")==0 && strcmp(y.c_str(),"def")==0,"distinct source");
    }
    {
      LeanString x("abc"); x=""; x=x;
      require(strcmp(x.c_str(),"")==0,"empty source");
    }
    fflush(stdout);_exit(0);
  }
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  const exe=path.join(tmp,'probe');
  run(process.env.CXX||'g++',['-std=c++17','-O2','-DINOX_FAST',source,'-o',exe]);
  const result=run(exe,['-e','lean-assignment-probe']);
  assert.equal((result.match(/PASS /g)||[]).length,6,result);
  console.log(result);
  console.log('LeanString assignment: 6/6');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
