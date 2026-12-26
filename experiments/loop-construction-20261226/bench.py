"""Measure explicit loop construction in one native Fast engine.
Usage: python3 bench.py /path/to/fast output.json [iterations] [rounds]
"""
import json, os, random, statistics, subprocess, sys
exe = os.path.abspath(sys.argv[1])
output = sys.argv[2]
N = int(sys.argv[3]) if len(sys.argv)>3 else 4000000
rounds = int(sys.argv[4]) if len(sys.argv)>4 else 8
env = dict(os.environ, INOX_WITH_L9='1', INOX_FULL='0', INOX_L9='0', INOX_TEST='0', INOX_SMOKE='0')
cpu = min(os.sched_getaffinity(0) - {0} or os.sched_getaffinity(0))
cases = {
 'blocks_pretest': f'0 now >s while: {{ dup {N} < }} do: {{ 1 + }};',
 'flat_pretest': f'0 now >s branch-begin dup {N} < branch-while 1 + branch-repeat',
 'blocks_posttest': f'0 now >s loop: {{ 1 + }} until: {{ dup {N} >= }};',
 'flat_posttest': f'0 now >s branch-begin 1 + dup {N} >= branch-until',
 'counted_blocks': f'0 {N} now >s loop: {{ swap 1 + swap 1 - }} until: {{ dup 0 = }}; drop',
 'counted_flat': f'0 {N} now >s branch-begin swap 1 + swap 1 - dup 0 = branch-until drop',
 'counted_fused': f'0 {N} now >s branch-begin swap 1 + swap branch-next drop',
}
data = dict(engine='native Fast Cactus enabled, GCC 13.3 -O2',cpu=cpu,iterations=N,rounds=rounds,seed=261227,
            timing='Inox now after compilation, before output; whole loop', cases={k:dict(code=v,samples_ms=[]) for k,v in cases.items()})
rng=random.Random(261227)
for i in range(rounds):
    order=list(cases);rng.shuffle(order)
    for k in order:
        source=f'to p {cases[k]} now $s - out "|" out out . p'
        r=subprocess.run(['taskset','-c',str(cpu),exe,'-e',source],env=env,capture_output=True,text=True,timeout=20)
        assert r.returncode==0 and not r.stderr,(k,r.stdout[-300:],r.stderr[-300:])
        ms,answer=map(int,r.stdout.split('|'));assert answer==N,(k,answer,N)
        data['cases'][k]['samples_ms'].append(ms)
    print('round',i+1,flush=True)
for d in data['cases'].values():
    d['median_ns_iteration']=statistics.median(d['samples_ms'])*1e6/N
data['comparisons']={}
for a,b in [('blocks_pretest','flat_pretest'),('blocks_posttest','flat_posttest'),('flat_pretest','flat_posttest'),('counted_blocks','counted_flat'),('counted_flat','counted_fused'),('counted_blocks','counted_fused')]:
    x,y=[data['cases'][k]['median_ns_iteration'] for k in (a,b)]
    data['comparisons'][a+' -> '+b]=dict(time_reduction_percent=100*(x-y)/x,speed_ratio=x/y)
with open(output,'w') as f:json.dump(data,f,indent=2);f.write('\n')
print(json.dumps(data,indent=2))
