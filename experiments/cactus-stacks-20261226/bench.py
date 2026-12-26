import os,sys,subprocess,statistics,json,random
root=sys.argv[1]
env=dict(os.environ,INOX_WITH_L9='1',INOX_FULL='0',INOX_L9='0',INOX_TEST='0',INOX_SMOKE='0')
N=2000000
M=1000000
arith='to p 0 now >s while: { dup N < } do: { 1 + }; now $s - out "|" out out . p'
local='to p 0 >n now >s while: { $n N < } do: { $n 1 + >n! }; now $s - out "|" out $n out . p'
inherited='to p 0 >n now >s 2000 { while: { $n N < } do: { $n 1 + >n! }; } control-stack.with now $s - out "|" out $n out . p'
scope='to p 0 now >s while: { dup N < } do: { SPARE { 1 + } control-stack.with }; now $s - out "|" out out . p'
cases=[
('arithmetic-default','default-fast',arith,N),
('arithmetic-opt-in','fast',arith,N),
('local-default','default-fast',local,N),
('local-opt-in','fast',local,N),
('local-inherited','fast',inherited,N),
('scope-no-allocation','fast',scope.replace('SPARE','0'),M),
('scope-allocation','fast',scope.replace('SPARE','2000'),M)]
data={k:{'iterations':n,'samples_ms':[]} for k,_,_,n in cases}
rng=random.Random(137)
for i in range(6):
 order=cases[:];rng.shuffle(order)
 for k,exe,code,n in order:
  r=subprocess.run(['taskset','-c','1',root+'/'+exe,'-e',code.replace('N',str(n))],env=env,capture_output=True,text=True,timeout=20)
  assert r.returncode==0 and not r.stderr,(k,r.stdout[-300:],r.stderr[-300:])
  ms,answer=map(int,r.stdout.split('|'));assert answer==n,(k,r.stdout)
  data[k]['samples_ms'].append(ms)
for k,d in data.items():d['median_ns_iteration']=statistics.median(d['samples_ms'])*1e6/d['iterations']
print(json.dumps(data,indent=2))
with open(root+'/performance.json','w') as f:json.dump(data,f,indent=2)
