// 2026-11-27 — native extraction is not native compilation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-target-regression-'));
const env={...process.env,INOX_FULL:'0',INOX_WITH_L9:'0',INOX_L9:'0',INOX_TEST:'0'};
try{
 // A disposable source fixture exercises native-only lexical boundaries.
 fs.mkdirSync(path.join(tmp,'lib'));
 for(const name of fs.readdirSync(path.join(root,'lib'))){
   if(name!=='inox.ts')fs.symlinkSync(path.join(root,'lib',name),path.join(tmp,'lib',name));
 }
 const nativeProbe = [
   '/*c{',
   'const int extraction_global = 7;',
   'static int extraction_native_probe(){',
   '  const int extraction_status = extraction_global;',
   '  const size_t extraction_size = sizeof(int);',
   '  const auto extraction_auto = extraction_status;',
   '  return extraction_auto + (int)extraction_size;',
   '}',
   '}*/',
 ].join('\n');
 fs.writeFileSync(path.join(tmp,'lib','inox.ts'),fs.readFileSync(path.join(root,'lib','inox.ts'),'utf8')+'\n'+nativeProbe+'\n');
 fs.mkdirSync(path.join(tmp,'builds'));
 const run=args=>spawnSync(process.execPath,[path.join(root,'builds/inox.js'),...args],{cwd:tmp,env,encoding:'utf8',input:'',timeout:20000});
 const repl=run([]);
 assert.equal(repl.status,0,repl.stderr);
 assert.match(repl.stdout,/ok /);
 assert.deepEqual(fs.readdirSync(path.join(tmp,'builds')),[]);
 const generated=run(['--build-targets']);
 assert.equal(generated.status,0,generated.stderr);
 assert.match(generated.stdout,/Code generated/);
 for(const f of ['inox.cpp','inox.as.ts','inox.html','inox.md'])assert.ok(fs.statSync(path.join(tmp,'builds',f)).size>0);
 const cpp=fs.readFileSync(path.join(tmp,'builds/inox.cpp'),'utf8');
 for(const line of nativeProbe.split('\n').slice(1,-1)){
   assert.ok(cpp.split('\n').includes(line),'Native-only line must survive unchanged: '+line);
 }

 const cli=cpp.indexOf('static void run_program(');
 assert.ok(cli>0);
 const open=cpp.lastIndexOf('/*ts{',cli);
 assert.ok(open>0 && cpp.indexOf('*/',open)>cpp.indexOf('if( process.argv[ 1 ]',cli));
 // 2026-12-12 — GPT-6.2 under JHR, #5/#33: real shared-source regressions.
 // #42: halt must refuse a borrowed execution stack before clearing IP.
 const halt=cpp.indexOf('void primitive_halt_actor( void ){');
 assert.ok(halt>=0);
 const haltBody=cpp.slice(halt,cpp.indexOf('\n}',halt));
 assert.ok(haltBody.includes('halt-actor: borrowed data stack requires stack.leave'));
 assert.ok(haltBody.includes('IP = 0;'));
 assert.ok(haltBody.indexOf('FATAL(')<haltBody.indexOf('IP = 0;'));
 assert.match(cpp,/for\( i32 frame = CSP; frame > target; frame -= ONE \)/);
 assert.match(cpp,/for\( i32 dead = top \+ ONE; dead <= limit; dead \+= ONE \)/);
 // #42: return follows the stored continuation address, not its name.
 const ret=cpp.indexOf('void primitive_return( void ){');
 assert.ok(ret>0);
 const retBody=cpp.slice(ret,cpp.indexOf('\n}',ret));
 assert.ok(retBody.includes('pop_ip();'));
 for(const tag of ['forget_it','forget_locals','forget_parameters','forget_control']){
   const init=cpp.indexOf('Tag tag_'+tag+' = tag(');
   assert.ok(init>ret,tag);
   assert.ok(!retBody.includes('tag_'+tag) && !retBody.includes('primitive_'+tag+'('),tag);
 }
 assert.ok(cpp.includes('static boolean reserve_actor_stack( boolean, Length );'));
 assert.ok(cpp.includes('boolean control, Length spare'));
 assert.ok(cpp.includes('void primitive_vm_raise( void );'));
 // Shared debug state and stack helpers; JS-only diagnostics remain inert in C++.
 // #42: retired June investigation traces must not be reintroduced.
 const shared=fs.readFileSync(path.join(root,'lib','inox.ts'),'utf8');
 for(const name of ['primitive_clear_control','primitive_define_verb','primitive_make_local','primitive_scope','primitive_scope_close','primitive_as_block']){
   assert.doesNotMatch(shared,new RegExp('DIAG: '+name+' (entry|after|before|block-case|other-case)'));
 }
 // Actual failure diagnostics remain available, including dump failures.
 assert.match(shared,/DIAG: control underflow in dump_stacks/);
 assert.doesNotMatch(shared,/DIAG: BAD _dynsz on CSP after primitive/);
 assert.doesNotMatch(shared,/DIAG: primitive_scope_close while/);
 assert.match(cpp,/Control stack cursor out of bounds after/);
 assert.doesNotMatch(cpp,/^\s*try \{ console\.error\( "DIAG:/m);
 assert.match(cpp,/static i32 traced_file\s*= 0;/);
 assert.ok(cpp.indexOf('static i32 traced_file')<cpp.indexOf('/*ts{',cpp.indexOf("'mand' is short")));
 assert.ok(cpp.includes('#define set_top_boolean( n, v ) set_top( type_boolean, n, v )'));
 assert.ok(cpp.includes('#define set_top_tag( n, v ) set_top( type_tag, n, v )'));
 assert.ok(cpp.includes('#define set_top_integer( n, v ) set_top( type_integer, n, v )'));
 assert.ok(cpp.includes('extern Tag tag_debug_info;'));
 // The old stale buffer name is forbidden only in the quote/unquote helpers.
 for(const name of ['text_quote','text_unquote']){
   const start=cpp.indexOf('static Text '+name+'(');
   assert.ok(start>=0,name);
   assert.doesNotMatch(cpp.slice(start,cpp.indexOf('\n}',start)),/^\s*auto_buf \+=/m);
 }
 // Shared primitive registration and native type contracts.
 assert.match(cpp,/^\/\/ postponed: primitive\( "class", primitive_class_of \);$/m);
 assert.match(cpp,/^\/\/ postponed: primitive\( "queue.dequeue", primitive_queue_pull \);$/m);
 assert.ok(cpp.includes('static Cell dereference_top( void ){'));
 assert.match(cpp,/^\s*Float f;$/m);
 assert.match(cpp,/^\s*if\( unpack_name\( info \) == tag_scope_open \)\{/m);
 assert.match(cpp,/^\s*eval_do_machine_code\( tag_from_control \);$/m);
 for(const name of ['eval','require','global','get','set','call','new','to-text']){
   assert.match(cpp,new RegExp('^ *//ts/ +primitive\\( "js\\.'+name+'",','m'));
   assert.doesNotMatch(cpp,new RegExp('^\\s*primitive\\( "js\\.'+name+'",','m'));
 }
 assert.ok(cpp.includes('static Cell query_method_cache( Tag klass, Tag method ){'));
 assert.ok(cpp.includes('static void clear_method_cache( Tag klass, Tag method ){'));
 assert.ok(cpp.includes('static Cell find_method_definition( Tag klass, Tag method ){'));
 assert.ok(cpp.includes('extern Tag tag_guard_top;'));
 assert.ok(cpp.includes('extern Tag tag_definition;'));
 assert.doesNotMatch(cpp,/^\s*return all_definitions\[ def \];/m);
 // #5/#33: LeanString locals must not become i32 through extraction.
 assert.match(cpp,/auto auto_path = cell_as_text\( pop\(\) \);/);
 assert.match(cpp,/auto auto_buf = text_pad\( debug_info_as_text/);
 assert.match(cpp,/auto auto_line = extract_line_no\(/);
 assert.match(cpp,/auto auto_first_ch\s*= token_first_ch;/);
 assert.match(cpp,/auto auto_head = path;/);
 for(const name of ['make_extensible_object','run_at_method']){
   const start=cpp.indexOf('void primitive_'+name+'( void ){');
   assert.ok(start>=0);
   const body=cpp.slice(start,cpp.indexOf('\n}',start));
   assert.doesNotMatch(body,/return 0;/);
 }
 // Linux native arena: separate byte counts from actual pointers.
 assert.ok(cpp.includes('#define INOX_NATIVE_ARENA 1'));
 assert.ok(cpp.includes('static Cell ptr_to_cell( const void* p )'));
 assert.ok(cpp.includes('mprotect( native_arena_base + native_arena_accessible,'));
 assert.ok(cpp.includes('ptr_to_cell( cstr )'));
 assert.ok(cpp.includes('memcpy( to_ptr( c ), &v, sizeof(v) );'));
 assert.ok(cpp.includes('native_arena_grow( (size_t) the_cell_limit * size_of_cell + min_size );'));
 // Native char-to-text conversion must not select the Area constructor.
 assert.ok(cpp.includes("char buf[2] = { t.at( pos ), '\\0' }; return Text( buf );"));
 assert.ok(cpp.includes('Native tokenizer self-test failed'));
 assert.ok(cpp.includes('if( !native_full_bootstrap ){'));
 assert.ok(cpp.includes('static bool trace( const char* msg ){'));
 assert.doesNotMatch(cpp,/^\s*msg\[ len \] = '\\n';/m);
 console.log('Target generation, shared syntax and REPL separation: PASS (native compilation not asserted)');
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
