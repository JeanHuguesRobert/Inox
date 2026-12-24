import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVM } from './toy-runner.js';

test('VM-executed defining verb creates double and quadruple', () => {
  const vm = createVM();
  const prior = vm.cells.length;
  const output = vm.evaluate('to double dup + . to quadruple double double . 21 double 21 quadruple');
  assert.deepEqual(output, [42, 84]);
  const a = vm.words.get('double'), b = vm.words.get('quadruple');
  assert.ok(a >= prior && b > a);
  assert.deepEqual(vm.cells.slice(a, a + 3).map(x => x.type), ['primitive', 'primitive', 'return']);
  assert.deepEqual(vm.cells.slice(b, b + 3).map(x => x.name), ['double', 'double', '']);
  assert.equal(vm.cells[b].value, a);
  assert.equal(vm.cells[b + 1].value, a);
  assert.equal(vm.IP, null);
  assert.equal(vm.CSP, 0);
  assert.equal(vm.DSP, 2);
});

test('Cells retain JavaScript reference identity on shallow copy', () => {
  const vm = createVM();
  const obj = { values: [1] };
  vm.push({ name: 'obj', type: 'literal', value: obj });
  vm.invoke('dup');
  assert.equal(vm.data[0].value, vm.data[1].value);
  assert.notEqual(vm.data[0], vm.data[1]);
  assert.equal(vm.data[1].name, 'obj');
});

test('nested definitions compile and run', () => {
  const vm = createVM();
  assert.deepEqual(vm.evaluate('to increment 1 + . to twice increment increment . 20 twice'), [22]);
  assert.equal(vm.CSP, 0);
});

test('compiled calls keep their original target after redefinition', () => {
  const vm = createVM();
  assert.deepEqual(
    vm.evaluate('to increment 1 + . to twice increment increment . to increment 2 + . 20 twice 20 increment'),
    [22, 22]
  );
});

test('VM state is independent', () => {
  const a = createVM(), b = createVM();
  a.evaluate('to custom 3 * .');
  assert.equal(b.words.has('custom'), false);
  assert.deepEqual(a.evaluate('10 custom'), [30]);
});

test('underflow is detected', () => {
  assert.throws(() => createVM().evaluate('+'), /underflow/);
});

test('invalid names and unterminated source are rejected', () => {
  assert.throws(() => createVM().evaluate('unknown'), /undefined entry/);
  assert.throws(() => createVM().evaluate('to x no-such-word .'), /undefined word/);
  assert.throws(() => createVM().evaluate('to x 1 +'), /unexpected end/);
});

test('instruction budget bounds looping primitives', () => {
  const vm = createVM({ maxSteps: 30 });
  vm.primitive('forever', x => { x.IP--; });
  assert.throws(() => vm.invoke('forever'), /budget exceeded/);
});

test('primitive can change IP without corrupting return stack', () => {
  const vm = createVM();
  vm.primitive('skip', x => { x.IP++; });
  assert.deepEqual(vm.evaluate('to example 2 skip 99 3 + . example'), [5]);
  assert.equal(vm.CSP, 0);
});

test('concatenative calculation does not use host object semantics', () => {
  const vm = createVM();
  assert.deepEqual(vm.evaluate('to cube dup dup * * . 3 cube'), [27]);
});

test('receiver-last indexed writes share aliases and support negative indices', () => {
  const vm=createVM();
  assert.deepEqual(vm.evaluate('to p 0 :stack make.extensible-object >s $s >alias 0 7 $s stack.put 1 8 $s array.put -1 9 $alias stack.put 0 $s stack.fetch 1 $alias stack.fetch. p'),[7,9]);
  assert.equal(vm.CSP,0);
});

test('indexed writes distinguish reserved slots from unallocated gaps', () => {
  const vm=createVM();
  assert.deepEqual(vm.evaluate('to p 3 :array make.extensible-object >a 2 42 $a array.put $a stack.length 2 $a stack.fetch. p'),[3,42]);
  assert.throws(()=>createVM().evaluate('to p 0 :array make.extensible-object >a 2 9 $a array.put. p'),/index out of range/);
  assert.throws(()=>createVM().evaluate('to p 0 :array make.extensible-object >a -1 9 $a stack.put. p'),/index out of range/);
  assert.throws(()=>createVM().evaluate('0 7 9 stack.put'),/expected index, value and receiver/);
});

test('direct host invocation preserves legacy boundary budget and cleanup', () => {
  // One primitive and its return, plus the two historic host boundary charges.
  for (const limit of [0,1,2,3,4,5]) {
    const vm=createVM({maxSteps:limit}), observed=[];
    vm.primitive('observe-budget',v=>observed.push(v.steps));
    const before=vm.cells.length;
    if(limit<4)assert.throws(()=>vm.invoke('observe-budget'),/instruction budget exceeded/);
    else vm.invoke('observe-budget');
    assert.deepEqual(observed,limit<2?[]:[2]);
    assert.equal(vm.steps,Math.min(limit+1,4));
    assert.equal(vm.IP,null);assert.equal(vm.CSP,0);assert.equal(vm.frames.size,0);
    assert.equal(vm.cells.length,before);
    vm.maxSteps=4;vm.invoke('observe-budget');assert.equal(vm.steps,4);
  }
});

test('transient Cells and direct lazy frames are not retained as code', () => {
  const vm=createVM();const observations=[];
  vm.primitive('inspect-frame',v=>{
    const frame=v.control.at(-1);
    assert.equal(frame.scopes,null);assert.equal(v.frames.size,1);
    assert.equal(frame.scopes,null); // Diagnostic view must not materialize scopes.
    observations.push(frame.entry);
  });
  vm.evaluate('to work inspect-frame 1 drop .');
  const before=vm.cells.length;
  for(let i=0;i<1000;i++)vm.invoke('work');
  assert.equal(observations.length,1000);assert.ok(observations.every(x=>x===vm.words.get('work')));
  assert.equal(vm.cells.length,before);assert.equal(vm.DSP,0);assert.equal(vm.CSP,0);
});

test('direct stack transfers preserve metadata, shared values and failure behavior', () => {
  const vm=createVM(),value={n:42};const cell={name:'named',type:'literal',value};
  vm.push(cell);cell.name='outside';vm.invoke('dup');
  assert.notEqual(vm.data[0],vm.data[1]);assert.equal(vm.data[0].value,value);
  vm.peek().name='second';vm.invoke('swap');
  assert.deepEqual(vm.data.map(c=>c.name),['second','named']);
  const top=vm.pop();top.name='detached';assert.equal(vm.peek().name,'second');
  const saved=vm.peek();vm.evaluate('to transfer >control control> . transfer');
  assert.equal(vm.peek().name,'second');assert.equal(vm.peek().value,value);assert.notEqual(vm.peek(),saved);
  assert.throws(()=>vm.invoke('swap'),/underflow/);assert.equal(vm.DSP,0);assert.equal(vm.CSP,0);
});
