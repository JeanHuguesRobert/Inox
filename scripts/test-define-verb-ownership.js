// #42: dynamic definition ownership and source preservation.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-define-verb-ownership-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  const probe=`
  {
    for(int shared=0;shared<2;shared++){
      for(int mode=0;mode<2;mode++){
        Tag name=tag(shared?(mode?"define-shared-ref":"define-shared-int"):(mode?"define-sole-ref":"define-sole-int"));
        Area block=allocate_area(tag_block,2*size_of_cell);
        Area child=mode?stack_preallocate(1):0;
        if(mode)set(block,type_reference,tag_stack,child);
        else set(block,type_integer,tag_integer,42);
        if(shared)area_lock(block);
        int depth=(TOS-ACTOR_data_stack)/ONE;
        int control_depth=(CSP-ACTOR_control_stack)/ONE;
        push_integer(123);
        push_tag(name);push_reference(block);primitive_define_verb();
        require((TOS-ACTOR_data_stack)/ONE==depth+1&&value_of(TOS)==123,"define preserves preceding operand");
        if(shared){
          require(area_ref_count(block)==1&&value_of(block)==(mode?child:42),"define preserves shared source block");
          if(mode)require(area_ref_count(child)==2,"definition and source own captured reference");
          drop();push_reference(block);area_lock(block);IP=0;primitive_block_run();run();
          require(value_of(TOS)==(mode?child:42),"source remains runnable");
          drop();release_area_reference(block);
        }else{
          require(info_of(block)==0,"sole source block released");
          drop();
        }
        require(info_of(block)==0,"source block no longer retained");
        if(mode)require(area_ref_count(child)==1,"eternal dictionary owns capture");
        IP=0;push_tag(name);primitive_tag_run();run();
        require(IP==0&&(CSP-ACTOR_control_stack)/ONE==control_depth,"registered definition returns");
        require((TOS-ACTOR_data_stack)/ONE==depth+1&&value_of(TOS)==(mode?child:42),"registered definition returns value");
        drop();
        if(mode)require(area_ref_count(child)==1,"dictionary capture remains live");
      }
    }
  }
`;
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS define verb ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  fs.writeFileSync(source,original.replace(marker,marker+`
    if(strcmp(source,"define-verb-ownership-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS define verb ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','define-verb-ownership-probe']));
  }
  console.log('Define verb ownership: 4 scenarios per runtime (12 total)');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
