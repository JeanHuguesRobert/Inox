#!/usr/bin/env python3
"""Matched full-bootstrap native CLI workloads; includes process startup.
Both executables must be built from their respective generated C++ with
g++ -std=c++17 -O2 -DINOX_FAST. No instrumentation. Linux CPU affinity.
"""
import argparse
import json
import os
import resource
import statistics
import subprocess
from pathlib import Path

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("baseline", type=Path)
p.add_argument("candidate", type=Path)
p.add_argument("--cpu", type=int, default=1)
p.add_argument("--calls", type=int, default=60000)
p.add_argument("--depths", nargs="+", default=["0", "1", "4", "8", "arithmetic"])
a = p.parse_args()
os.sched_setaffinity(0, {a.cpu})
env = {**os.environ, "INOX_WITH_L9":"1", "INOX_FULL":"0", "INOX_L9":"0"}
executables = {"baseline": str(a.baseline.resolve()), "candidate": str(a.candidate.resolve())}
order = ["baseline", "candidate", "candidate", "baseline"] * 2

def cpu():
    r = resource.getrusage(resource.RUSAGE_CHILDREN)
    return r.ru_utime + r.ru_stime

results = {}
for d in a.depths:
    if d == "arithmetic":
        src = f"to p 0 1 {a.calls * 4} {{ 1 + }} from:to:do: out . p"
        expected = str(a.calls * 4)
    else:
        n = int(d)
        setup = f"1 {n} {{ aa/make{{ $o :child }} >o! }} from:to:do:" if n else ""
        src = (f"to p aa/class{{ thing/superclass ping/it-method{{ 42 }} "
               f"relay/it-method{{ @{'child.' * n}ping() }} }} aa/make{{ }} >o "
               f"{setup} 1 {a.calls} {{ $o .relay drop }} from:to:do: $o .relay out . p")
        expected = "42"
    samples = {k: [] for k in executables}
    for variant in order:
        before = cpu()
        r = subprocess.run([executables[variant], "-e", src], env=env,
                           capture_output=True, text=True, timeout=30)
        elapsed = cpu() - before
        if r.returncode or r.stdout.strip() != expected or "FATAL:" in r.stderr:
            raise RuntimeError((d, variant, r.returncode, r.stdout, r.stderr))
        samples[variant].append(round(elapsed, 6))
    medians = {k: statistics.median(v) for k, v in samples.items()}
    results[d] = {"source": src, "cpu_seconds": samples, "median": medians,
                  "cpu_change_pct": 100*(medians["candidate"]/medians["baseline"]-1)}
print(json.dumps({"calls": a.calls, "cpu_affinity": a.cpu, "order": order,
                  "results": results}, indent=2))
