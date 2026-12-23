// #42: actual last-owner destruction, with disposable instrumented runtimes.
// Do not expose private VM internals as production test primitives.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-destruction-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args,timeout=45000){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  // Append probes after module initialization, not before bootstrap.
  const js=fs.readFileSync(path.join(root,'builds/inox.js'),'utf8');
  const jsProbe=`
  const requireProbe=(ok,name)=>{if(!ok)throw Error('FAIL '+name); console.log('PASS '+name);};
  {
    const host={sentinel:42};
    const a=make_proxy(host);
    const c=allocate_cell(),d=allocate_cell();
    set_proxy_cell(c,a);copy_cell(c,d);
    clear(c);
    requireProbe(area_ref_count(a)===1 && all_proxied_objects_by_id.get(a)===host,'shared proxy survives');
    clear(d);
    requireProbe(!all_proxied_objects_by_id.has(a),'last proxy releases host map');
    requireProbe(info_of(a)===0 && area_is_free(a),'last proxy frees area');
    cell_free(c);cell_free(d);
  }
  {
    const c=allocate_cell();
    const child=stack_preallocate(1), ext=reference_of(child);
    new_bound_range(c,range_type_to,child);
    release_area_reference(child);
    const range=value_of(c);
    clear(c);
    requireProbe(info_of(range)===0 && info_of(child)===0 && info_of(ext)===0,'range destroys sole binding recursively');
    cell_free(c);
  }
  {
    const c=allocate_cell();
    const text=lean_str_new_from_native("Hello world");
    new_bound_range(c,range_type_but,text);
    const range=value_of(c);
    range_set_low(range,0);range_set_high(range,11);
    const before=area_ref_count(text);
    const result=cell_as_text(c);
    requireProbe(result==="Hello world","whole range text");
    requireProbe(area_ref_count(text)===before,"whole range conversion balances source references");
    clear(c);lean_str_free(text);cell_free(c);
  }
  process.exit(0);
  `;
  // Importing the copy avoids the module's direct CLI path.
  fs.writeFileSync(path.join(tmp,'probe.mjs'),js+'\n'+jsProbe);
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  const jsResult=run(process.execPath,['driver.mjs']);
  assert.equal((jsResult.match(/PASS /g)||[]).length,6,jsResult);
  console.log(jsResult);
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp');
  const original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  const probe=`
  if( strcmp(source,"area-destruction-probe")==0 ){
    auto require = [](bool ok,const char* name){
      if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}
      printf("PASS %s\\n",name);
    };
    Cell c=allocate_cell(),d=allocate_cell();
    Area child=stack_preallocate(1),ext=reference_of(child);
    new_bound_range(c,range_type_to,child);
    release_area_reference(child);
    Area range=value_of(c);
    copy_cell(c,d);clear(c);
    require(area_ref_count(range)==1&&area_ref_count(child)==1,"shared range survives");
    clear(d);
    require(info_of(range)==0&&info_of(child)==0&&info_of(ext)==0,"range destroys sole binding recursively");
    // Text bytes can look like a reference Cell, but are never references.
    Area victim=stack_preallocate(1);
    Area text=allocate_area(tag_text,2*size_of_cell);
    set(text,type_reference,tag_stack,victim);
    set(c,type_reference,tag_text,text);
    clear(c);
    require(info_of(text)==0&&area_is_busy(victim)&&area_ref_count(victim)==1,"raw text bytes are not object references");
    release_area_reference(victim);
    // Shared and last box owner.
    child=stack_preallocate(1);ext=reference_of(child);
    set(c,type_reference,tag_stack,child);set_box(d,c);
    Area box=value_of(d);
    copy_cell(d,c);clear(c);
    require(area_ref_count(box)==1&&area_ref_count(child)==1,"shared box survives");
    clear(d);
    require(info_of(box)==0&&info_of(child)==0&&info_of(ext)==0,"box destroys payload recursively");
    // Ordinary object owning a child.
    child=stack_preallocate(1);ext=reference_of(child);
    Area object=allocate_area(tag_stack,2*size_of_cell);
    set(object,type_integer,tag_stack,2);
    set(object+ONE,type_reference,tag_stack,child);
    set(c,type_reference,tag_stack,object);clear(c);
    require(info_of(object)==0&&info_of(child)==0&&info_of(ext)==0,"object destroys members recursively");
    Area source_text=lean_str_new_from_native("Hello world");
    new_bound_range(c,range_type_but,source_text);
    range=value_of(c);
    range_set_low(range,0);range_set_high(range,11);
    int before=area_ref_count(source_text);
    {
      Text result=cell_as_text(c);
      require(strcmp(result.c_str(),"Hello world")==0,"whole range text");
    }
    require(area_ref_count(source_text)==before,"whole range conversion balances source references");
    range_set_high(range,5);
    {
      Text result=cell_as_text(c);
      require(strcmp(result.c_str(),"Hello")==0,"partial range text");
      require(area_ref_count(ptr_to_cell(result.c_str()))==1,"partial range result owns exactly one reference");
    }
    clear(c);lean_str_free(source_text);
    cell_free(c);cell_free(d);
    fflush(stdout);_exit(0);
  }
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    const result=run(exe,['-e','area-destruction-probe']);
    assert.equal((result.match(/PASS /g)||[]).length,10,result);
    console.log(profile+' '+result);
  }
  console.log('Area destruction: 26/26');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
