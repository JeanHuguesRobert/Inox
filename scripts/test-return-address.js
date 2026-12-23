// #42 — Native return address regression in a disposable native VM.
// Run after npm run build; Linux, C++17 compiler. No production test hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-return-regression-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args,timeout=45000){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp');
  const original=fs.readFileSync(process.argv[2]||source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  // A continuation's name is metadata, not an instruction selector.
  const probe=`
  if( strcmp(source,"return-address-probe")==0 ){
    auto require = [](bool ok,const char* name){
      if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}
    };
    Cell saved_ip=IP, saved_csp=CSP, saved_tos=TOS;
    Cell next=definition_of(tag("noop"));
    const char* names[]={"forget-it","forget-locals","forget-parameters","forget-control"};
    for(const char* label:names){
      for(int kind=0;kind<3;++kind){
        defer(tag(label),next);
        if(kind==0)primitive_return();
        else if(kind==1){push_boolean(1);primitive_return_if();}
        else {push_boolean(0);primitive_return_unless();}
        require(IP==next,"return follows stored address");
        require(CSP==saved_csp,"return consumes exactly one frame");
        require(TOS==saved_tos,"return preserves data balance");
        IP=saved_ip;
      }
    }
    printf("PASS 12 named continuation cases\\n");
    fflush(stdout);_exit(0);
  }
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  for(const flags of [[],['-DINOX_FAST']]){
    const exe=path.join(tmp,'probe');
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    const result=run(exe,['-e','return-address-probe']);
    assert.match(result,/PASS 12 named continuation cases/);
    console.log((flags.length?'Static fast: ':'Checked: ')+result.trim());
  }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
