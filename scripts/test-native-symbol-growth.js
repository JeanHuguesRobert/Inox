// #42 — Native symbol table growth regression in a disposable native VM.
// Run after npm run build; Linux, C++17 compiler. No production test hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-symbol-regression-'));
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
  // Exercise actual table growth, not the unfinished upgrade_symbols path.
  const probe=`
  if( strcmp(source,"symbol-growth-probe")==0 ){
    auto require = [](bool ok,const char* name){
      if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}
    };
    const int initial=all_symbol_cells_capacity;
    Tag prior=tag("symbol-growth-original");
    Cell def=allocate_cell();
    register_definition(prior,def);
    Primitive marker_primitive = +[](){};
    register_primitive(prior,marker_primitive);
    int index=0;
    while(all_symbol_cells_capacity<initial*4){
      char name[64]; snprintf(name,sizeof(name),"symbol-growth-%d",index++);
      Tag id=tag(name);
      require(strcmp(tag_as_text(id).c_str(),name)==0,"new symbol text");
      require(tag(name)==id,"stable new tag");
      if(id>=all_definitions_capacity || id>=all_primitives_capacity){
        register_definition(id,def);
        register_primitive(id,marker_primitive);
        require(get_definition(id)==def,"new definition");
        require(get_primitive(id)==marker_primitive,"new primitive");
      }
    }
    require(strcmp(tag_as_text(prior).c_str(),"symbol-growth-original")==0,"old symbol text");
    require(tag("symbol-growth-original")==prior,"old tag identity");
    require(get_definition(prior)==def,"old definition");
    require(get_primitive(prior)==marker_primitive,"old primitive");
    printf("PASS two symbol table growths (%d -> %d)\\n",initial,all_symbol_cells_capacity);
    fflush(stdout);_exit(0);
  }
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  const exe=path.join(tmp,'probe');
  run(process.env.CXX||'g++',['-std=c++17','-O2','-DINOX_FAST',source,'-o',exe]);
  const result=run(exe,['-e','symbol-growth-probe']);
  assert.equal((result.match(/PASS /g)||[]).length,1,result);
  console.log(result);
  console.log('Symbol table growth: PASS');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
