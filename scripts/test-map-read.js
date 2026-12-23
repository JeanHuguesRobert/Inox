// #42: map reads respect forwarding headers, tag values and ownership.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-map-read-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  const probe=`
  {
    Cell base=TOS;
    Tag key=tag("map-probe-key"), alias=tag("map-probe-alias");
    for(int layout=0;layout<2;layout++){
      for(int shared=0;shared<2;shared++){
        for(int op=0;op<4;op++){
          Area a=layout?stack_preallocate(2):stack_allocate(2);
          Area child=stack_preallocate(1);
          Cell item=allocate_cell();
          set(item,type_reference,key,child);stack_push(a,item);cell_free(item);
          if(shared)area_lock(a);
          if(op==0){
            push_reference(a);primitive_map_length();
            require(TOS==base+ONE&&value_of(TOS)==1,"map length counts entries, not backing address");
          }else{
            push_tag(key);
            if(op==2)set_name(TOS,alias);
            push_reference(a);
            if(op==3)primitive_map_nice_get();else primitive_map_get();
            require(TOS==base+ONE&&is_a_reference(TOS)&&reference_of(TOS)==child,"map lookup returns owned value by tag value");
            require(area_ref_count(child)==(shared?2:1),"map lookup reference count");
          }
          drop();
          if(shared){
            require(area_ref_count(a)==1&&stack_length(a)==1&&area_ref_count(child)==1,"map reads preserve shared receiver");
            release_area_reference(a);
          }
          require(info_of(a)==0&&info_of(child)==0,"map reads release sole owner");
        }
      }
      Area empty=layout?stack_preallocate(1):stack_allocate(1);
      push_reference(empty);primitive_map_length();
      require(TOS==base+ONE&&value_of(TOS)==0,"empty map length");
      drop();require(info_of(empty)==0,"empty map released");
    }
  }
`;
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS map read ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  fs.writeFileSync(source,original.replace(marker,marker+`
    if(strcmp(source,"map-read-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS map read ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','map-read-probe']));
  }
  console.log('Map read ownership: 18 scenarios per runtime (54 total)');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
