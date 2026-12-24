// GPT-6.2 under Jean Hugues Noël Robert's direction, #41, 2026-11-29.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {VM} from './toy-runner.js';
import {loadDefinitions} from './definition-image.js';
import {captureGraph,loadGraph} from './captured-graph.js';
function fresh(reader=false) {
  const vm = new VM({bootstrapCompiler:!reader});
  if (reader) {
    for (const file of ['compiler-image.json','lexer-image.json'])
      loadDefinitions(vm,JSON.parse(readFileSync(new URL(file,import.meta.url))));
    vm.lexWithInox = true;
  }
  return vm;
}
const pairSource = 'to make-pair 7 :count box >b $b { at } attach $b { dup at 1 + swap at! } attach. make-pair';
function pair(vm) {
  vm.evaluate(pairSource);
  const inc=vm.pop(), read=vm.pop();
  return [read,inc];
}
function run(vm,block) { vm.push(block); vm.invoke('run'); }
function observe(vm,block) { run(vm,block); return vm.pop(); }
function balanced(vm) {
  assert.equal(vm.IP,null);assert.equal(vm.DSP,0);assert.equal(vm.CSP,0);assert.equal(vm.control.filter(f=>f.scopes!==undefined).length,0);
}
for (const reader of [false,true]) test('transfer actual captured code and shared box, reader='+reader,()=>{
  const source=fresh(reader),target=fresh(!reader);
  // Destination has independent dictionary and different code addresses.
  target.evaluate('to unrelated 99. to filler 1 2 3 4 5 6 7 8 9.');
  const [read,inc]=pair(source);
  const graph=captureGraph(source,[read,inc,read]);
  const wire=JSON.stringify(graph);
  assert.equal(JSON.stringify(captureGraph(source,[read,inc,read])),wire);
  assert.equal(graph.nodes.filter(n=>n.kind==='box').length,1);
  assert.equal(graph.nodes.filter(n=>n.kind==='code').length,4);
  const words=[...target.words];
  const [r,i,again]=loadGraph(target,JSON.parse(wire));
  assert.notEqual(r.value,read.value);assert.equal(r.value,again.value);
  assert.deepEqual([...target.words],words);
  assert.deepEqual(observe(target,r),{name:'count',type:'literal',value:7});
  run(target,i);
  assert.equal(observe(target,again).value,8);
  run(target,i);
  assert.equal(observe(target,r).value,9);
  assert.equal(observe(source,read).value,7);
  run(source,inc);
  assert.equal(observe(source,read).value,8);
  assert.equal(observe(target,r).value,9);
  // Recapture executable state from the destination without original source.
  const third=fresh();
  const [r2,i2]=loadGraph(third,JSON.parse(JSON.stringify(captureGraph(target,[r,i]))));
  assert.equal(observe(third,r2).value,9);run(third,i2);assert.equal(observe(third,r2).value,10);
  assert.equal(observe(target,r).value,9);
  [source,target,third].forEach(balanced);
  console.log('wire bytes='+Buffer.byteLength(wire)+'; nodes='+graph.nodes.length+'; destination 7,8,9; source 7,8; third 9,10');
});
test('box cycle and aliases preserve identity by graph-local references',()=>{
 const s=fresh(),t=fresh();
 s.evaluate('to pair 1 box >a 2 box >b $b $a at! $a $b at! $a $b $a. pair');
 const a2=s.pop(),b=s.pop(),a=s.pop();
 const graph=captureGraph(s,[a,b,a2]);
 const [x,y,z]=loadGraph(t,JSON.parse(JSON.stringify(graph)));
 assert.equal(graph.nodes.length,2);
 assert.equal(x.value,z.value);assert.notEqual(x.value,a.value);
 t.push(x);t.invoke('at');assert.equal(t.pop().value,y.value);
 t.push(y);t.invoke('at');assert.equal(t.pop().value,x.value);
 balanced(s);balanced(t);
});
test('reject unsupported host objects and absolute jumps rather than flattening',()=>{
 const s=fresh();
 assert.throws(()=>captureGraph(s,[{name:'',type:'literal',value:{x:1}}]),/unsupported Cell/);
 s.evaluate('to maker { 1 jump }. maker');
 assert.throws(()=>captureGraph(s,[s.pop()]),/unsupported primitive/);
 balanced(s);
});
test('bad reference, code or missing import rejected before allocation or mutation',()=>{
 const s=fresh(), t=fresh(), roots=pair(s), good=captureGraph(s,roots);
 t.push({name:'sentinel',type:'literal',value:123});
 const before={cells:t.cells.length,words:[...t.words],data:[...t.data],value:t.peek()};
 for(const corrupt of [
   g=>{g.roots[0].ref=9999;},
   g=>{g.nodes.find(n=>n.kind==='box').cell={name:'x',type:'block',ref:g.nodes.findIndex(n=>n.kind==='box')};},
   g=>{g.nodes.find(n=>n.kind==='code').instructions.pop();},
   g=>{g.nodes.find(n=>n.kind==='code').instructions.at(-1).type='invalid';},
   g=>{g.nodes.find(n=>n.kind==='code').instructions[0]={name:'js.eval',type:'primitive'};}
 ]){
   const bad=JSON.parse(JSON.stringify(good));corrupt(bad);
   assert.throws(()=>loadGraph(t,bad),/Inox graph/);
   assert.deepEqual({cells:t.cells.length,words:[...t.words],data:[...t.data],value:t.peek()},before);
 }
 t.words.delete('at');
 const length=t.cells.length;
 assert.throws(()=>loadGraph(t,good),/unsupported primitive at/);
 assert.equal(t.cells.length,length);assert.equal(t.peek().value,123);
 t.pop();balanced(t);
});

