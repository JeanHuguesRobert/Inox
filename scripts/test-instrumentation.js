// #42: independent measurement and reservation policy, identical dispatch probes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-instrumentation-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args,input='',timeout=45000){
  const r=spawnSync(cmd,args,{cwd:tmp,env,input,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
const probe=`
  {
    actor_save_context();
    Cell previous=ACTOR;
    Cell fresh=make_actor(0);
    actor_restore_context(fresh);
    Cell data=ACTOR_data_stack,control=ACTOR_control_stack;
    Cell code=allocate_cells(129);
    for(int ii=0;ii<64;ii++){
      set(code+2*ii*ONE,type_integer,tag_integer,42);
      set(code+(2*ii+1)*ONE,type_primitive,tag("drop"),0);
    }
    set_return_cell(code+128*ONE);
    int before=instructions_total;
    IP=code;defer(tag_run,0);run();
    require(IP==0&&TOS==data&&CSP==control,"all instructions and return executed");
    require(ACTOR_data_stack==data&&ACTOR_control_stack==control,"no periodic relocation on fresh 100-Cell stacks");
    require(instructions_total-before==(instructions_instrumented?129:0),"exact count including last return, or no count");
    primitive_instructions();
    require(instructions_instrumented?(type_of(TOS)==type_integer&&value_of(TOS)==instructions_total):is_a_void(TOS),"measurement primitive contract");
    drop();
    reserve_actor_stack(false,2000);reserve_actor_stack(true,2000);
    require(ACTOR_data_stack!=data&&ACTOR_control_stack!=control,"explicit relocation remains available");
    actor_restore_context(previous);
    release_area_reference(fresh);
  }
`;
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  for(const [name,file,enabled] of [['production','builds/inox.js',false],['instrumented','builds/instrumented/inox.js',true]]){
    const js=fs.readFileSync(path.join(root,file),'utf8');
    assert.equal(js.includes('instructions_total++;'),enabled,'generated JS counter presence');
    assert.ok(js.includes('const instructions_instrumented = '+enabled+';'));
    const body=probe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
    fs.writeFileSync(path.join(tmp,'probe.mjs'),js+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+body+'\nconsole.log("PASS '+name+'");process.exit(0);\n');
    fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
    console.log(run(process.execPath,['driver.mjs']));
  }
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),cpp=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(cpp.split(marker).length,2);
  assert.match(cpp,/#ifdef INOX_INSTRUMENTED\s+instructions_total\+\+;\s+#endif/);
  fs.writeFileSync(source,cpp.replace(marker,marker+`
    if(strcmp(source,"instrumentation-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS instrumentation\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [name,flags] of [['normal',[]],['normal-instrumented',['-DINOX_INSTRUMENTED']],['fast',['-DINOX_FAST']],['fast-instrumented',['-DINOX_FAST','-DINOX_INSTRUMENTED']]]){
    const exe=path.join(tmp,name);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(name+' '+run(exe,['-e','instrumentation-probe']));
    const repl=run(exe,[],'');
    assert.equal(repl.includes('Mips to start REPL'),name.includes('instrumented'),'startup MIPS flag');
  }
  console.log('Instrumentation and reservation: 6 build variants PASS');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
