import os,sys,subprocess,statistics,json
# Usage (from repository root): python3 experiments/method-selector-dispatch-20261226/compare.py BASE_FAST FIXED_FAST
# Both executables must be built with the same compiler/flags. CPU 1 on Fracta2.
before,after=sys.argv[1:3]
env=dict(os.environ,INOX_WITH_L9='1',INOX_FULL='0',INOX_L9='0')
variants={'postfix':('$b .run',1000000),'parenthesized':('$b .run()',100000),'times':('{ 1 + } 100000 .times',100000),'range':('from: 0 to: 99999 do: { 1 + };',100000),'countdown':('times: 100000 do: { 1 + };',100000)}
data={}
for k,(form,n) in variants.items():
 if k in ('postfix','parenthesized'): form='while: { dup '+str(n)+' < } do: { '+form+' };'
 code='to t { 1 + } >b 0 now >s '+form+' now $s - out "|" out out . t'
 data[k]={'iterations':n,'before':[],'after':[]}
 for mode in ('before','after','after','before','after','before'):
  exe=before if mode=='before' else after
  r=subprocess.run(['taskset','-c','1',exe,'-e',code],env=env,capture_output=True,text=True,timeout=15)
  assert r.returncode==0 and not r.stderr,(k,r.stdout,r.stderr)
  ms,answer=map(int,r.stdout.split('|'));assert answer==n,(k,r.stdout)
  data[k][mode].append(ms)
 for mode in ('before','after'):
  data[k][mode+'_ns']=statistics.median(data[k][mode])*1e6/n
 data[k]['speedup']=data[k]['before_ns']/data[k]['after_ns']
 print(k,data[k],flush=True)
print(json.dumps(data,indent=2))
