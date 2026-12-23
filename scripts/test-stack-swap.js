// #42: stack.swap must exchange payload Cells and consume its receiver.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-stack-swap-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  const probe=`
    Cell base=TOS;
    for(int extended=0;extended<2;extended++){
      for(int nice=0;nice<2;nice++){
        for(int shared=1;shared>=0;shared--){
          Area a=extended?stack_preallocate(3):stack_allocate(3);
          Area backing=extended?reference_of(a):a;
          Cell item=allocate_cell();
          Area child=stack_preallocate(1);
          set(item,type_integer,tag_integer,11);stack_push(a,item);
          set(item,type_reference,tag_stack,child);stack_push(a,item);
          set(item,type_integer,tag_integer,33);stack_push(a,item);
          cell_free(item);
          if(shared)area_lock(a);
          push_reference(a);
          if(nice)primitive_stack_swap_nice();else primitive_stack_swap();
          require(TOS==base,"swap consumes receiver");
          if(shared){
            require(value_of(backing)==3,"swap preserves length header");
            require(value_of(backing+ONE)==11&&value_of(backing+2*ONE)==33&&reference_of(backing+3*ONE)==child,"swap exchanges last two payload Cells");
            require(area_ref_count(a)==1&&area_ref_count(child)==1,"swap preserves exact reference ownership");
            release_area_reference(a);
          }
          require(info_of(a)==0&&info_of(backing)==0&&info_of(child)==0,"swap releases last owner recursively");
        }
      }
      for(int len=0;len<2;len++){
        for(int shared=1;shared>=0;shared--){
          Area a=extended?stack_preallocate(1):stack_allocate(1);
          Area backing=extended?reference_of(a):a;
          if(len){
            Cell item=allocate_cell();
            set(item,type_integer,tag_integer,42);stack_push(a,item);cell_free(item);
          }
          if(shared)area_lock(a);
          push_reference(a);primitive_stack_swap_nice();
          require(TOS==base,"short nice swap consumes receiver");
          if(shared){
            require(area_ref_count(a)==1&&stack_length(a)==len,"short nice swap preserves stack");
            if(len)require(value_of(backing+ONE)==42,"short nice swap preserves item");
            release_area_reference(a);
          }
          require(info_of(a)==0&&info_of(backing)==0,"short nice swap releases last owner");
        }
      }
    }
`;
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS stack swap ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  fs.writeFileSync(source,original.replace(marker,marker+`
    if(strcmp(source,"stack-swap-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS stack swap ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','stack-swap-probe']));
    if(profile==='checked'){
      const r=spawnSync(exe,['-e','0 :stack make.extensible-object stack.swap'],{cwd:tmp,env,encoding:'utf8',timeout:8000});
      assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
      assert.match(r.stdout+r.stderr,/FATAL: stack.swap, stack too short/);
    }
  }
  console.log('Stack swap ownership: 16 scenarios per runtime (48 total), plus checked error');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
