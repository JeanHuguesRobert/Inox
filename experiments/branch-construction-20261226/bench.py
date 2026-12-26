"""Compare the two explicit Inox control forms in one native Fast engine.
Usage: python3 bench.py /path/to/fast [output.json] [iterations] [rounds]
"""
import json, os, random, statistics, subprocess, sys
exe = os.path.abspath(sys.argv[1])
output = sys.argv[2] if len(sys.argv)>2 else 'performance.json'
N = int(sys.argv[3]) if len(sys.argv)>3 else 3000000
rounds = int(sys.argv[4]) if len(sys.argv)>4 else 8
assert N > 0 and N % 2 == 0
env = dict(os.environ, INOX_WITH_L9='1', INOX_FULL='0', INOX_L9='0', INOX_TEST='0', INOX_SMOKE='0')
conditions = [('always_true','ii 0 >',N), ('always_false','ii 0 <',2*N),
              ('alternating','ii 2 % 0 =',3*N//2)]
forms = {'blocks':'{ 1 + } { 2 + } if-else','direct':'branch-if 1 + branch-else 2 + branch-end'}
cpu = min(os.sched_getaffinity(0) - {0} or os.sched_getaffinity(0))
rng = random.Random(261226)
data = dict(engine='native Fast, Cactus enabled', cpu=cpu, iterations=N, rounds=rounds,
            seed=261226, timing='Inox now (integer milliseconds), after compile, excluding output',
            cases={key:{'condition':cond,'expected':expected,'blocks_ms':[],'direct_ms':[]}
                   for key,cond,expected in conditions})
def measure(cond,form,expected):
    source=f'to p 0 now >s from: 1 to: {N} do: {{ {cond} {forms[form]} }}; now $s - out "|" out out . p'
    r=subprocess.run(['taskset','-c',str(cpu),exe,'-e',source],env=env,capture_output=True,text=True,timeout=20)
    assert r.returncode==0 and not r.stderr,(r.returncode,r.stdout[-300:],r.stderr[-300:])
    ms,answer=map(int,r.stdout.split('|'));assert answer==expected,(answer,expected)
    return ms
for i in range(rounds):
    order=conditions[:];rng.shuffle(order)
    for key,cond,expected in order:
        kinds=list(forms);rng.shuffle(kinds)
        for form in kinds:
            data['cases'][key][form+'_ms'].append(measure(cond,form,expected))
    print('round',i+1,flush=True)
for case in data['cases'].values():
    for form in forms:
        case[form+'_median_ns']=statistics.median(case[form+'_ms'])*1e6/N
    b,d=case['blocks_median_ns'],case['direct_median_ns']
    case['time_reduction_percent']=100*(b-d)/b
    case['speed_ratio']=b/d
with open(output,'w') as f:json.dump(data,f,indent=2);f.write('\n')
print(json.dumps(data,indent=2))
