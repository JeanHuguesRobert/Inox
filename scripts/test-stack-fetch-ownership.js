// #42 — Stack fetch ownership regression in a disposable native VM.
// Run after npm run build; Linux, C++17 compiler. No production test hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-fetch-regression-'));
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
  // Keep the receiver live until the fetched Cell has acquired its ownership.
  const probe=`
  if( strcmp(source,"stack-fetch-ownership-probe")==0 ){
    auto require = [](bool ok,const char* name){
      if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}
    };
    Cell base=TOS;
    Area a=stack_preallocate(5000), ext=reference_of(a);
    Cell item=allocate_cell();
    set(item,type_integer,tag_integer,42);stack_push(a,item);cell_free(item);
    area_lock(a);
    push_integer(0);push_reference(a);
    primitive_stack_fetch();
    require(TOS==base+ONE && value_of(TOS)==42,"fetch value");
    require(area_ref_count(a)==1,"fetch releases consumed shared receiver");
    drop();
    push_integer(0);push_reference(a);
    primitive_stack_fetch();
    require(TOS==base+ONE && value_of(TOS)==42,"sole receiver fetch");
    require(area_is_free(a) && area_is_free(ext),"sole receiver releases wrapper and extension");
    drop();
    Area b=stack_preallocate(1);
    Area child=stack_preallocate(1);
    Cell ref=allocate_cell();
    set(ref,type_reference,tag_stack,child);stack_push(b,ref);cell_free(ref);
    push_integer(0);push_reference(b);
    primitive_stack_fetch();
    require(is_a_reference(TOS)&&reference_of(TOS)==child,"reference result survives sole receiver");
    require(area_is_busy(child)&&area_ref_count(child)==1,"reference ownership transferred");
    drop();
    require(area_is_free(child),"returned child released");
    // object.@ has the same lifetime obligation with a sole owner.
    Area obj=allocate_area(tag_stack,2*size_of_cell);
    set(obj,type_integer,tag_stack,2);
    Area nested=stack_preallocate(1);
    set(obj+ONE,type_reference,tag_stack,nested);
    push_reference(obj);push_tag(tag_stack);
    primitive_object_at();
    require(is_a_reference(TOS)&&reference_of(TOS)==nested,"object.@ result survives sole receiver");
    require(area_is_busy(nested)&&area_ref_count(nested)==1,"object.@ child ownership");
    drop();
    // The VM may be the last owner of a completed actor when switching.
    Cell root=ACTOR;
    area_lock(root);
    Area retiring=make_actor(0);
    push_reference(retiring);
    primitive_switch_actor();
    require(ACTOR==retiring,"switch to retiring actor");
    push_reference(root);
    primitive_switch_actor();
    require(ACTOR==root && TOS==base,"restore root after last actor pin");
    require(info_of(retiring)==0,"retired actor payload cleared");
    printf("PASS stack fetch ownership\\n");
    fflush(stdout);_exit(0);
  }
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  const exe=path.join(tmp,'probe');
  run(process.env.CXX||'g++',['-std=c++17','-O2','-DINOX_FAST',source,'-o',exe]);
  const result=run(exe,['-e','stack-fetch-ownership-probe']);
  assert.equal((result.match(/PASS /g)||[]).length,1,result);
  console.log(result);
  console.log('Stack fetch ownership: PASS');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
