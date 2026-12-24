// 2026-12-13 — #5/#33. Linux native bootstrap and compiled verb execution.
// Prerequisites: npm run build, g++ (or CXX), Linux. No permissive compilation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import net from 'node:net';
const root = fileURLToPath(new URL('..', import.meta.url));
assert.equal(process.platform, 'linux', 'Linux arena backend required');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inox-native-bootstrap-'));
const env = {...process.env, INOX_WITH_L9:'0', INOX_FULL:'0', INOX_L9:'0', INOX_SMOKE:'0', INOX_TEST:'0', INOX_NATIVE_HOST_EVENTS:'0'};
const run = (cmd, args, input='', timeout=20000) =>
  spawnSync(cmd,args,{cwd:tmp,env,input,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
function checked(result, name){
  assert.ifError(result.error);
  assert.equal(result.status,0,name+'\n'+result.stdout.slice(-2000)+'\n'+result.stderr.slice(-2000));
}
try {
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');
  fs.mkdirSync(path.join(tmp,'builds'));
  checked(run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']),'generation');
  const exe=path.join(tmp,'inox-native');
  const build=run(process.env.CXX||'g++',['-std=c++17','-O0',path.join(tmp,'builds/inox.cpp'),'-o',exe], '', 45000);
  checked(build,'native compilation and link');
  if(build.stderr)process.stderr.write(build.stderr);
  const cases=[
    ['bootstrap and EOF','',''],
    ['compiled arithmetic','to p 1 2 + out. p\n','3'],
    ['compiled string','to p "hello" out. p\n','hello'],
    ['definition persists across inputs','to p 42 out.\np\n','42'],
  ];
  for(const [name,input,expected] of cases){
    const r=run(exe,[],input,8000);
    checked(r,name);
    assert.doesNotMatch(r.stdout+r.stderr,/Bad value from next_token|Native tokenizer self-test failed|Undefined verb|FATAL|Assertion failed|premature end/i,name);
    assert.match(r.stdout,/cli-stdlib\.nox \(basic old-school\) loaded/);
    const output=r.stdout.replace(/^.*\d+ ms(?: and \d+ Mips)? to start REPL\r?\n/,'').replace(/(?:^|\n)ok *\r?\n/g,'\n').trim();
    assert.equal(output,expected,name);
    console.log('PASS '+name);
  }
  const cliCases=[
    [['-e','1 2 + out'],'',0,'3'],
    [['-e','true fast! drop 42 out'],'',0,'42'],
    [['-e','true fast! drop to p 1 2 + out. p'],'',0,'3'],
    [['-e','to p 0 while: { dup 10 < } do: { 1 + }; out. true fast! drop p'],'',0,'10'],
    [['-e','to p 42 out. true fast! drop p false fast! drop p'],'',0,'4242'],
    [['-e','to p "42" text.as-integer out data-depth out. p'],'',0,'420'],
    [['-e','to p "42" text.integer? if: { "yes" out }; data-depth out. p'],'',0,'yes0'],
    [['-e','to p data-depth out "|" out 1 0 > data-depth out "|" out drop data-depth out. p'],'',0,'0|1|0'],
    [['-e','to p 1 2 < 2 1 >= 1 1 <= 2 1 > data-depth out drop drop drop drop data-depth out. p'],'',0,'40'],
    [['--eval','"to" out'],'',0,'to'],
    [['-e','1\n2 + out'],'',0,'3'],
    [['-e','"a\nb" out'],'',0,'a b'],
    [['-e','to p 42 out. p'],'',0,'42'],
    [['-e','arg-count out 0 arg out 1 arg out','abc','def'],'',0,'2abcdef'],
    [['-e','7 exit'],'',7,''],
    [['-e','read-line out'],'hello\r\n',0,'hello'],
    [['-e','read-all out'],'hello\nworld\n',0,'hello\nworld\n'],
  ];
  fs.writeFileSync(path.join(tmp,'fixture.nox'),'~~\nto p 42 out. p\n');
  cliCases.push([['fixture.nox'],'',0,'42']);
  // Cross several host-buffer growth boundaries and preserve exact bytes.
  const largeInput='a'.repeat(4095)+'é\n'+'b'.repeat(16384);
  cliCases.push([['-e','read-all out'],largeInput,0,largeInput]);
  cliCases.push([['-e','read-all out'],'',0,'']);
  fs.writeFileSync(path.join(tmp,'large.nox'),'~~ '+ 'x'.repeat(9000)+'\nto p 42 out. p');
  cliCases.push([['large.nox'],'',0,'42']);

  for(const [args,input,status,expected] of cliCases){
    const r=run(exe,args,input,8000);
    assert.ifError(r.error);
    assert.equal(r.status,Number(status),args.join(' ')+'\n'+r.stdout+'\n'+r.stderr);
    assert.doesNotMatch(r.stdout+r.stderr,/Assertion failed|premature end|Native tokenizer self-test failed/);
    assert.equal(r.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,''),expected,args.join(' '));
    console.log('PASS CLI '+args.join(' ').replace(/\n/g,'\\n'));
  }
  for(const [args,expected] of [
    [['-e','"ERR" raise'],/FATAL: ERR/],
    [['missing.nox'],/Cannot open missing.nox/],
  ]){
    const r=run(exe,args);
    assert.ifError(r.error);
    assert.equal(r.status,1,r.stdout+r.stderr);
    assert.match(r.stdout+r.stderr,expected);
    console.log('PASS CLI error '+args.join(' '));
  }
  console.log('Native CLI: '+(cliCases.length+2)+'/'+(cliCases.length+2));
  // Full L9 startup must be clean; no suppressed parser diagnostics.
  const l9Env={...env,INOX_WITH_L9:'1',INOX_NATIVE_HOST_EVENTS:'1'};
  const l9Output=s=>s;
  const fastCases=[
    ['factorial recursion','5 factorial out','120'],
    ['gcd recursion','24 18 gcd out','6'],
    ['local scope','to p 7 >x { $x } run out. p 42 out','742'],
    ['terminal call depth','to leaf control-depth. to relay leaf. to p leaf relay = out. p','1'],
    ['control stack relocation','to p control-stack-base >old 42 >x 2000 reserve-control-stack $old control-stack-base not= out 1 actor stack.fetch value-of control-stack-base = out $x out. p','1142'],
    ['data stack relocation','to p data-stack-base >old "payload" 2000 reserve-data-stack $old data-stack-base not= out 0 actor stack.fetch value-of data-stack-base = out out. p','11payload'],
    ['actor switch after relocation','to worker "value" >x 2000 reserve-control-stack 2000 reserve-data-stack l9-root .resume l9-dispatch-next $x out 0 actor stack.fetch value-of data-stack-base = out 1 actor stack.fetch value-of control-stack-base = out. to p l9-root .spawn( worker/ as-verb definition ) >kid $kid .resume l9-dispatch-next "R" out $kid .resume l9-dispatch-next $kid .done? out. p','Rvalue111'],
  ];
  const l9Cases=[
    ...fastCases.map(([name,source,expected])=>['fast '+name,'true fast! drop '+source,expected]),

    ['array method writes with exact stack effect','to p array[] >a data-depth >before 0 42 $a .set 0 $a .get out data-depth $before - out. p','420'],
    ['l9 stack effect','to p data-depth out "|" out l9 data-depth out "|" out drop data-depth out. p','0|1|0'],
    ['root identity','to p l9 l9 = out. p','1'],
    ['child Task.wait delivers result','to worker 42 l9 .>result!. to p l9 .spawn( worker/ as-verb definition ) >child $child .resume $child l9 .wait out l9 .join drop. p','42'],
    ['fulfilled Promise','to p make.promise >a false $a .resolve $a l9 .wait out l9 .paused? out. p','00'],
    ['timer wakes root','10 l9 .sleep 42 out','42'],
    ['timer wakes child','to p { 10 l9 .sleep 42 out } start-task drop l9 .join drop. p','42'],
    ['scoped timeout','try: { 10 { 60000 l9 .sleep } with-timeout } catch: { >e $e out };','timeout'],
    ['event ready before claim','to p 0 l9-host-timer >id l9-dispatch-next $id l9-host-wait nothing? out. p','1'],
    ['cancel child timer','to p { 60000 l9 .sleep "BAD" out } start-task >child l9-dispatch-next $child .cancel l9 .join drop $child .done? out. p','1'],
    ['cancel event cannot be reclaimed','to p 60000 l9-host-timer >id $id host-cancel-event out $id host-claim-event if: { "BAD" out }; "OK" out. p','1OK'],
    ['delivered event cannot be reclaimed','to p 10 l9-host-timer >id $id l9-host-wait nothing? out $id host-claim-event if: { "BAD" out }; "OK" out. p','1OK'],
  ];
  for(const [name,source,expected] of l9Cases){
    const r=spawnSync(exe,['-e',source],{cwd:tmp,env:l9Env,encoding:'utf8',timeout:8000,maxBuffer:2*1024*1024});
    checked(r,name);
    assert.equal(l9Output(r.stdout),expected,name);
    console.log('PASS L9 '+name);
  }
  // Real descriptors inherited by a subprocess. The parent refuses to
  // supply either byte until the third (runnable) actor has run.
  await new Promise((resolve,reject)=>{
    const source='to p { 3 1 host-watch-fd >id "A" out $id l9-host-wait 1 AND out "a" out } start-task drop { 4 1 host-watch-fd >id "B" out $id l9-host-wait 1 AND out "b" out } start-task drop { "R" out } start-task drop l9 .join drop. p';
    const child=spawn(exe,['-e',source],{cwd:tmp,env:l9Env,stdio:['ignore','pipe','pipe','pipe','pipe']});
    let stdout='',stderr='',stage=0,finished=false;
    const finish=err=>{
      if(finished)return;finished=true;clearTimeout(timer);
      if(err){child.kill('SIGKILL');reject(err);}else resolve();
    };
    const timer=setTimeout(()=>finish(new Error('FD wait timeout: '+stdout+' '+stderr)),10000);
    child.on('error',finish);
    // The test observes readiness, not consumption. The child can close
    // these socketpairs with unread bytes after the two expected wakes.
    for(const fd of [3,4])child.stdio[fd].on('error',e=>{
      if(e.code!=='ECONNRESET' || stage!==2)finish(e);
    });
    child.stderr.on('data',d=>stderr+=d);
    child.stdout.on('data',d=>{
      stdout+=d;
      const out=l9Output(stdout);
      if(stage===0 && out==='ABR'){stage=1;child.stdio[4].write('x');}
      if(stage===1 && out==='ABR1b'){stage=2;child.stdio[3].write('x');}
    });
    child.on('close',(code,signal)=>{
      try{
        assert.equal(code,0,stdout+stderr+signal);
        assert.equal(stage,2);
        assert.equal(l9Output(stdout),'ABR1b1a');
        finish();
      }catch(e){finish(e);}
    });
  });
  console.log('PASS L9 two inherited descriptors plus runnable third actor');
  console.log('Native L9/host events: '+(l9Cases.length+1)+'/'+(l9Cases.length+1));
  // Loopback only, ephemeral ports, no external service or network access.
  async function withServer(example,count,exercise){
    const filename=path.isAbsolute(example)?example:path.join(root,'examples',example);
    const child=spawn(exe,[filename,'0',String(count)],{
      cwd:tmp,env:l9Env,stdio:['ignore','pipe','pipe']
    });
    let stdout='',stderr='';
    const clients=[];
    const result=new Promise((resolve,reject)=>{
      child.once('error',reject);
      child.once('close',(code,signal)=>resolve({code,signal}));
    });
    // Prevent an early spawn rejection from going unhandled.
    result.catch(()=>{});
    const deadline=setTimeout(()=>child.kill('SIGKILL'),15000);
    try{
      const port=await new Promise((resolve,reject)=>{
        child.stderr.on('data',d=>stderr+=d);
        child.stdout.on('data',d=>{
          stdout+=d;
          const m=l9Output(stdout).match(/^(\d+)\r?\n/);
          if(m)resolve(Number(m[1]));
        });
        result.then(r=>reject(new Error('Server exited before port: '+JSON.stringify(r)+' '+stdout+' '+stderr)),reject);
      });
      assert.ok(port>0&&port<=65535);
      async function connect(){
        const socket=net.createConnection({host:'127.0.0.1',port});
        clients.push(socket);
        socket.setTimeout(5000,()=>socket.destroy(new Error('TCP client timed out')));
        let data=Buffer.alloc(0),ended=false,problem;
        const waiters=new Set();
        function notify(){for(const f of [...waiters])f();}
        socket.on('data',d=>{data=Buffer.concat([data,d]);notify();});
        socket.on('end',()=>{ended=true;notify();});
        socket.on('error',e=>{problem=e;notify();});
        function waitFor(test){
          return new Promise((resolve,reject)=>{
            function check(){
              if(problem){waiters.delete(check);reject(problem);}
              else if(test()){waiters.delete(check);resolve(Buffer.from(data));}
              else if(ended){waiters.delete(check);reject(new Error('Unexpected EOF'));}
            }
            waiters.add(check);check();
          });
        }
        await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
        return {send:s=>socket.write(s),end:()=>socket.end(),atLeast:n=>waitFor(()=>data.length>=n),all:()=>waitFor(()=>ended),data:()=>Buffer.from(data)};
      }
      await exercise(connect);
      const r=await result;
      assert.equal(r.code,0,stdout+stderr+r.signal);
      assert.equal(l9Output(stdout),String(port)+'\n');
      assert.equal(stderr,'');
    }finally{
      for(const s of clients)s.destroy();
      if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
      await result.catch(()=>{});
      clearTimeout(deadline);
    }
  }
  await withServer('tcp-echo.nox',2,async connect=>{
    const a=await connect(), b=await connect();
    // a remains open and idle while b exchanges data.
    b.send('second');assert.equal((await b.atLeast(6)).toString(),'second');
    const long='abcdefghij'.repeat(1500);
    a.send(long);assert.equal((await a.atLeast(long.length)).toString(),long);
    b.send('-again');assert.equal((await b.atLeast(12)).toString(),'second-again');
    a.end();b.end();
    assert.equal((await a.all()).toString(),long);
    assert.equal((await b.all()).toString(),'second-again');
  });
  console.log('PASS TCP two concurrent clients, 15000 bytes, rearm and EOF');
  function httpCheck(raw,status,body){
    const text=raw.toString('utf8');
    const end=text.indexOf('\r\n\r\n');
    assert.ok(end>=0,text);
    const headers=text.slice(0,end),payload=text.slice(end+4);
    assert.ok(headers.startsWith('HTTP/1.1 '+status+'\r\n'),headers);
    assert.match(headers,/\r\nConnection: close$/i);
    assert.equal(Number(headers.match(/\r\nContent-Length: (\d+)/i)?.[1]),Buffer.byteLength(payload));
    assert.equal(payload,body);
  }
  await withServer('http-server.nox',5,async connect=>{
    const a=await connect(), b=await connect();
    a.send('GET / HTTP/1.1\r\nHost: localhost\r\n');
    b.send('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n');
    httpCheck(await b.all(),'200 OK','Hello from Inox\n');
    assert.equal(a.data().length,0);
    a.send('\r\n');httpCheck(await a.all(),'200 OK','Hello from Inox\n');
    const missing=await connect();missing.send('GET /missing HTTP/1.1\r\nHost: localhost\r\n\r\n');
    httpCheck(await missing.all(),'404 Not Found','Not found\n');
    const method=await connect();method.send('POST / HTTP/1.1\r\nHost: localhost\r\n\r\n');
    httpCheck(await method.all(),'405 Method Not Allowed','GET only\n');
    const large=await connect();large.send('GET / HTTP/1.1\r\nX-Long: '+'x'.repeat(8200)+'\r\n\r\n');
    httpCheck(await large.all(),'431 Request Header Fields Too Large','Headers too large\n');
  });
  console.log('PASS HTTP concurrent fragmented request, 200/404/405/431 and byte lengths');
  // Custom handler, not an echo: one 12000-byte text exceeds the
  // native write cap (4096) and must be completed by tcp-write-all.
  const custom=path.join(tmp,'tcp-custom.nox');
  fs.writeFileSync(custom,
    '~~\nto handler >client "" >data 0 >i\n  while: { $i 12 < } do: { $data "'+'x'.repeat(1000)+'" & >data! $i ++ >i! };\n  $data $client tcp-write-all.\n'+
    'to main 0 tcp-listen-local >listener $listener tcp-port out "\\n" out $listener 1 { handler } tcp-serve.\nmain\n');
  await withServer(custom,1,async connect=>{
    const a=await connect();
    assert.equal((await a.all()).toString(),'x'.repeat(12000));
  });
  console.log('PASS TCP custom handler, write-all crosses native chunk boundary');
  for(const args of [['bad','1'],['0','-1'],['65536','1']]){
    const r=spawnSync(exe,[path.join(root,'examples','tcp-echo.nox'),...args],{cwd:tmp,env:l9Env,encoding:'utf8',timeout:8000});
    assert.ifError(r.error);
    assert.equal(r.status,1,r.stdout+r.stderr);
    assert.match(r.stdout,/FATAL: tcp-invalid-arguments/);
  }
  console.log('PASS TCP invalid server arguments (3 cases)');
  console.log('Native TCP/HTTP: 4/4 scenario groups');
  // The production profile deliberately compiles diagnostics out. Exercise
  // the same fast fixtures without paying for a second build on every run.
  if(process.env.INOX_TEST_STATIC_FAST==='1'){
    const fastExe=path.join(tmp,'inox-static-fast');
    checked(run(process.env.CXX||'g++',['-std=c++17','-O2','-DINOX_FAST',path.join(tmp,'builds/inox.cpp'),'-o',fastExe],'',45000),'static fast compilation');
    const startup=run(fastExe,['-e','42 out'],'',8000);
    checked(startup,'static fast startup');
    assert.equal(startup.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,''),'42');
    for(const [name,source,expected] of fastCases){
      const r=spawnSync(fastExe,['-e',source],{cwd:tmp,env:l9Env,encoding:'utf8',timeout:8000,maxBuffer:2*1024*1024});
      checked(r,'static fast '+name);
      assert.equal(r.stdout,expected,name);
      console.log('PASS static fast '+name);
    }
    console.log('Native static fast: '+(fastCases.length+1)+'/'+(fastCases.length+1));
  }

  console.log('Native bootstrap and compiled verbs: '+cases.length+'/'+cases.length);
} finally {fs.rmSync(tmp,{recursive:true,force:true});}
