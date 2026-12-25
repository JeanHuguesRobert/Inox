#!/usr/bin/env python3
"""Run the same injected path-probe on two matched native Fast binaries."""
import argparse, json, os, re, statistics, subprocess
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('baseline',type=Path)
p.add_argument('candidate',type=Path)
p.add_argument('--cpu',type=int,default=1)
a=p.parse_args()
os.sched_setaffinity(0,{a.cpu})
env={**os.environ,'INOX_WITH_L9':'1','INOX_FULL':'0','INOX_L9':'0'}
order=['baseline','candidate','candidate','baseline']
exes={'baseline':str(a.baseline.resolve()),'candidate':str(a.candidate.resolve())}
result={}
for d in [0,1,4,8]:
    samples={v:[] for v in exes}
    for v in order:
        r=subprocess.run([exes[v],'-e',f'path-probe-{d}'],env=env,capture_output=True,text=True,timeout=10)
        assert r.returncode==0,(v,d,r.stdout,r.stderr)
        times=[float(x) for x in re.findall(r'seconds=([0-9.]+)',r.stdout)]
        assert len(times)==4,(v,d,r.stdout)
        samples[v]+=times
    med={v:statistics.median(s) for v,s in samples.items()}
    ns={v:x*1e9/200000 for v,x in med.items()}
    result[d]={'seconds':samples,'median_ns_per_call':ns,'change_pct':100*(med['candidate']/med['baseline']-1)}
print(json.dumps({'rounds':200000,'cpu_affinity':a.cpu,'order':order,'samples_per_variant':8,'results':result},indent=2))
