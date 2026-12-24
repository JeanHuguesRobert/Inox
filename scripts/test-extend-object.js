// #42: extend-object preserves identity and consumes receiver ownership.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-extend-object-'));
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
    Tag klass=tag("extend-probe-class"), key=tag("extend-probe-key");
    for(int count=0;count<3;count++){
      for(int already=0;already<2;already++){
        for(int shared=1;shared>=0;shared--){
          Area a=allocate_area(klass,(already?1:count+1)*size_of_cell);
          Area backing=already?allocate_area(klass,(count+1)*size_of_cell):a;
          if(already)set(a,type_reference,klass,backing);
          set(backing,type_integer,already?tag_extension_length:klass,already?count:count+1);
          Area child=count?stack_preallocate(1):0;
          if(count)set(backing+ONE,type_reference,key,child);
          if(count==2)set(backing+2*ONE,type_integer,tag_integer,42);
          if(shared)area_lock(a);
          push_reference(a);primitive_extend_object();
          require(TOS==base,"extend consumes receiver");
          if(shared){
            require(area_ref_count(a)==1,"extend releases consumed receiver");
            require(area_tag(a)==klass&&is_a_reference(a),"extend preserves identity and class");
            Area ext=reference_of(a);
            require(area_tag(ext)==klass&&value_of(ext)==count,"extend preserves member count");
            if(already)require(ext==backing,"already extensible is unchanged");
            if(count)require(reference_of(ext+ONE)==child&&name_of(ext+ONE)==key&&area_ref_count(child)==1,"extend transfers member ownership");
            if(count==2)require(value_of(ext+2*ONE)==42,"extend preserves member value");
            release_area_reference(a);
            require(info_of(ext)==0,"extension released");
          }
          require(info_of(a)==0,"sole receiver released");
          if(count)require(info_of(child)==0,"child released");
        }
      }
    }
  }
`;
  // Inject a zero allocation result only into disposable generated runtimes.
  // This exercises the failure path without exhausting the host's memory.
  const failureProbe=`
  {
    Tag klass=tag("extend-failure-class"), key=tag("extend-failure-key");
    Area a=allocate_area(klass,2*size_of_cell),child=stack_preallocate(1);
    set(a,type_integer,klass,2);
    set(a+ONE,type_reference,key,child);
    area_lock(a);
    push_reference(a);
    extend_probe_fail=true;
    primitive_extend_object();
    require(area_is_busy(a)&&area_ref_count(a)==1,"failure releases consumed receiver");
    require(type_of(a)==type_integer&&value_of(a)==2,"failure preserves original header");
    require(reference_of(a+ONE)==child&&area_ref_count(child)==1,"failure preserves member");
    release_area_reference(a);
    require(info_of(a)==0&&info_of(child)==0,"failure releases remaining owner");
  }
`;
  function injectFailure(source,marker,declaration){
    const start=source.indexOf(marker);
    assert.ok(start>=0,marker);
    const tail=source.slice(start);
    const pattern=/allocate_area\(\s*klass\s*,\s*len\s*\*\s*size_of_cell\s*\)/;
    assert.match(tail,pattern);
    return source.slice(0,start)+declaration+'\n'+tail.replace(pattern,'(extend_probe_fail ? 0 : $&)');
  }
  function expectFailure(exe,args){
    const r=spawnSync(exe,args,{cwd:tmp,env,encoding:'utf8',timeout:8000});
    assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
    assert.match(r.stdout+r.stderr,/FATAL: out-of-memory/);
    assert.match(r.stdout,/PASS extension failure preserves object/);
    assert.doesNotMatch(r.stdout+r.stderr,/Assert failure|Assertion failed/);
  }
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS extend object ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  const jsFailure=failureProbe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  const jsInjected=injectFailure(fs.readFileSync(path.join(root,'builds/inox.js'),'utf8'),'function primitive_extend_object()', 'var extend_probe_fail;');
  fs.writeFileSync(path.join(tmp,'failure.mjs'),jsInjected+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsFailure+'\nrequire(process.exitCode===1,"failure status");console.log("PASS extension failure preserves object");process.exit(1);\n');
  fs.writeFileSync(path.join(tmp,'failure-driver.mjs'),'import "./failure.mjs";\n');
  expectFailure(process.execPath,['failure-driver.mjs']);

  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  const injected=injectFailure(original,'void primitive_extend_object( void ){','static bool extend_probe_fail=false;');
  fs.writeFileSync(source,injected.replace(marker,marker+`
    if(strcmp(source,"extend-failure-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(2);}};
      ${failureProbe}
      require(native_exit_status==1,"failure status");
      printf("PASS extension failure preserves object\\n");fflush(stdout);_exit(1);
    }
    if(strcmp(source,"extend-object-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS extend object ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','extend-object-probe']));
    expectFailure(exe,['-e','extend-failure-probe']);
  }
  console.log('Extend object ownership: 12 scenarios per runtime (36 total), plus 3 injected allocation failures');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
