import fs from 'node:fs';import assert from 'node:assert/strict';
const kind=Number(process.argv[2]),g=Number(process.argv[3]),mode=process.argv[4];
const {instance}=await WebAssembly.instantiate(fs.readFileSync(process.argv[5]));
const mem=new Uint32Array(instance.exports.memory.buffer);
const code=131072,leaf=code+(4*g+1)*8,tos=leaf+512*8,csp=tos+512*8;
function put(p,v,i){mem[p>>>2]=v;mem[(p>>>2)+1]=i;}
function jsrun(ip,sp,cp,base){const initial=sp,ctrl=cp;for(;;){let x=ip>>>2;const v=mem[x],op=mem[x+1];ip+=8;
 switch(op){case 1:sp+=8;put(sp,v,op);break;case 2:{const v=mem[sp>>>2];put(sp,0,0);sp-=8;mem[sp>>>2]+=v;break;}case 3:put(sp,0,0);sp-=8;break;case 4:{let i=sp>>>2;sp+=8;put(sp,mem[i],mem[i+1]);break;}case 5:{let i=sp>>>2,v=mem[i],t=mem[i+1];put(sp,mem[i-2],mem[i-1]);put(sp-8,v,t);break;}case 6:cp+=4;mem[cp>>>2]=ip;ip=base+v;break;case 0:if(cp!==ctrl){ip=mem[cp>>>2];mem[cp>>>2]=0;cp-=4;break;}return sp===initial?42+mem[sp>>>2]+mem[(sp-8)>>>2]:0;default:return 0;}}}
const run=mode==='wasm'?instance.exports.run:jsrun;
put(code,1,1);put(code+8,0,2);put(code+16,0,0);put(tos,1,1);assert.equal(run(code,tos,csp,code),44);assert.equal(mem[tos>>>2],2);put(tos,0,0);
for(let j=0;j<g;j++){if(kind===0){put(code+32*j,1,1);put(code+32*j+8,1,1);put(code+32*j+16,0,2);put(code+32*j+24,0,3);}if(kind===1)for(let k=0;k<4;k++)put(code+32*j+8*k,0,5);if(kind===2)for(let k=0;k<4;k++)put(code+32*j+8*k,0,k%2?3:4);if(kind===3)put(code+8*j,leaf-code,6);}
put(code+(kind===3?8:32)*g,0,0);put(leaf,1,1);put(leaf+8,0,3);put(leaf+16,0,0);if(kind===1){put(tos,29,1);put(tos-8,17,1);}if(kind===2)put(tos,42,1);
const expected=42+mem[tos>>>2]+mem[(tos-8)>>>2];const rounds=Math.floor(10000000/g),count=(4*g+1)*rounds;
for(let s=-2;s<5;s++){let sum=0;const c=process.cpuUsage(),t=process.hrtime.bigint();for(let j=0;j<rounds;j++)sum+=run(code,tos,csp,code);const wall=Number(process.hrtime.bigint()-t)/1e9,cc=process.cpuUsage(c),cpu=(cc.user+cc.system)/1e6;
 assert.equal(sum,expected*rounds);assert.equal(mem[tos>>>2],kind===1?29:kind===2?42:0);assert.equal(mem[(tos-8)>>>2],kind===1?17:0);assert.ok(mem.subarray((tos>>>2)+2,(tos>>>2)+6).every(x=>x===0));assert.equal(mem[(csp>>>2)+1],0);if(s>=0)console.log(`count=${count} wall=${(count/wall/1e6).toFixed(3)} CPU=${(count/cpu/1e6).toFixed(3)}`);}
