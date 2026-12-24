// #42 — Regression for discontiguous malloc-backed native Cell storage.
// Generate with npm run build; run on Windows in an x86 MSVC developer shell.
// --prepare DIR generates the disposable probe in DIR/builds on any host.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root = fileURLToPath(new URL('..', import.meta.url));
const prepareOnly = process.argv[2] === '--prepare';
assert.ok(prepareOnly ? process.argv.length === 4 : process.platform === 'win32',
  'Use --prepare DIR or run in an x86 MSVC developer shell on Windows');
const tmp = prepareOnly ? path.resolve(process.argv[3]) : fs.mkdtempSync(path.join(os.tmpdir(), 'inox-malloc-boundary-'));
const env = {...process.env, INOX_FULL:'0', INOX_WITH_L9:'0', INOX_L9:'0', INOX_SMOKE:'0', INOX_TEST:'0'};
function run(cmd,args,timeout=60000){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
  assert.ifError(r.error); assert.equal(r.status,0,r.stdout+'\n'+r.stderr); return r.stdout;
}
try {
  fs.mkdirSync(tmp,{recursive:true});
  fs.cpSync(path.join(root,'lib'),path.join(tmp,'lib'),{recursive:true,errorOnExist:true,force:false});
  fs.mkdirSync(path.join(tmp,'builds'));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds','inox.cpp');
  const original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  const probe=String.raw`
#ifdef INOX_USE_MALLOC
  if(strcmp(source,"malloc-bulk-boundary")==0 || strcmp(source,"malloc-single-boundary")==0){
    const bool single=strcmp(source,"malloc-single-boundary")==0;
    auto require=[](bool ok,const char* message){
      if(!ok){fprintf(stderr,"FAIL %s\n",message); _Exit(6);}
    };
    const Cell old_end=the_previous_chunk_area;
    const Cell old_limit=old_end-2*ONE;
    if(the_cell_limit<=old_limit){
      require(allocate_area(tag_stack,8*1024*1024)!=0,"independent malloc area");
    }
    require(the_cell_limit>old_limit,"independent area must extend diagnostic envelope");
    require(the_next_free_cell<=old_limit,"initial raw cursor is within chunk");
    require(name_of(old_limit)==tag_void,"initial first sentinel");
    require(name_of(old_limit+ONE)==the_tag_for_dynamic_area_size,"initial second sentinel");
    const Cell envelope=the_cell_limit;
    Cell previous=0;
    if(single){
      while(the_first_free_cell!=0)allocate_cell();
      const Count remaining=old_limit-the_next_free_cell;
      if(remaining>0){
        previous=allocate_cells(remaining)+(remaining-1)*ONE;
        set_integer(previous,17);
      }
      require(the_next_free_cell==old_limit,"exact physical fill");
    }
    const Count n=single ? 1 : old_limit-the_next_free_cell+ONE;
    const Cell c=single ? allocate_cell() : allocate_cells(n);
    // Check bounds before writing: on the old implementation this is the red test.
    require(c>=old_end,"allocation must move beyond the old physical chunk");
    require(the_previous_chunk_area>old_end,"new raw chunk recorded");
    const Cell new_limit=the_previous_chunk_area-2*ONE;
    require(c+n*ONE<=new_limit,"returned cells fit inside new physical chunk");
    require(the_next_free_cell==c+n*ONE,"raw cursor agrees with allocation");
    require(the_cell_limit>=envelope && the_cell_limit>=the_previous_chunk_area,"diagnostic envelope preserved");
    require(old_limit+to_cell(area_size(old_end))==c,"old gap header reaches new chunk");
    require(name_of(new_limit)==tag_void,"new first sentinel");
    require(name_of(new_limit+ONE)==the_tag_for_dynamic_area_size,"new second sentinel");
    for(Count j=0;j<n;j++)set_integer(c+j*ONE,42);
    require(value_of(c+(n-1)*ONE)==42,"last cell can be written and read");
    if(previous)require(value_of(previous)==17,"old raw data preserved");
    printf("PASS %s (%d cells)\n",source,(int)n);
    fflush(stdout); return 0;
  }
#endif
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  if(prepareOnly){console.log(source);}
  else {
    for(const mode of ['checked','fast']){
      const exe=path.join(tmp,mode+'.exe');
      run('cl',['/nologo','/utf-8','/O2','/EHsc','/std:c++latest',...(mode==='fast'?['/DINOX_FAST']:[]),source,'/Fe:'+exe]);
      for(const test of ['malloc-bulk-boundary','malloc-single-boundary']){
        const result=run(exe,['-e',test]); assert.ok(result.includes('PASS '+test),result);
        console.log(mode+': '+result.trim());
      }
    }
  }
}finally{if(!prepareOnly)fs.rmSync(tmp,{recursive:true,force:true});}