// Early binding refers to code identity, not the current dictionary name.
// Late binding keeps the lookup until actual execution on the receiver.
for(const reader of [false,true]) test('bound and symbolic verbs retain distinct binding, reader='+reader,()=>{
 const source=fresh(reader),target=fresh(!reader);
 source.evaluate('to q 7. to make-pair /q tag.to-verb 0 partial /q as-verb 0 partial. make-pair');
 const late=source.pop(),bound=source.pop();
 source.evaluate('to q 8. to make-new /q tag.to-verb 0 partial. make-new');
 const newer=source.pop();
 assert.equal(observe(source,bound).value,7);
 assert.equal(observe(source,late).value,8);
 assert.equal(observe(source,newer).value,8);
 target.evaluate('to q 9. to filler 1 2 3 4 5 6 7 8 9.');
 const graph=captureGraph(source,[bound,late,newer,bound]);
 const words=[...target.words];
 const [early,local,recent,alias]=loadGraph(target,JSON.parse(JSON.stringify(graph)));
 assert.equal(early.value,alias.value);
 assert.equal(observe(target,early).value,7);
 assert.equal(observe(target,local).value,9);
 assert.equal(observe(target,recent).value,8);
 assert.deepEqual([...target.words],words);
 target.evaluate('to q 10.');
 assert.equal(observe(target,early).value,7);
 assert.equal(observe(target,local).value,10);
 assert.equal(observe(target,recent).value,8);
 const third=fresh();
 third.evaluate('to q 11.');
 const [a,b,c]=loadGraph(third,JSON.parse(JSON.stringify(captureGraph(target,[early,local,recent]))));
 assert.deepEqual([a,b,c].map(x=>observe(third,x).value),[7,11,8]);
 [source,target,third].forEach(balanced);
 console.log('bound old=7; bound new=8; symbolic receiver=9 then 10 then 11');
});
test('direct compiled calls retain transitive bound definitions, without replacing dictionary',()=>{
 const s=fresh(),t=fresh();
 s.evaluate('to q 7. to r q 2 +. to maker { r q + }. maker');
 const root=s.pop();
 s.evaluate('to q 100. to r 200.');
 t.evaluate('to q 9. to r 90.');
 const [block]=loadGraph(t,JSON.parse(JSON.stringify(captureGraph(s,[root]))));
 assert.equal(observe(t,block).value,16);
 t.invoke('q');assert.equal(t.pop().value,9);
 t.invoke('r');assert.equal(t.pop().value,90);
 balanced(s);balanced(t);
});
test('symbolic reference may be linked after loading; bound primitive uses receiver import',()=>{
 const s=fresh(),t=fresh();
 s.evaluate('to q 7. to maker /q as-verb 0 partial /dup tag.to-verb 5 1 partial. maker');
 const dup=s.pop(),late=s.pop();
 const [l,d]=loadGraph(t,JSON.parse(JSON.stringify(captureGraph(s,[late,dup]))));
 t.evaluate('to q 42.');
 assert.equal(observe(t,l).value,42);
 run(t,d);assert.deepEqual([t.pop().value,t.pop().value],[5,5]);
 balanced(s);balanced(t);
});
test('legacy v0 reads unchanged, malformed verb references reject without mutation',()=>{
 const s=fresh(),t=fresh();
 const graph=captureGraph(s,pair(s));
 graph.format='inox.experimental.captured-graph.v0';
 const [r,i]=loadGraph(t,JSON.parse(JSON.stringify(graph)));
 run(t,i);assert.equal(observe(t,r).value,8);
 s.evaluate('to q 7. to maker /q tag.to-verb 0 partial /q as-verb 0 partial. maker');
 const late=s.pop(),early=s.pop(),g=captureGraph(s,[early,late]);
 const before=t.cells.length;
 for(const damage of [
  x=>{x.format='inox.experimental.captured-graph.v0';},
  x=>{x.nodes.find(n=>n.kind==='code').instructions[0].cell.ref=9999;},
  x=>{const c=x.nodes.flatMap(n=>n.instructions||[]).find(c=>c.cell?.binding==='symbolic');c.cell.ref=0;},
  x=>{const c=x.nodes.flatMap(n=>n.instructions||[]).find(c=>c.cell?.binding==='symbolic');c.cell.name='';},
  x=>{x.nodes.find(n=>n.kind==='code').instructions[0]={name:'q',type:'verb',binding:'symbolic'};}
 ]){
  const bad=JSON.parse(JSON.stringify(g));damage(bad);
  assert.throws(()=>loadGraph(t,bad),/Inox graph/);
  assert.equal(t.cells.length,before);
 }
 balanced(s);balanced(t);
});

