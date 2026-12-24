import assert from 'node:assert/strict';
for(const mode of ['checked','noslice','unmetered','fast']){
 const {VM}=await import('./'+mode+'.mjs');const vm=new VM();vm.evaluate('to p 1 2 + .');const entry=vm.words.get('p');vm.maxSteps=1;
 if(['checked','noslice'].includes(mode)){assert.throws(()=>vm.invoke(entry),/budget exceeded/);assert.equal(vm.IP,null);assert.equal(vm.CSP,0);vm.maxSteps=100;vm.invoke(entry);assert.equal(vm.steps,4);}
 else {vm.invoke(entry);assert.equal(vm.steps,0);}
 assert.equal(vm.pop().value,3);vm.steps=0;vm.maxSteps=100;vm.call(entry,null);
 if(['checked','unmetered'].includes(mode)){assert.equal(vm.run(1),'paused');assert.deepEqual(vm.values(),[1]);assert.equal(vm.run(),'complete');}
 else {const before=vm.IP;assert.throws(()=>vm.run(1),/finite instruction slices unavailable/);assert.equal(vm.IP,before);assert.equal(vm.run(),'complete');}
 assert.deepEqual(vm.values(),[3]);assert.equal(vm.CSP,0);assert.equal(vm.IP,null);console.log(mode,'budget/slice contract PASS');
}
