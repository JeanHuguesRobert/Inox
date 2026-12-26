// #42 — Static Fast omits per-access diagnostics, not allocation limits.
// Linux native arena; run after npm run build, with CXX or g++.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
assert.equal(process.platform,'linux');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-native-arena-checks-'));
const env={...process.env,INOX_FULL:'0',INOX_WITH_L9:'0',INOX_L9:'0',INOX_SMOKE:'0',INOX_TEST:'0'};
function run(cmd,args,timeout=60000){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout,maxBuffer:32*1024*1024});
  assert.ifError(r.error); return r;
}
function success(r){assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');
  fs.mkdirSync(path.join(tmp,'builds'));
  success(run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']));
  const source=path.join(tmp,'builds/inox.cpp');
  const original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  const probe=String.raw`
#ifdef INOX_NATIVE_ARENA
  if(strcmp(source,"arena-valid")==0){
    const Cell old=allocate_cell(); set_integer(old,42);
    const size_t before=native_arena_accessible;
    const Cell extra=allocate_cells(to_cell(before));
    set_integer(extra,17); set_integer(extra+to_cell(before)-ONE,19);
    if(native_arena_accessible<=before || value_of(old)!=42 ||
       value_of(extra)!=17 || value_of(extra+to_cell(before)-ONE)!=19 ||
       ptr_to_cell(to_ptr(old))!=old)return 6;
    puts("PASS valid allocation and growth"); return 0;
  }
  if(strcmp(source,"arena-negative-address")==0){
    // Do not dereference an invalid pointer. Only Normal runs this probe.
    printf("%p\n",(void*)to_ptr(-1)); return 7;
  }
  if(strcmp(source,"arena-end-address")==0){
    printf("%p\n",(void*)to_ptr(to_cell(native_arena_accessible))); return 7;
  }
  if(strcmp(source,"arena-negative-allocation")==0){allocate_cells(-1);return 7;}
  if(strcmp(source,"arena-excess-growth")==0){native_arena_grow(native_arena_reserved+1);return 7;}
#endif
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  // The compiler's final-return diagnostic formerly inspected the Cell
  // immediately after each definition. A large source crosses an arena
  // page boundary and reproduced the failure on Linux ARM64 in Normal.
  const largeSource=path.join(tmp,'large-definitions.nox');
  fs.writeFileSync(largeSource,Array.from({length:10000},(_,i)=>
    'to f'+String(i).padStart(5,'0')+' 1 + .'
  ).join('\n')+'\n41 f09999 out\n');
  for(const mode of ['normal','fast']){
    const exe=path.join(tmp,mode);
    const flags=['-std=c++17','-O2',...(mode==='fast'?['-DINOX_FAST']:[])];
    const pre=success(run(process.env.CXX||'g++',[...flags,'-E',source]));
    const start=pre.indexOf('static inline char* to_ptr(');
    assert.ok(start>=0,'to_ptr survives preprocessing');
    const body=pre.slice(start,pre.indexOf('}',start));
    assert.equal(body.includes('invalid cell address'),mode==='normal');
    success(run(process.env.CXX||'g++',[...flags,source,'-o',exe]));
    assert.match(success(run(exe,['-e','arena-valid'])),/PASS valid allocation and growth/);
    assert.equal(success(run(exe,[largeSource])),
      'cli-stdlib.nox (basic old-school) loaded42',
      mode+': compile 10000 distinct definitions and call last');
    const failures=[['arena-negative-allocation','allocation exceeds arena'],['arena-excess-growth','capacity exhausted']];
    if(mode==='normal')failures.push(['arena-negative-address','invalid cell address'],['arena-end-address','invalid cell address']);
    for(const [test,message] of failures){
      const r=run('sh',['-c','ulimit -c 0; exec "$@"','sh',exe,'-e',test]);
      assert.equal(r.signal,'SIGABRT',r.stdout+'\n'+r.stderr);
      assert.ok(r.stderr.includes('Inox native arena: '+message),r.stderr);
    }
    console.log(mode+': PASS valid growth, '+failures.length+' intended fatal boundaries; per-access check '+(mode==='normal'?'present':'compiled out'));
  }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
