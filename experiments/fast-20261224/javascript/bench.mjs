const { VM } = await import('./'+process.argv[3]+'.mjs');
import assert from 'node:assert/strict';
const kind=process.argv[2], groups=Number(process.argv[4]??4096), rounds=Number(process.argv[5]??64);
function prepare(){
 const vm=new VM({maxSteps:Math.max(100000,4*groups+10)});
 const tokens=(kind==='calls'||kind==='locals')?['bench-leaf']:kind==='mips'?['1','1','+','drop']:kind==='swap'?['swap','swap','swap','swap']:['dup','drop','dup','drop'];
 if(kind==='calls')vm.evaluate('to bench-leaf 1 drop .');
 if(kind==='locals')vm.evaluate('to bench-leaf 1 >x $x drop .');
 let perGroup=4;
 if(kind==='locals'){const leaf=vm.words.get('bench-leaf');let end=leaf;while(vm.cells[end].type!=='return'){assert.ok(['literal','primitive'].includes(vm.cells[end].type));end++;}perGroup=end-leaf+2;}
 vm.maxSteps=groups*perGroup+10;
 const entry=vm.cells.length;
 const ops=tokens.map(t=>vm.resolve(t));
 for(let j=0;j<groups;j++)for(const op of ops)vm.alloc(op);
 vm.alloc({name:'',type:'return',value:null});
 if(kind==='swap'){vm.push(vm.resolve('17'));vm.push(vm.resolve('29'));}
 if(kind==='dups')vm.push(vm.resolve('42'));
 const expected=kind==='swap'?[17,29]:kind==='dups'?[42]:[];
 // Check actual primitives, not just net stack effect.
 if(kind==='mips'){vm.push(vm.resolve('1'));vm.push(vm.resolve('1'));vm.resolve('+').value(vm);assert.equal(vm.pop().value,2);}
 if(kind==='swap'){vm.resolve('swap').value(vm);assert.deepEqual(vm.values(),[29,17]);vm.resolve('swap').value(vm);}
 if(kind==='dups'){vm.resolve('dup').value(vm);assert.deepEqual(vm.values(),[42,42]);vm.pop();}
 return {vm,entry,expected,perGroup};
}
function sample(warmup){
 const {vm,entry,expected,perGroup}=prepare();global.gc();
 const before=vm.cells.length, heap0=process.memoryUsage().heapUsed;
 let count=0; const c=process.cpuUsage(), t=process.hrtime.bigint();
 for(let i=0;i<rounds;i++){vm.invoke(entry);count+=vm.steps;}
 const dt=Number(process.hrtime.bigint()-t)/1e9, cpu=process.cpuUsage(c), cpuS=(cpu.user+cpu.system)/1e6;
 const work=(perGroup*groups+1)*rounds; assert.equal(count,['checked','noslice'].includes(process.argv[3])?work:0);assert.deepEqual(vm.values(),expected);assert.equal(vm.CSP,0);assert.equal(vm.IP,null);assert.equal(vm.DSP,expected.length);
 const retained=vm.cells.length-before;global.gc();const mem=process.memoryUsage();
 console.log(JSON.stringify({kind,warmup,groups,rounds,count,work,wallMips:work/dt/1e6,cpuMips:work/cpuS/1e6,invocationsPerSecond:rounds/cpuS,retained,heapDelta:mem.heapUsed-heap0,rss:mem.rss}));
}
for(let i=0;i<7;i++)sample(i<2);
