// #42: block invocation and range binding ownership.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-block-range-ownership-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  const probe=`
  {
    for(int op=0;op<2;op++){
      for(int shared=0;shared<2;shared++){
        for(int mode=0;mode<2;mode++){
          Area block=allocate_area(tag_block,2*size_of_cell);
          Area child=mode?stack_preallocate(1):0;
          if(mode)set(block,type_reference,tag_stack,child);
          else set(block,type_integer,tag_integer,42);
          if(shared)area_lock(block);
          int depth=(TOS-ACTOR_data_stack)/ONE;
          int control_depth=(CSP-ACTOR_control_stack)/ONE;
          IP=0;
          push_reference(block);
          if(op==0)primitive_block_run();else primitive_run();
          run();
          require(IP==0&&(CSP-ACTOR_control_stack)/ONE==control_depth,"block returns to original continuation");
          require((TOS-ACTOR_data_stack)/ONE==depth+1&&value_of(TOS)==(mode?child:42),"block yields value");
          if(shared){
            require(area_ref_count(block)==1,"block consumes invocation owner");
            if(mode)require(area_ref_count(child)==2,"shared block retains its literal");
          }else{
            require(info_of(block)==0,"sole block reclaimed on return");
            if(mode)require(area_ref_count(child)==1,"returned reference survives block destruction");
          }
          drop();
          if(shared)release_area_reference(block);
          require(info_of(block)==0,"last block owner reclaimed");
          if(mode)require(info_of(child)==0,"literal last owner reclaimed");
        }
      }
    }
    for(int op=0;op<2;op++){
      for(int shared_range=0;shared_range<2;shared_range++){
        for(int shared_child=0;shared_child<2;shared_child++){
          Area child=stack_preallocate(1);
          Cell item=allocate_cell();
          new_bound_range(item,range_type_but,0);
          Area range=reference_of(item);
          reset(item);cell_free(item);
          if(shared_child)area_lock(child);
          if(shared_range)area_lock(range);
          Cell base=TOS;
          push_reference(child);push_reference(range);
          if(op==0)primitive_range_over();else primitive_at();
          require(TOS==base+ONE&&reference_of(TOS)==range,"binding returns owned range");
          require(range_get_binding(range)==child&&area_ref_count(child)==1+shared_child,"binding transfers exactly one owner");
          require(area_ref_count(range)==1+shared_range,"binding preserves range aliases");
          drop();
          if(shared_range){
            require(area_ref_count(range)==1&&area_ref_count(child)==1+shared_child,"shared range keeps binding");
            release_area_reference(range);
          }
          require(info_of(range)==0,"range reclaimed");
          if(shared_child){
            require(area_ref_count(child)==1,"binding released exactly once");
            release_area_reference(child);
          }
          require(info_of(child)==0,"binding last owner reclaimed");
        }
      }
    }
  }
`;
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS block and range ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  fs.writeFileSync(source,original.replace(marker,marker+`
    if(strcmp(source,"block-range-ownership-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS block and range ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','block-range-ownership-probe']));
  }
  console.log('Block and range ownership: 16 scenarios per runtime (48 total)');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