// Existing relative layout: no source or compiler needed at destination.
for (const reader of [false,true]) test('structured control survives relocation, reader='+reader,()=>{
 const s=fresh(reader),t=fresh(!reader),u=fresh(reader);
 t.evaluate('to filler 11 22 33 44 55 66 77 88 99.');
 const cases=[
  ['{ { 7 } run 2 + }',9],
  ['{ { { 7 } } run run }',7],
  ['{ if: true then: { 7 } else: { 8 }; }',7],
  ['{ if: false then: { 7 } else: { 8 }; }',8],
  ['{ 0 while: { dup 3 < } do: { 1 + }; }',3],
  ['{ 4 while: { dup 3 < } do: { 1 + }; }',4],
  ['{ 0 do: { 1 + } until: { dup 3 equal? }; }',3],
  ['{ 0 while: { dup 10 < } do: { if: dup 3 equal? then: { break }; 1 + }; }',3],
  ['{ 0 while: { dup 1000 < } do: { 1 + }; }',1000],
  ['{ 7 >x 0 while: { dup 3 < } do: { 8 >x break }; drop $x }',7],
 ];
 for (const [body,expected] of cases) {
  s.evaluate('to maker '+body+'. maker');
  const root=s.pop(),g=captureGraph(s,[root]);
  const [copy]=loadGraph(t,JSON.parse(JSON.stringify(g)));
  const [again]=loadGraph(u,JSON.parse(JSON.stringify(captureGraph(t,[copy]))));
  assert.notEqual(copy.value,root.value);
  for (const [vm,block] of [[s,root],[t,copy],[u,again]]) {
   assert.equal(observe(vm,block).value,expected,body);balanced(vm);
  }
 }
 console.log('structured cases: '+cases.length+'; three VMs; 1000-iteration loop');
});
test('escaped inner block and outer block preserve code identity in both root orders',()=>{
 const s=fresh();
 s.evaluate('to maker { { 7 } }. maker');
 const outer=s.pop(),inner=observe(s,outer);
 for (const reverse of [false,true]) {
  const t=fresh();
  const roots=reverse?[inner,outer]:[outer,inner];
  const g=captureGraph(s,roots);
  assert.equal(g.nodes.filter(n=>n.kind==='code').length,1);
  assert.equal(g.nodes.filter(n=>n.kind==='entry').length,1);
  const loaded=loadGraph(t,JSON.parse(JSON.stringify(g)));
  const [o,i]=reverse?loaded.reverse():loaded;
  assert.equal(observe(t,o).value,i.value);
  assert.equal(observe(t,i).value,7);
  balanced(t);
 }
 balanced(s);
});
test('malformed relative operands, cross-region branches and entry offsets reject before mutation',()=>{
 const s=fresh(),t=fresh();
 s.evaluate('to maker { { 7 } }. maker');
 const outer=s.pop(),inner=observe(s,outer),g=captureGraph(s,[outer,inner]);
 const before={cells:t.cells.length,words:[...t.words],data:[...t.data]};
 for (const corrupt of [
  x=>{x.nodes[0].instructions[0].value=3;},
  x=>{x.nodes[0].instructions[2].value=9999;},
  x=>{x.nodes[0].instructions[2].value=1.5;},
  x=>{x.nodes.find(n=>n.kind==='entry').offset=1;},
  x=>{x.nodes.find(n=>n.kind==='entry').ref=1;},
  x=>{x.format='inox.experimental.captured-graph.v1';}
 ]) {
  const bad=JSON.parse(JSON.stringify(g));corrupt(bad);
  assert.throws(()=>loadGraph(t,bad),/Inox graph/);
  assert.deepEqual({cells:t.cells.length,words:[...t.words],data:[...t.data]},before);
 }
 s.evaluate('to maker { if: true then: { 7 } else: { 8 }; }. maker');
 const h=captureGraph(s,[s.pop()]);
 const a=h.nodes[0].instructions;
 const branch=a.findIndex(c=>c.name==='branch-relative-if');
 a[branch-1].value=9999;
 assert.throws(()=>loadGraph(t,h),/relative target/);
 assert.equal(t.cells.length,before.cells);
 balanced(s);balanced(t);
});
test('v1 bound and symbolic graph remains readable',()=>{
 const s=fresh(),t=fresh();
 s.evaluate('to q 7. to maker /q tag.to-verb 0 partial /q as-verb 0 partial. maker');
 const late=s.pop(),early=s.pop(),g=captureGraph(s,[early,late]);
 g.format='inox.experimental.captured-graph.v1';
 t.evaluate('to q 9.');
 const [a,b]=loadGraph(t,JSON.parse(JSON.stringify(g)));
 assert.deepEqual([observe(t,a).value,observe(t,b).value],[7,9]);
 balanced(s);balanced(t);
});
test('captured box and structured loop retain shared state and relative operands',()=>{
 const s=fresh(),t=fresh(),u=fresh();
 s.evaluate('to maker 7 box >b $b { at } attach $b { while: { dup at 10 < } do: { dup dup at 1 + swap at! }; drop } attach. maker');
 const inc=s.pop(),read=s.pop(),g=captureGraph(s,[read,inc]);
 const [r,i]=loadGraph(t,JSON.parse(JSON.stringify(g)));
 assert.deepEqual(captureGraph(t,[r,i]),g);
 run(t,i);assert.equal(observe(t,r).value,10);
 assert.equal(observe(s,read).value,7);
 const [r2,i2]=loadGraph(u,JSON.parse(JSON.stringify(captureGraph(t,[r,i]))));
 run(u,i2);assert.equal(observe(u,r2).value,10);
 [s,t,u].forEach(balanced);
});
test('a relative branch into a nested body is rejected even inside the allocated region',()=>{
 const s=fresh(),t=fresh();
 s.evaluate('to maker { if: true then: { { 7 } run } else: { 8 }; }. maker');
 const g=captureGraph(s,[s.pop()]),a=g.nodes[0].instructions;
 const branch=a.findIndex(c=>c.name==='branch-relative-if');
 const inner=a.findIndex(c=>c.name==='block.relative')+3;
 a[branch-1].value=inner-branch-1;
 const before=t.cells.length;
 assert.throws(()=>loadGraph(t,g),/relative target/);
 assert.equal(t.cells.length,before);balanced(s);balanced(t);
});
